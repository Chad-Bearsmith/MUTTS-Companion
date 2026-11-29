import { BackupError } from '../domain/backup'
import type { BackupCharacter } from '../domain/backup'
import type { Character } from '../domain/character'
import { planBackupPackRestore } from '../library/backup-packs'
import type { ContentPack } from '../library/content-pack'
import { bundledPackEnvironment } from '../library/core'
import { CharacterChangedError } from './characters'
import { characterStore, contentPackStore, transactStores } from './database'

interface BackupLibrary {
  characters: Character[]
  installed: ContentPack[]
}

function readLibrary(transaction: IDBTransaction, ready: (library: BackupLibrary) => void) {
  const characters = transaction.objectStore(characterStore).getAll()
  const packs = transaction.objectStore(contentPackStore).getAll()
  // Requests in an IndexedDB transaction finish in submission order.
  packs.onsuccess = () => ready({ characters: characters.result, installed: packs.result })
}

export function readBackupLibrary(): Promise<BackupLibrary> {
  return transactStores([characterStore, contentPackStore], 'readonly', readLibrary)
}

export interface RestoreEntry {
  character: BackupCharacter
  existing?: Character
  replace?: boolean
}

export function restoreBackup(entries: readonly RestoreEntry[], contentPacks: readonly ContentPack[]): Promise<Character[]> {
  return transactStores([characterStore, contentPackStore], 'readwrite', (transaction, done, abort) => {
    readLibrary(transaction, ({ characters, installed }) => {
      const current = new Map(characters.map((character) => [character.id, character]))
      // Compare the entire preview and pack library before scheduling any writes.
      for (const entry of entries) {
        if (current.get(entry.character.id)?.revision !== entry.existing?.revision) {
          abort(new CharacterChangedError('The library changed after preview. Review the updated matches and try again.'))
          return
        }
      }
      try {
        const plan = planBackupPackRestore(entries.map(({ character }) => character), contentPacks, installed, bundledPackEnvironment)
        if (plan.issues.length) {
          abort(new BackupError(plan.issues[0]))
          return
        }
        const packStore = transaction.objectStore(contentPackStore)
        for (const pack of plan.packsToInstall) packStore.add(pack)

        // Keep incoming IDs reserved while allocating IDs for copies.
        const reserved = new Set([...current.keys(), ...entries.map(({ character }) => character.id)])
        const restored: Character[] = []
        const store = transaction.objectStore(characterStore)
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
      } catch (error) {
        abort(error instanceof Error ? error : new Error('Could not restore the backup.'))
      }
    })
  })
}
