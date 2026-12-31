import type { Character } from '@mutts/core/domain/character'
import { emptyPlay } from '@mutts/core/domain/play'
import { isPlayState } from '@mutts/core/domain/play-validation'
import { isCharacterSheet } from '@mutts/core/domain/sheet-validation'
import { isEnemy } from '@mutts/core/domain/sheet-type'
import { zonePlay } from '../library/environment.ts'
import { cleanupPlay } from '../library/session-improvement.ts'
import { refreshOfficialRules } from '../library/current-rules.ts'
import { applyPlayChange } from './characters.ts'
import { combatStore, characterStore, transferStore, transactStores } from './database.ts'

export interface CombatReturn extends Character {
  // A hosted Character may leave more than once. The delivery ID is unique per departure.
  combatId?: string
  sourcePlay?: Character['play']
  sourceId: string
  sourceRevision?: number
  sourceUpdated?: string
}

// Only keep the starting play locally. Private notes never enter a room.
function key(id: string, revision?: number) {
  return 'starting-play/' + id + '/' + revision
}
// Serialize simultaneous joins from different tabs until the server has
// acknowledged the seat and the local source link has been recorded.
export async function joinOnce<T>(id: string, join: () => Promise<T>) {
  return globalThis.navigator?.locks ? navigator.locks.request('mutts-join/' + id, join) : join()
}
export function hostedElsewhere(id: string) {
  if (typeof localStorage === 'undefined') return false
  return Object.keys(localStorage).some(
    (k) =>
      k.startsWith('mutts.combat.links.') &&
      Object.values(JSON.parse(localStorage.getItem(k) ?? '{}') ?? {}).includes(id),
  )
}
export function prepareHosted(source: Character) {
  return transactStores<void>([characterStore, combatStore, transferStore], 'readwrite', (tx, done, abort) => {
    // A tab that was waiting for a release must not send the old paid roll.
    const current = tx.objectStore(characterStore).get(source.id)
    const read = tx.objectStore(combatStore).getAll()
    read.onsuccess = () => {
      if (!current.result || current.result.revision !== source.revision || current.result.updatedAt !== source.updatedAt)
        return abort(new Error('The library sheet changed. Reopen it before adding it to combat.'))
      if (hostedElsewhere(source.id) || read.result.some((a) => a.sourceId === source.id))
        return abort(new Error('This Character is already in combat.'))
      tx.objectStore(transferStore).put(
        { ...(source.play ?? emptyPlay()), notes: '' },
        key(source.id, source.revision),
      )
      done()
    }
  })
}

// Merge independent edits to distinct fields. Lists are atomic, so conflicting
// changes to effects or uses cannot silently discard a source.
function merge(base: unknown, library: unknown, progress: unknown): unknown {
  const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)
  if (same(library, base) || same(progress, library)) return progress
  if (same(progress, base)) return library
  if (![base, library, progress].every((a) => a && typeof a === 'object' && !Array.isArray(a)))
    throw new Error('Concurrent combat edits')
  const [a, b, c] = [base, library, progress] as Record<string, unknown>[]
  return Object.fromEntries(
    [...new Set([...Object.keys(b), ...Object.keys(c)])].map((k) => [k, merge(a[k], b[k], c[k])]),
  )
}

// Keep the library build, private notes and placement. Only scene-cleaned play
// can return. A stale, missing or pre-upgrade source gets a separate recovery copy.
export function returnedCharacter(row: CombatReturn, current?: Character): Character {
  if (
    !row.sheet ||
    !isCharacterSheet(row.sheet) ||
    isEnemy(row.sheet.sheetType) ||
    !row.play ||
    !isPlayState(row.play, row.sheet)
  )
    throw new Error('Invalid combat Character. The saved sheet was left untouched.')
  const now = new Date().toISOString()
  let original =
    current &&
    !isEnemy(current.sheet?.sheetType) &&
    current.revision === row.sourceRevision &&
    current.updatedAt === row.sourceUpdated
      ? refreshOfficialRules(current)
      : undefined
  let merged = row.play
  if (!original && current?.sheet && !isEnemy(current.sheet.sheetType) && row.sourcePlay) {
    try {
      const live = refreshOfficialRules(current)
      const clean = (play: Character['play']) => ({ ...(play ?? emptyPlay()), notes: '' })
      const progress = merge(clean(row.sourcePlay), clean(live.play), clean(row.play)) as typeof row.play
      if (isPlayState(progress, live.sheet!)) {
        original = live
        merged = progress
      }
    } catch {
      /* A recovery copy preserves both versions. */
    }
  }
  const sheet = original?.sheet ?? row.sheet
  const previous = original?.play ?? emptyPlay()
  const combat = zonePlay(merged, [])
  // A temporary transfer does not authorize replacing the library's Skills.
  for (const item of previous.independent) {
    if (!combat.independent.some((s) => s.id === item.id) && sheet.skills.some((s) => s.id === item.id))
      combat.independent = [...combat.independent, item]
  }
  const cleaned = cleanupPlay({ ...combat, notes: previous.notes }, sheet, false)
  const play = applyPlayChange(previous, sheet, () => cleaned)
  if (!isPlayState(play, sheet))
    throw new Error('Could not verify combat progress. The saved Character was left untouched.')
  if (original) return { ...original, play, revision: original.revision + 1, updatedAt: now }
  return {
    id: crypto.randomUUID(),
    name: row.name + ' (Combat Recovery)',
    revision: 1,
    createdAt: now,
    updatedAt: now,
    sheet,
    play,
  }
}

export function saveReturns(
  tx: IDBTransaction,
  rows: CombatReturn[],
  done: (records: Character[]) => void,
  abort: (reason: Error) => void,
) {
  const saved: Character[] = []
  const library = tx.objectStore(characterStore),
    receipts = tx.objectStore(transferStore)
  function write(index: number) {
    const row = rows[index]
    if (!row) return done(saved)
    const marker = 'returned/' + row.id
    const prior = receipts.get(marker)
    const baseline = receipts.get('transfer/' + (row.combatId ?? row.id))
    const startKey = key(row.sourceId, row.sourceRevision)
    const start = receipts.get(startKey)
    const read = library.get(row.sourceId)
    read.onsuccess = () => {
      if (prior.result) return write(index + 1)
      try {
        const record = returnedCharacter({ sourcePlay: start.result, ...row, ...baseline.result }, read.result)
        receipts.delete(startKey)
        library.put(record)
        if (!tx.objectStoreNames.contains(combatStore)) receipts.put(true, marker)
        receipts.delete('transfer/' + (row.combatId ?? row.id))
        saved.push(record)
        write(index + 1)
      } catch (error) {
        abort(error as Error)
      }
    }
  }
  write(0)
}

export function receiveCombat(rows: CombatReturn[]) {
  return transactStores<Character[]>([characterStore, transferStore], 'readwrite', (tx, done, abort) =>
    saveReturns(tx, rows, done, abort),
  )
}
