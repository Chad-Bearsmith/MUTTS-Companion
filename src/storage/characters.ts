import type { BackupCharacter } from '../domain/backup'
import { normalizeCharacterName } from '../domain/character'
import type { Character } from '../domain/character'
import { emptyPlay } from '../domain/play'
import type { PlayState } from '../domain/play'

import { emptySheet, sheetPackLocks } from '../domain/sheet'
import type { CharacterSheet } from '../domain/sheet'

const storeName = 'characters'
const databaseVersion = 1

export class CharacterChangedError extends Error {}

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('mutts-companion', databaseVersion)
    let blocked = false

    request.onupgradeneeded = (event) => {
      if (blocked) {
        request.transaction?.abort()
        return
      }
      if (event.oldVersion < 1) request.result.createObjectStore(storeName, { keyPath: 'id' })
    }
    request.onblocked = () => {
      blocked = true
      reject(new Error('Close other MUTTS tabs and try again.'))
    }
    request.onerror = () => reject(request.error)
    request.onsuccess = () => {
      const database = request.result
      database.onversionchange = () => database.close()
      if (blocked) database.close()
      else resolve(database)
    }
  })
}

async function transact<T>(
  mode: IDBTransactionMode,
  operation: (store: IDBObjectStore, done: (result: T) => void, abort: (reason: Error) => void) => void,
): Promise<T> {
  const database = await openDatabase()
  try {
    return await new Promise<T>((resolve, reject) => {
      const transaction = database.transaction(storeName, mode)
      let result: T
      let reason: Error | undefined
      transaction.oncomplete = () => resolve(result)
      transaction.onabort = () => reject(reason ?? transaction.error ?? new Error('Storage transaction was interrupted.'))
      operation(
        transaction.objectStore(storeName),
        (value) => { result = value },
        (error) => {
          reason = error
          transaction.abort()
        },
      )
    })
  } finally {
    database.close()
  }
}

export function listCharacters(): Promise<Character[]> {
  return transact<Character[]>('readonly', (store, done) => {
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

  return transact('readwrite', (store, done) => {
    store.add(character)
    done(character)
  })
}

function changeCharacter<T>(
  record: Character,
  change: (current: Character, store: IDBObjectStore) => T,
): Promise<T> {
  return transact('readwrite', (store, done, abort) => {
    const request = store.get(record.id)
    request.onsuccess = () => {
      const saved: Character | undefined = request.result
      if (!saved || saved.revision !== record.revision) {
        abort(new CharacterChangedError('This character changed in another tab. Reopen it to review the latest version.'))
        return
      }
      done(change(saved, store))
    }
  })
}

export function saveCharacter(record: Character, name: string, sheet: CharacterSheet): Promise<Character> {
  const normalized = normalizeCharacterName(name)
  return changeCharacter(record, (saved, store) => {
    const ids = new Set(sheet.skills.filter((skill) => skill.function === 'Independent').map(({ id }) => id))
    const play = saved.play && {
      ...saved.play,
      independent: saved.play.independent.filter(({ id }) => ids.has(id)),
    }
    const character = { ...saved, name: normalized, sheet, play, packLocks: sheetPackLocks(sheet), revision: saved.revision + 1, updatedAt: new Date().toISOString() }
    store.put(character)
    return character
  })
}

export function savePlay(
  id: string,
  owner: string | undefined,
  change: (play: PlayState) => PlayState,
): Promise<Character> {
  return transact('readwrite', (store, done, abort) => {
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

export interface RestoreEntry {
  character: BackupCharacter
  existing?: Character
  replace?: boolean
}

export function restoreCharacters(entries: readonly RestoreEntry[]): Promise<Character[]> {
  return transact('readwrite', (store, done, abort) => {
    const request = store.getAll()
    request.onsuccess = () => {
      const current = new Map<string, Character>((request.result as Character[]).map((character) =>
        [character.id, character],
      ))

      // Compare the entire preview before scheduling any writes.
      for (const entry of entries) {
        if (current.get(entry.character.id)?.revision !== entry.existing?.revision) {
          abort(new CharacterChangedError('The library changed after preview. Review the updated matches and try again.'))
          return
        }
      }

      // Keep incoming IDs reserved while allocating IDs for copies.
      const reserved = new Set([...current.keys(), ...entries.map(({ character }) => character.id)])
      const restored: Character[] = []
      for (const { character, existing, replace } of entries) {
        if (existing && replace) {
          const record = { ...character, revision: existing.revision + 1 }
          store.put(record)
          restored.push(record)
        } else {
          let id = character.id
          if (existing) {
            do { id = crypto.randomUUID() } while (reserved.has(id))
            reserved.add(id)
          }
          const record = { ...character, id, revision: 1 }
          store.add(record)
          restored.push(record)
        }
      }
      done(restored)
    }
  })
}
