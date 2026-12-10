import type { EnvironmentalZone } from '../library/environment'
import { zoneStore, combatStore, transact } from './database'
import type { CombatEnemy } from './combat'

export function listZones(): Promise<EnvironmentalZone[]> {
  return transact(zoneStore, 'readonly', (store, done) => {
    const read = store.getAll()
    read.onsuccess = () => done(read.result.sort((a, b) => a.name.localeCompare(b.name)))
  })
}
export function saveZone(zone: EnvironmentalZone) {
  return transact<void>(zoneStore, 'readwrite', (store, done, abort) => {
    const r = store.get(zone.id)
    r.onsuccess = () => {
      if ((r.result?.revision ?? 0) !== zone.revision)
        return abort(new Error('Zone changed. Review it again.'))
      if (!zone.name.trim()) return abort(new Error('Enter a zone name.'))
      store.put({ ...zone, name: zone.name.trim(), revision: zone.revision + 1 })
      done()
    }
  })
}
export function positionEnemy(row: CombatEnemy, position: number | undefined) {
  return transact<void>(combatStore, 'readwrite', (store, done, abort) => {
    const r = store.get(row.id)
    r.onsuccess = () => {
      if (r.result?.revision !== row.revision)
        return abort(new Error('Participant changed. Review its zone again.'))
      store.put({ ...r.result, position, revision: row.revision + 1, updatedAt: new Date().toISOString() })
      done()
    }
  })
}
