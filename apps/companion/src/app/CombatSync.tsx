import { useEffect, useSyncExternalStore } from 'react'
import { isEnemy } from '@mutts/core/domain/sheet-type'
import { listCombat, notifyCombat } from '../storage/combat'
import { receiveCombat } from '../storage/combat-return'
import {
  cacheView,
  confirmReturn,
  fetchReturns,
  forgetRoom,
  recentRoom,
  sharedPath,
  subscribeRoom,
  watchRecentRoom,
} from '../shared/client'
import { playNotice } from './PlayNotice'

const links = 'mutts.combat.links.'
const pickup = 'mutts.combat.return.'
const changed = 'mutts-combat-library'
function sources(room: string): Record<string, string> {
  return JSON.parse(localStorage.getItem(links + room) ?? '{}')
}

// Keep the departure marker across reloads and tabs. Only the collection
// that saw this particular departure may clear it.
const saving = 'mutts.combat.saving.'
function markReturns(room: string, ids: string[]) {
  for (const id of ids) localStorage.setItem(saving + id, JSON.stringify({room, token:crypto.randomUUID()}))
  window.dispatchEvent(new Event(saving))
}
export function returningRoom(id: string): string | undefined {
  const value=localStorage.getItem(saving+id)
  return value ? JSON.parse(value).room : undefined
}
function watchReturns(notify:()=>void) {
  window.addEventListener(saving,notify)
  window.addEventListener('storage',notify)
  return ()=>{window.removeEventListener(saving,notify); window.removeEventListener('storage',notify)}
}
export function useReturningSheet(id: string) {
  const snapshot=useSyncExternalStore(watchReturns,()=>localStorage.getItem(saving+id))
  if (!snapshot) return
  const {room, failed}=JSON.parse(snapshot)
  return {failed, retry:()=>void collect(room)}
}

export function trackSeat(room: string, owned: Record<string, string>) {
  const old = sources(room)
  localStorage.setItem(links + room, JSON.stringify(owned))
  const removed=Object.keys(old).filter(id=>!owned[id]).map(id=>old[id])
  if (removed.length) {
    markReturns(room,removed)
    void collect(room)
  }
}
export function endSeat(room: string) {
  markReturns(room,Object.values(sources(room)))
  localStorage.removeItem(links + room)
  forgetRoom(room)
  void collect(room)
}

// Acknowledge only after IndexedDB commits. Duplicate deliveries from another
// tab or a lost acknowledgement are safe thanks to unique delivery IDs for each departure.
async function collect(room: string) {
  const pending=new Map<string,string>()
  for (const key of Object.keys(localStorage)) {
    if (!key.startsWith(saving)) continue
    const marker=JSON.parse(localStorage.getItem(key) ?? 'null')
    if (marker?.room===room) pending.set(key,marker.token)
  }
  const receipt=crypto.randomUUID()
  localStorage.setItem(pickup + room, receipt)
  function finish(failed: boolean) {
    for (const [key,token] of pending) {
      // A retry in another tab may have marked this same departure failed.
      const marker=JSON.parse(localStorage.getItem(key) ?? 'null')
      if (marker?.token!==token) continue
      if (failed) localStorage.setItem(key,JSON.stringify({...marker, failed:true}))
      else localStorage.removeItem(key)
    }
    window.dispatchEvent(new Event(saving))
  }
  try {
    const response = await fetchReturns(room)
    const rows = Array.isArray(response)?response:response.records
    if (!Array.isArray(rows)) throw new Error('Invalid return.')
    if (rows.length) {
      const records = await receiveCombat(rows)
      if (records.length) {
        window.dispatchEvent(new Event(changed))
        notifyCombat()
        const conflict = records.some((r) => !rows.some((row) => row.sourceId === r.id))
        playNotice(
          conflict
            ? 'The original sheet was missing or had conflicting edits. Combat progress was saved separately as Combat Recovery.'
            : 'Combat progress saved to your library.',
        )
      }
      await Promise.all(rows.map((row) => confirmReturn(room, row.id)))
    }
    // Former Players no longer have a room subscription. Keep the private
    // return channel until their cleanup arrives, even across a reload.
    finish(false)
    if(localStorage.getItem(pickup+room)!==receipt)return
    if(!Array.isArray(response) && response.waiting)localStorage.setItem(pickup+room,'departed')
    else localStorage.removeItem(pickup + room)
  } catch {
    finish(true)
    playNotice('Combat progress is waiting to sync. Reconnect or retry from the Character picker.')
  }
}

export function CombatSync({ hash }: { hash: string }) {
  const room = useSyncExternalStore(watchRecentRoom, recentRoom)
  const inRoom = hash.startsWith(sharedPath)
  useEffect(() => {
    function retry() {
      if (navigator.onLine)
        for (const key of Object.keys(localStorage)) if (key.startsWith(pickup)) void collect(key.slice(pickup.length))
    }
    retry()
    window.addEventListener('online', retry)
    const check=()=>{if(!document.hidden)retry()}
    const timer=window.setInterval(check,30000)
    document.addEventListener('visibilitychange',check)
    return () => {
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange',check)
      window.removeEventListener('online', retry)
    }
  }, [])
  // Stay subscribed while reading the rulebook or library, too.
  useEffect(() => {
    if (!room || inRoom) return
    let revision = 0,
      gm = false
    return subscribeRoom(room, {
      revision: () => revision,
      snapshot: (view) => {
        cacheView(room, view)
        revision = view.revision
        gm = view.gm
        trackSeat(room, view.sources ?? {})
        if (!gm && !view.owned.length) endSeat(room)
      },
      update: (patch) => {
        if (!revision || patch.revision !== revision + 1) return false
        revision = patch.revision
        if (patch.sources) trackSeat(room, patch.sources)
        if (!gm && patch.owned?.length === 0) endSeat(room)
        return true
      },
      status: () => {},
      ended: () => endSeat(room),
    })
  }, [room, inRoom])
  return null
}

export function useCombatRoute(id: string, hash: string) {
  useEffect(() => {
    if (!id) return
    let active = true
    async function open() {
      const local = (await listCombat()).find((r) => r.sourceId === id && !isEnemy(r.sheet?.sheetType))
      const room = recentRoom()
      const actor = room && Object.entries(sources(room)).find(([, source]) => source === id)?.[0]
      const path = actor ? sharedPath + room + '/' + actor : local ? '#/library/combat/' + local.id : ''
      if (!active || !path || window.location.hash !== hash) return
      const suffix = hash.slice(('#/character/' + id).length)
      window.location.replace(path + suffix.split('/build')[0])
    }
    void open()
    // Follow the Character when another tab stages it. Leave any open Build
    // draft alone. Submission still checks membership inside the write.
    if (hash.includes('/build')) return () => { active = false }
    const channel = typeof BroadcastChannel === 'function' ? new BroadcastChannel('mutts-combat') : null
    const refresh = () => { void open() }
    const storage = (event: StorageEvent) => { if (event.key?.startsWith(links)) refresh() }
    channel?.addEventListener('message', refresh)
    window.addEventListener('storage', storage)
    window.addEventListener('focus', refresh)
    return () => {
      active = false
      channel?.close()
      window.removeEventListener('storage', storage)
      window.removeEventListener('focus', refresh)
    }
  }, [hash, id])
}
