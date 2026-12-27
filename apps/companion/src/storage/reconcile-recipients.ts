import type {OrderActor} from '../shared/model.ts'
import {releaseControl} from '../shared/turn-review.ts'
import { settleUnavailable } from '../library/pending-resolution.ts'
import { combatStore, zoneStore } from './database.ts'

// Run after both writes, within the same IndexedDB transaction.
export function reconcileRecipients(tx: IDBTransaction) {
  const store = tx.objectStore(combatStore)
  const actors = store.getAll(),
    zones = tx.objectStore(zoneStore).getAll()
  zones.onsuccess = () => {
    const rows=actors.result as OrderActor[]
    const revisions=rows.map(a=>a.revision)
    for(const row of rows)if(row.play?.root.defeated)releaseControl({actors:rows},row)
    for (const [index,actor] of rows.entries()) {
      if (!actor.play) continue
      const play = settleUnavailable(actor.play, actors.result, zones.result,actor.id)
      if (play !== actor.play||revisions[index]!==actor.revision)
        store.put({ ...actor, play, revision: actor.revision + 1, updatedAt: new Date().toISOString() })
    }
  }
}
