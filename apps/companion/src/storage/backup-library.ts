import { sheetTypeKey } from '@mutts/core/domain/sheet-type'
import type { LibraryFolder } from '../domain/library-folders'
import { sameReferenceData } from '@mutts/core/library/content-pack'
import { BackupError } from '@mutts/core/domain/backup'
import type { BackupCharacter } from '@mutts/core/domain/backup'
import type { Character } from '@mutts/core/domain/character'
import { planBackupPackRestore } from '@mutts/core/library/backup-packs'
import type { ContentPack } from '@mutts/core/library/content-pack'
import { bundledPackEnvironment } from '../library/core'
import { CharacterChangedError } from './characters'
import { characterStore, contentPackStore, folderStore, transactStores } from './database'

interface BackupLibrary {
  characters: Character[]
  installed: ContentPack[]
  folders: LibraryFolder[]
}

function readLibrary(transaction: IDBTransaction, ready: (library: BackupLibrary) => void) {
  const characters = transaction.objectStore(characterStore).getAll()
  const packs = transaction.objectStore(contentPackStore).getAll()
  const folders = transaction.objectStore(folderStore).getAll()
  // Requests in an IndexedDB transaction finish in submission order.
  folders.onsuccess = () => ready({ characters: characters.result, installed: packs.result, folders: folders.result })
}

export function readBackupLibrary(): Promise<BackupLibrary> {
  return transactStores([characterStore, contentPackStore, folderStore], 'readonly', readLibrary)
}

export interface RestoreEntry {
  character: BackupCharacter
  existing?: Character
  replace?: boolean
}

function mergeFolders(current: LibraryFolder[], incoming: readonly LibraryFolder[], sheetIds: ReadonlySet<string>) {
  const saved = new Map(current.map((folder) => [folder.id, folder]))
  const conflicts = new Set(incoming.filter((folder) => sheetIds.has(folder.id) ||
    (saved.has(folder.id) && !sameReferenceData(saved.get(folder.id), folder))).map(({ tab }) => tab))
  const used = new Set([...saved.keys(), ...sheetIds, ...incoming.map(({ id }) => id)])
  const remap = new Map<string, string>()
  for (const { id, tab } of incoming) {
    if (!conflicts.has(tab)) continue
    let copy: string
    do { copy = crypto.randomUUID() } while (used.has(copy))
    used.add(copy)
    remap.set(id, copy)
  }
  const additions = incoming.filter(({ id }) => remap.has(id) || !saved.has(id)).map((folder) => ({
    ...folder, id: remap.get(folder.id) ?? folder.id,
    folderId: folder.folderId ? remap.get(folder.folderId) ?? folder.folderId : null,
  }))
  return { additions, remap }
}

export function restoreBackup(entries: readonly RestoreEntry[], contentPacks: readonly ContentPack[], folders: readonly LibraryFolder[] = []):
  Promise<{ records: Character[]; folders: LibraryFolder[] }> {
  return transactStores([characterStore, contentPackStore, folderStore], 'readwrite', (transaction, done, abort) => {
    readLibrary(transaction, ({ characters, installed, folders: savedFolders }) => {
      const current = new Map(characters.map((character) => [character.id, character]))
      // Compare the entire preview and pack library before scheduling any writes.
      for (const entry of entries) {
        if (current.get(entry.character.id)?.revision !== entry.existing?.revision) {
          abort(new CharacterChangedError('The library changed after preview. Review the updated matches and try again.'))
          return
        }
      }
      try {
        const plan = planBackupPackRestore(entries.map(({ character }) => character), contentPacks, installed, bundledPackEnvironment, folders)
        if (plan.issues.length) {
          abort(new BackupError(plan.issues[0]))
          return
        }
        const packStore = transaction.objectStore(contentPackStore)
        for (const pack of plan.packsToInstall) packStore.add(pack)

        // Keep incoming IDs reserved while allocating IDs for copies.
        const reserved = new Set([...current.keys(), ...entries.map(({ character }) => character.id)])
        const { additions, remap } = mergeFolders(savedFolders, folders, reserved)
        const folderRecords = transaction.objectStore(folderStore)
        for (const folder of additions) folderRecords.add(folder)
        for (const folder of [...savedFolders, ...additions]) reserved.add(folder.id)
        const restored: Character[] = []
        const store = transaction.objectStore(characterStore)
        for (const { character, existing, replace } of entries) {
          const { placement, ...rest } = character
          const nextPlacement = placement ? { ...placement, folderId: placement.folderId ? remap.get(placement.folderId) ?? placement.folderId : null } :
            replace && sheetTypeKey(existing?.sheet?.sheetType) === sheetTypeKey(character.sheet.sheetType) ? existing?.placement : undefined
          const saved = { ...rest, ...(nextPlacement && { placement: nextPlacement }) }
          if (existing && replace) {
            const record = { ...saved, revision: existing.revision + 1 }
            store.put(record)
            restored.push(record)
          } else {
            let id = character.id
            if (existing || savedFolders.some((folder) => folder.id === id)) {
              do { id = crypto.randomUUID() } while (reserved.has(id))
              reserved.add(id)
            }
            const record = { ...saved, id, revision: 1 }
            store.add(record)
            restored.push(record)
          }
        }
        done({ records: restored, folders: [...savedFolders, ...additions] })
      } catch (error) {
        abort(error instanceof Error ? error : new Error('Could not restore the backup.'))
      }
    })
  })
}
