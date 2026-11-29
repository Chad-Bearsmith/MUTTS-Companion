import { normalizeCharacterName } from '../domain/character'
import type { Character } from '../domain/character'
import { emptyPlay } from '../domain/play'
import type { PlayState } from '../domain/play'

import { emptySheet, sheetPackLocks } from '../domain/sheet'
import type { CharacterSheet, PackLock } from '../domain/sheet'
import { isSelectedPackList } from '../domain/sheet-validation'
import { CharacterPackError, reviewCharacterPacks } from '../library/character-packs'
import { bundledPackEnvironment } from '../library/core'
import { preparePackMigration } from '../library/pack-migration'
import type { PackMigrationRequest } from '../library/pack-migration'
import { listInstalledPacks } from './content-packs'
import { characterStore, transact } from './database'

export class CharacterChangedError extends Error {}

export function listCharacters(): Promise<Character[]> {
  return transact<Character[]>(characterStore, 'readonly', (store, done) => {
    const request = store.getAll()
    request.onsuccess = () => done(request.result)
  })
}

export function createCharacter(input: string): Promise<Character> {
  const now = new Date().toISOString()
  const character: Character = {
    id: crypto.randomUUID(),
    name: normalizeCharacterName(input),
    revision: 1,
    createdAt: now,
    updatedAt: now,
    sheet: emptySheet(),
  }

  return transact(characterStore, 'readwrite', (store, done) => {
    store.add(character)
    done(character)
  })
}

function changeCharacter<T>(
  record: Character,
  change: (current: Character, store: IDBObjectStore) => T,
): Promise<T> {
  return transact(characterStore, 'readwrite', (store, done, abort) => {
    const request = store.get(record.id)
    request.onsuccess = () => {
      const saved: Character | undefined = request.result
      if (!saved || saved.revision !== record.revision) {
        abort(new CharacterChangedError('This character changed in another tab. Reopen it to review the latest version.'))
        return
      }
      try {
        done(change(saved, store))
      } catch (error) {
        abort(error instanceof Error ? error : new Error('Could not save the character.'))
      }
    }
  })
}

export async function saveCharacter(record: Character, name: string, sheet: CharacterSheet, selectedPacks: PackLock[]): Promise<Character> {
  const normalized = normalizeCharacterName(name)
  if (!isSelectedPackList(selectedPacks)) throw new CharacterPackError('Choose one installed version per content pack.')
  const packLocks = sheetPackLocks(sheet)
  const hasLocalPacks = selectedPacks.length > 0 || packLocks.some(({ packId }) => !packId.startsWith('mutts.'))
  // Installed versions are immutable and this app only adds versions to the library.
  const installed = hasLocalPacks ? await listInstalledPacks() : []
  return changeCharacter(record, (saved, store) => {
    if (hasLocalPacks) {
      const previous = reviewCharacterPacks(saved.selectedPacks ?? [], sheetPackLocks(saved.sheet ?? emptySheet()),
        installed, bundledPackEnvironment)
      const next = reviewCharacterPacks(selectedPacks, packLocks, installed, bundledPackEnvironment)
      const newIssue = next.issues.find((issue) => !previous.issues.includes(issue))
      if (newIssue) throw new CharacterPackError(newIssue)
    }
    const ids = new Set(sheet.skills.filter((skill) => skill.function === 'Independent').map(({ id }) => id))
    const play = saved.play && {
      ...saved.play,
      independent: saved.play.independent.filter(({ id }) => ids.has(id)),
    }
    const character = { ...saved, name: normalized, sheet, play, packLocks, selectedPacks,
      revision: saved.revision + 1, updatedAt: new Date().toISOString() }
    store.put(character)
    return character
  })
}

export async function migrateCharacterPack(record: Character, request: PackMigrationRequest): Promise<Character> {
  // Installed versions are immutable. The saved character revision is checked in the write transaction.
  const installed = await listInstalledPacks()
  return changeCharacter(record, (saved, store) => {
    const result = preparePackMigration(saved.sheet ?? emptySheet(), saved.selectedPacks ?? [],
      request, installed, bundledPackEnvironment)
    if (!result.sheet) throw new CharacterPackError(result.issues[0] ?? 'Review the migration before saving.')
    const migrated = {
      ...saved,
      sheet: result.sheet,
      selectedPacks: result.selectedPacks,
      packLocks: sheetPackLocks(result.sheet),
      revision: saved.revision + 1,
      updatedAt: new Date().toISOString(),
    }
    store.put(migrated)
    return migrated
  })
}

export function savePlay(
  id: string,
  owner: string | undefined,
  change: (play: PlayState) => PlayState,
): Promise<Character> {
  return transact(characterStore, 'readwrite', (store, done, abort) => {
    const request = store.get(id)
    request.onsuccess = () => {
      const saved = request.result as Character | undefined
      if (!saved || (owner && !saved.sheet?.skills.some((skill) => skill.id === owner && skill.function === 'Independent'))) {
        abort(new CharacterChangedError('This sheet changed in another tab. Reopen it to continue.'))
        return
      }
      let play: PlayState
      try {
        play = change(saved.play ?? emptyPlay())
      } catch (error) {
        abort(error instanceof Error ? error : new Error('Could not update play state.'))
        return
      }
      const character = { ...saved, play, revision: saved.revision + 1, updatedAt: new Date().toISOString() }
      store.put(character)
      done(character)
    }
  })
}

export function duplicateCharacter(record: Character): Promise<Character> {
  return changeCharacter(record, (saved, store) => {
    const now = new Date().toISOString()
    const copy = { ...saved, id: crypto.randomUUID(), name: `${saved.name} (copy)`, revision: 1, createdAt: now, updatedAt: now }
    store.add(copy)
    return copy
  })
}

export function deleteCharacter(record: Character): Promise<string> {
  return changeCharacter(record, (saved, store) => {
    store.delete(saved.id)
    return saved.id
  })
}
