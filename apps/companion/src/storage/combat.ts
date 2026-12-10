import type { Character } from '@mutts/core/domain/character'
import { isEnemy } from '@mutts/core/domain/sheet-type'
import { emptyPlay } from '@mutts/core/domain/play'
import { refreshOfficialRules } from '../library/current-rules'
import { resolveCorePlay } from '../library/core'
import { characterStore, combatStore, zoneStore, transact, transactStores } from './database'
import {zonePlay} from '../library/environment'
import type {EnvironmentalZone} from '../library/environment'
import { CharacterChangedError } from './characters'

export interface CombatEnemy extends Character {
  position?:number
  sourceId: string
  number: number
}

export function listCombat(): Promise<CombatEnemy[]> {
  return transactStores([combatStore,zoneStore],'readonly',(tx,done)=>{
    const rows=tx.objectStore(combatStore).getAll()
    const zones=tx.objectStore(zoneStore).getAll()
    zones.onsuccess=()=>done((rows.result as CombatEnemy[]).map(row=>({...refreshOfficialRules(row),play:zonePlay(row.play,zones.result,row.position)})))
  })
}

export function addToCombat(source: Character, count: number) {
  if (!Number.isInteger(count) || count < 1 || count > 30) throw new Error('Choose between 1 and 30 enemies.')
  return transactStores<void>([characterStore, combatStore], 'readwrite', (tx, done, abort) => {
    const store = tx.objectStore(combatStore)
    const read = tx.objectStore(characterStore).get(source.id)
    read.onsuccess = () => {
      if (!read.result || !isEnemy(read.result.sheet?.sheetType) || read.result.revision !== source.revision) {
        abort(new CharacterChangedError('The library sheet changed. Reopen it before adding it to combat.'))
        return
      }
      const template = refreshOfficialRules(read.result as Character)
      const existing = store.getAll()
      existing.onsuccess = () => {
        let number = (existing.result as CombatEnemy[]).reduce((max, row) =>
          row.sourceId === template.id ? Math.max(max, row.number) : max, 0)
        const now = new Date().toISOString()
        const play = template.play ?? emptyPlay()
        for (const entity of [play.root, ...play.independent.map(entry => entry.state)]) {
          entity.damage = 0
          entity.defeated = false
          if (entity.ap !== null) entity.ap = 0
        }
        delete play.enemyDamageLocked
        for (let i = 0; i < count; i++) {
          number++
          const copy: CombatEnemy = { ...template, id: crypto.randomUUID(), sourceId: template.id, number,
            name: template.name + ' ' + number, revision: 1, createdAt: now, updatedAt: now,
            play: resolveCorePlay(play, template.sheet!) }
          store.add(copy)
        }
        done()
      }
    }
  })
}

export function removeFromCombat(enemy: CombatEnemy) {
  return transact<void>(combatStore, 'readwrite', (store, done, abort) => {
    const read = store.get(enemy.id)
    read.onsuccess = () => {
      if (read.result && read.result.revision !== enemy.revision) {
        abort(new CharacterChangedError(enemy.name + ' changed. Review its combat sheet before removing it.'))
        return
      }
      store.delete(enemy.id)
      done()
    }
  })
}

export function endCombat(expected: CombatEnemy[], zones:EnvironmentalZone[]=[]) {
  return transactStores<void>([combatStore,zoneStore], 'readwrite', (tx, done, abort) => {
    const store=tx.objectStore(combatStore), saved=tx.objectStore(zoneStore)
    const all=saved.getAll()
    all.onsuccess=()=>{
      const active=(all.result as EnvironmentalZone[]).filter(z=>z.active)
      if(active.length!==zones.length || active.some(z=>!zones.some(old=>old.id===z.id && old.revision===z.revision)))return abort(new Error('Environmental Zones changed. Review the encounter again.'))
      for(const z of active)saved.put({...z,active:false,revision:z.revision+1})
    }
    const read = store.getAll()
    read.onsuccess = () => {
      const revisions = new Map(expected.map(row => [row.id, row.revision]))
      if (read.result.length !== revisions.size || read.result.some(row => revisions.get(row.id) !== row.revision)) {
        abort(new CharacterChangedError('The encounter changed. Review the current enemies before ending combat.'))
        return
      }
      store.clear()
      done()
    }
  })
}

export function notifyCombat() {
  if (typeof BroadcastChannel !== 'function') return
  const channel = new BroadcastChannel('mutts-combat')
  channel.postMessage('changed')
  channel.close()
}
