import { applyPlayChange } from './characters'
import {
  exchange,
  holderCopy,
  take,
  give,
  finishTransfer,
  type Holder,
  type Offer,
  type Parcel,
} from '../library/transfer'
import { combatStore, characterStore, transferStore, transact, transactStores } from './database'
import { refreshOfficialRules } from '../library/current-rules'
import type { Ticket } from '../shared/transfers'

function storeRow(store: IDBObjectStore, row: ReturnType<typeof holderCopy>) {
  row.play = applyPlayChange(row.play, row.sheet, (p) => p, store.name === combatStore)
  store.put(row)
  return row
}

// Mirror just the approved bundle. Never replace a library sheet with a combat copy.
function mirror(store: IDBObjectStore, from: Holder | undefined, to: Holder | undefined, o: Offer, parcel: Parcel) {
  const a = from && holderCopy(refreshOfficialRules(from))
  const b = to && (a?.id === to.id ? a : holderCopy(refreshOfficialRules(to)))
  if (a) {
    const original = take(a, o.skill, o)
    if (JSON.stringify(original.entries) !== JSON.stringify(parcel.entries))
      throw new Error('Library Skills changed. Review the original sheet.')
  }
  if (b) give(b, parcel, o.target)
  return [...new Set([a, b])].flatMap((row) => (row ? [storeRow(store, finishTransfer(row))] : []))
}

export function saveTransfer(from: Holder, to: Holder, offer: Offer, combat: boolean, library: Holder[] = []) {
  const keep = combat && offer.keep
  return transactStores<Holder[]>(
    combat ? [combatStore, characterStore] : [characterStore],
    'readwrite',
    (tx, done, abort) => {
      const store = tx.objectStore(combat ? combatStore : characterStore),
        saved = tx.objectStore(characterStore)
      const first = store.get(from.id),
        second = store.get(to.id)
      const a = keep && from.sourceId ? saved.get(from.sourceId) : null,
        b = keep && to.sourceId ? saved.get(to.sourceId) : null
      ;(b ?? a ?? second).onsuccess = () => {
        try {
          if (first.result?.revision !== from.revision || second.result?.revision !== to.revision)
            throw new Error('A sheet changed. Review the transfer again.')
          const { left, right, parcel } = exchange(
            refreshOfficialRules(first.result),
            refreshOfficialRules(second.result),
            offer.skill,
            combat,
            offer.recipientPays,
            offer,
          )
          const rows = [...new Set([left, right])].map((r) => storeRow(store, r))
          if (!keep) return done(combat ? [] : rows)
          if (
            !a?.result ||
            !b?.result ||
            [a.result, b.result].some((row) => library.find((s) => s.id === row.id)?.revision !== row.revision)
          )
            throw new Error('The library changed. Review both saved sheets.')
          const originals=mirror(saved, a.result, b.result, offer, parcel)
          for(const row of rows){
            const updated=originals.find(s=>s.id===row.sourceId)
            const before=row.id===from.id?first.result:second.result
            if(updated&&updated.revision===before.sourceRevision+1)store.put({...row,sourceRevision:updated.revision,sourceUpdated:updated.updatedAt})
          }
          done(originals)
        } catch (error) {
          abort(error as Error)
        }
      }
    },
  )
}

// A hosted room cannot grant write access to this browser's library. Only an
// explicit local click authorizes a specific revision. Consume it atomically.
export function authorizeTransfer(ticket: string, from?: Holder, to?: Holder) {
  const ref = (row?: Holder) => row && { id: row.id, revision: row.revision }
  return transact<void>(transferStore, 'readwrite', (store, done) => {
    store.put({ from: ref(from), to: ref(to) }, ticket)
    done()
  })
}
export function settleTransfer(event: Ticket) {
  return transactStores<Holder[]>([characterStore, transferStore], 'readwrite', (tx, done, abort) => {
    const consent = tx.objectStore(transferStore),
      store = tx.objectStore(characterStore),
      read = consent.get(event.ticket)
    read.onsuccess = () => {
      if (!read.result) return done([])
      consent.delete(event.ticket)
      const parcel = event.parcel
      if (!parcel || !event.keep || event.status !== 'accepted') return done([])
      const { from, to } = read.result
      if (!from && !to) return done([])
      const a = from && store.get(from.id),
        b = to && store.get(to.id)
      ;(b ?? a).onsuccess = () => {
        try {
          if (a?.result?.revision !== from?.revision || b?.result?.revision !== to?.revision)
            throw new Error('Combat transfer completed. Your saved sheet changed and was left untouched.')
          const originals=mirror(store, a?.result, b?.result, event, parcel)
          for(const row of originals){
            const actor=row.id===from?.id?event.id:event.to
            consent.put({sourceRevision:row.revision,sourceUpdated:row.updatedAt},'transfer/'+actor)
          }
          done(originals)
        } catch (e) {
          abort(e as Error)
        }
      }
    }
  })
}
