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
  sourceId: string
  sourceRevision?: number
  sourceUpdated?: string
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
  const original =
    current &&
    !isEnemy(current.sheet?.sheetType) &&
    current.revision === row.sourceRevision &&
    current.updatedAt === row.sourceUpdated
      ? refreshOfficialRules(current)
      : undefined
  const sheet = original?.sheet ?? row.sheet
  const previous = original?.play ?? emptyPlay()
  const combat = zonePlay(row.play, [])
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
    const baseline = receipts.get('transfer/' + row.id)
    const read = library.get(row.sourceId)
    read.onsuccess = () => {
      if (prior.result) return write(index + 1)
      try {
        const record = returnedCharacter({ ...row, ...baseline.result }, read.result)
        library.put(record)
        if (!tx.objectStoreNames.contains(combatStore)) receipts.put(true, marker)
        receipts.delete('transfer/' + row.id)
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
