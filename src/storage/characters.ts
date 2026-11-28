import { normalizeCharacterName } from '../domain/character'
import type { Character } from '../domain/character'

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
  }

  return transact('readwrite', (store, done) => {
    store.add(character)
    done(character)
  })
}

export function renameCharacter(id: string, revision: number, input: string): Promise<Character> {
  const name = normalizeCharacterName(input)

  return transact('readwrite', (store, done, abort) => {
    const request = store.get(id)
    request.onsuccess = () => {
      const saved: Character | undefined = request.result
      if (!saved || saved.revision !== revision) {
        abort(new CharacterChangedError('This character changed in another tab. Review the saved name and try again.'))
        return
      }

      const character = { ...saved, name, revision: saved.revision + 1, updatedAt: new Date().toISOString() }
      store.put(character)
      done(character)
    }
  })
}
