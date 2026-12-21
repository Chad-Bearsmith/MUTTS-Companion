import { allowedInZone } from '@mutts/core/domain/environment'
import type { EnvironmentalZone } from '../library/environment'
import { zoneStore, combatStore, transact } from './database'
import type { CombatParticipant } from './combat'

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
      if (zone.effects.some(e => !e.catalog || !allowedInZone(e.catalog.definitionId)))
        return abort(new Error('Choose conditions that can be applied by an Environmental Zone.'))
      store.put({ ...zone, name: zone.name.trim(), revision: zone.revision + 1 })
      done()
    }
  })
}
export function positionParticipant(row: CombatParticipant, position: number | undefined) {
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

export function changeZone(zone: EnvironmentalZone, action: 'duplicate' | 'delete') {
  return transact<EnvironmentalZone | undefined>(zoneStore, 'readwrite', (store, done, abort) => {
    const read = store.get(zone.id)
    read.onsuccess = () => {
      const current: EnvironmentalZone | undefined = read.result
      if (!current || current.revision !== zone.revision) return abort(new Error('This zone changed. Review its current sheet and try again.'))
      if (action === 'delete') {
        store.delete(current.id)
        done(undefined)
      } else {
        const copy = {...current, id:crypto.randomUUID(), name:current.name + ' (copy)', active:false, revision:1}
        store.add(copy)
        done(copy)
      }
    }
  })
}
