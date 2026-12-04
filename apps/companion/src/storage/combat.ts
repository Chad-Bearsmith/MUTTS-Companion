import type { Character } from '@mutts/core/domain/character'
import { isEnemy } from '@mutts/core/domain/sheet-type'
import { emptyPlay } from '@mutts/core/domain/play'
import { refreshOfficialRules } from '../library/current-rules'
import { resolveCorePlay } from '../library/core'
import { characterStore, combatStore, transact, transactStores } from './database'
import { CharacterChangedError } from './characters'

export interface CombatEnemy extends Character {
  sourceId: string
  number: number
}

export function listCombat(): Promise<CombatEnemy[]> {
  return transact(combatStore, 'readonly', (store, done) => {
    const request = store.getAll()
    request.onsuccess = () => done(request.result.map((row: CombatEnemy) => refreshOfficialRules(row)))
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

export function endCombat(expected: CombatEnemy[]) {
  return transact<void>(combatStore, 'readwrite', (store, done, abort) => {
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
