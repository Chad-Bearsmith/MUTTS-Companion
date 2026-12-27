import {reconcileRecipients} from './reconcile-recipients'
import { activate, type ActivationChoice } from '@mutts/core/library/activation'
import { emptyPlay } from '@mutts/core/domain/play'
import { applyPlayChange } from './characters'
import { allowedInZone } from '@mutts/core/domain/environment'
import type { EnvironmentalZone } from '../library/environment'
import { zoneStore, combatStore, transact, transactStores } from './database'
import type { CombatParticipant } from './combat'

export function listZones(): Promise<EnvironmentalZone[]> {
  return transact(zoneStore, 'readonly', (store, done) => {
    const read = store.getAll()
    read.onsuccess = () => done(read.result.sort((a, b) => a.name.localeCompare(b.name)))
  })
}
export function saveZone(zone: EnvironmentalZone) {
  return transactStores<void>([zoneStore,combatStore], 'readwrite', (tx, done, abort) => {
    const store=tx.objectStore(zoneStore)
    const r = store.get(zone.id)
    r.onsuccess = () => {
      if ((r.result?.revision ?? 0) !== zone.revision)
        return abort(new Error('Zone changed. Review it again.'))
      if (!zone.name.trim()) return abort(new Error('Enter a zone name.'))
      if (zone.effects.some(e => !e.catalog || !allowedInZone(e.catalog.definitionId)))
        return abort(new Error('Choose conditions that can be applied by an Environmental Zone.'))
      store.put({ ...zone, name: zone.name.trim(), revision: zone.revision + 1 })
      reconcileRecipients(tx)
      done()
    }
  })
}
export function positionParticipant(row: CombatParticipant, position: number | undefined, declaration?: ActivationChoice) {
  return transact<void>(combatStore, 'readwrite', (store, done, abort) => {
    const roster=store.getAll()
    const r = store.get(row.id)
    r.onsuccess = () => {
      if(roster.result.some(a=>a.current))return abort(new Error('Use the movement prompt during combat.'))
      if (r.result?.revision !== row.revision)
        return abort(new Error('Participant changed. Review its zone again.'))
      const sheet = row.sheet!
      try {
        const play = declaration ? applyPlayChange(r.result.play ?? emptyPlay(), sheet,
          current => activate(sheet,current,undefined,{ ...declaration, skill: undefined }),true) : r.result.play
        store.put({ ...r.result, play, position, revision: row.revision + 1, updatedAt: new Date().toISOString() })
        done()
      } catch (error) { abort(error as Error) }
    }
  })
}

export function changeZone(zone: EnvironmentalZone, action: 'duplicate' | 'delete') {
  return transactStores<EnvironmentalZone | undefined>([zoneStore,combatStore], 'readwrite', (tx, done, abort) => {
    const store=tx.objectStore(zoneStore)
    const read = store.get(zone.id)
    read.onsuccess = () => {
      const current: EnvironmentalZone | undefined = read.result
      if (!current || current.revision !== zone.revision) return abort(new Error('This zone changed. Review its current sheet and try again.'))
      if (action === 'delete') {
        store.delete(current.id)
        reconcileRecipients(tx)
        done(undefined)
      } else {
        const copy = {...current, id:crypto.randomUUID(), name:current.name + ' (copy)', active:false, revision:1}
        store.add(copy)
        done(copy)
      }
    }
  })
}
