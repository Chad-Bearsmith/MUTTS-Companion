import type { Character } from '@mutts/core/domain/character'
import { settleUnavailable } from '../library/pending-resolution.ts'
import { combatStore, zoneStore } from './database.ts'

// Run after both writes, within the same IndexedDB transaction.
export function reconcileRecipients(tx: IDBTransaction) {
  const store = tx.objectStore(combatStore)
  const actors = store.getAll(),
    zones = tx.objectStore(zoneStore).getAll()
  zones.onsuccess = () => {
    for (const actor of actors.result as Character[]) {
      if (!actor.play) continue
      const play = settleUnavailable(actor.play, actors.result, zones.result)
      if (play !== actor.play)
        store.put({ ...actor, play, revision: actor.revision + 1, updatedAt: new Date().toISOString() })
    }
  }
}
