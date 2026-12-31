import { preferredMode } from '../storage/reaction-mode'
import type { Update } from './parts'
import type { Command, View } from './model'

const endpoint = import.meta.env.VITE_COMBAT_API ?? 'https://mutts-combat.neckbearmc.workers.dev'
export const sharedPath = '#/library/combat/shared/'
const remembered = 'mutts.shared-combat.room'
export function recentRoom() { return localStorage.getItem(remembered) ?? '' }
export function watchRecentRoom(changed: () => void) {
  const storage = (event: StorageEvent) => { if (event.key === remembered || event.key === null) changed() }
  window.addEventListener('storage', storage)
  window.addEventListener(remembered, changed)
  return () => { window.removeEventListener('storage', storage); window.removeEventListener(remembered, changed) }
}
export function rememberRoom(id: string) {
  if (recentRoom() === id) return
  localStorage.setItem(remembered, id)
  window.dispatchEvent(new Event(remembered))
}
export function forgetRoom(id: string) {
  if (recentRoom() !== id) return
  localStorage.removeItem(remembered)
  window.dispatchEvent(new Event(remembered))
}
function token() {
  const key = 'mutts.shared-combat.seat'
  let value = localStorage.getItem(key)
  if (!value) { value = crypto.randomUUID(); localStorage.setItem(key, value) }
  return value
}
export class EncounterEnded extends Error {}
async function request<T>(path: string, post: boolean, body?: unknown): Promise<T> {
  const headers: Record<string, string> = {Authorization: 'Bearer ' + token()}
  if (body) headers['Content-Type'] = 'application/json'
  let response: Response
  try {
    response = await fetch(endpoint + '/rooms' + path, {method: post ? 'POST' : 'GET', headers,
      cache: 'no-store', body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(15000)})
  } catch { throw new Error('Could not reach the shared encounter. Check your connection and try again.') }
  if (response.status === 204) return null as T
  const data = await response.json()
  if (response.status === 404) throw new EncounterEnded(data.message)
  if (!response.ok) throw new Error(data.message || 'Could not open the encounter.')
  return data
}
// One seat-specific snapshot per tab. Only use it after the socket confirms its revision.
let cached: { id: string; seat: string; view: View } | undefined
export function cacheView(id: string, view: View) {
  cached = { id, seat: token(), view }
}
export async function openByCode(code: string, create: boolean) {
  const {id, view} = await request<{id: string; view: View}>('/by-code/' + code + (create ? '?mode=' + preferredMode() : ''), create)
  cacheView(id, view)
  if (create) rememberRoom(id)
  return id
}
export function readRoom(id: string, revision: number) {
  return request<View | null>('/' + id + '?since=' + revision, false)
}
export function sendCommand(id: string, revision: number, command: Command) {
  return request<Update | {ended: true}>('/' + id + '?changes=1', true, {revision, command})
}

interface Subscription {
  presence?:(ids:string[])=>void
  revision: () => number
  update: (patch: Update) => boolean
  snapshot: (view: View) => void
  status: (message: string) => void
  ended: () => void
}

export function subscribeRoom(id: string, listener: Subscription) {
  let stopped = false
  let socket: WebSocket | undefined
  let retry: ReturnType<typeof setTimeout> | undefined
  let delay = 500
  const url = new URL(endpoint + '/rooms/' + id)
  url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:'

  function disconnect() {
    clearTimeout(retry)
    const old = socket
    socket = undefined
    old?.close()
  }
  function end() {
    stopped = true
    disconnect()
    if (cached?.id === id) cached = undefined
    listener.ended()
  }
  function connect() {
    if (stopped || socket || document.hidden || !navigator.onLine) return
    clearTimeout(retry)
    const ws = new WebSocket(url, ['mutts-combat-v1', token()])
    socket = ws
    let needed = 0
    let fetching = false
    async function catchUp(revision: number) {
      needed = Math.max(needed, revision)
      if (fetching) return
      fetching = true
      try {
        while (ws === socket && listener.revision() < needed) {
          const state = cached?.id === id && cached.seat === token() && cached.view.revision === needed
            ? cached.view : await readRoom(id, listener.revision())
          if (ws !== socket) return
          if (state) listener.snapshot(state)
          else if (listener.revision() < needed) throw new Error('The encounter is reconnecting.')
        }
        if (ws === socket) listener.status('')
      } catch (error) {
        if (ws !== socket) return
        if (error instanceof EncounterEnded) end()
        else ws.close()
      } finally { fetching = false }
    }
    ws.onmessage = event => {
      if (socket !== ws) return
      try {
        const message = JSON.parse(event.data)
        delay = 500
        if(Array.isArray(message.offline)){listener.presence?.(message.offline);return}
        if ('ready' in message || 'refresh' in message) void catchUp(message.ready ?? message.refresh)
        else if (!listener.update(message)) void catchUp(message.revision)
      } catch { ws.close() }
    }
    ws.onclose = event => {
      if (socket !== ws) return
      socket = undefined
      if (event.code === 4004) { end(); return }
      listener.status('Reconnecting to the shared encounter…')
      if (!document.hidden && navigator.onLine && !stopped) {
        retry = setTimeout(connect, delay)
        delay = Math.min(delay * 2, 30000)
      }
    }
  }
  function visibility() { if (document.hidden) disconnect(); else connect() }
  function offline() { disconnect(); listener.status('Offline. Reconnect to sync this encounter.') }
  document.addEventListener('visibilitychange', visibility)
  window.addEventListener('pagehide', disconnect)
  window.addEventListener('pageshow', connect)
  window.addEventListener('online', connect)
  window.addEventListener('offline', offline)
  if (navigator.onLine) connect(); else offline()
  return () => {
    stopped = true
    disconnect()
    document.removeEventListener('visibilitychange', visibility)
    window.removeEventListener('pagehide', disconnect)
    window.removeEventListener('pageshow', connect)
    window.removeEventListener('online', connect)
    window.removeEventListener('offline', offline)
  }
}

export function fetchReturns(room:string){
  type Delivery=import('../storage/combat-return').CombatReturn|import('../storage/combat-return').DepartureCleanup
  return request<Delivery[]|{records:Delivery[];waiting:boolean}>('/'+room+'?returns=1&state=1',false)
}
export function confirmReturn(room:string,actor:string){
  return request('/'+room+'?returns=1&ack='+encodeURIComponent(actor),true)
}
