import { packLockKey } from '@mutts/core/domain/sheet'
import type { ContentPack } from '@mutts/core/library/content-pack'
import type { Character } from '@mutts/core/domain/character'
import { libraryNodes } from '../domain/library-folders'
import type { LibraryFolder, LibraryNode } from '../domain/library-folders'
import { sheetTypeKey } from '@mutts/core/domain/sheet-type'
import type { SheetType } from '@mutts/core/domain/sheet-type'
import { CharacterChangedError } from './characters'
import { characterStore, contentPackStore, folderStore, transact, transactStores } from './database'

export function listFolders(): Promise<LibraryFolder[]> {
  return transact(folderStore, 'readonly', (store, done) => {
    const request = store.getAll()
    request.onsuccess = () => done(request.result)
  })
}

export interface LibrarySnapshot { folders: LibraryFolder[]; sheets: Character[] }

export function saveOrganization(
  tab: string, type: SheetType | undefined, before: readonly LibraryNode[], after: readonly LibraryNode[],
  revisions: ReadonlyMap<string, number>,
): Promise<LibrarySnapshot> {
  return transactStores([characterStore, contentPackStore, folderStore], 'readwrite', (transaction, done, abort) => {
    const folderRecords = transaction.objectStore(folderStore)
    const sheetRecords = transaction.objectStore(characterStore)
    const folders = folderRecords.getAll()
    const sheets = sheetRecords.getAll()
    const packs = transaction.objectStore(contentPackStore).getAll()

    packs.onsuccess = () => {
      const allFolders = folders.result as LibraryFolder[]
      const allSheets = sheets.result as Character[]
      const currentNodes = libraryNodes(allFolders, allSheets, tab)
      const prior = new Map(before.map((node) => [node.id, node]))
      const stale = new CharacterChangedError('This library changed in another tab. Cancel Organize or reopen the folder controls to try again.')
      if (currentNodes.length !== prior.size || currentNodes.some((node) => {
        const original = prior.get(node.id)
        return !original || original.folderId !== node.folderId || original.order !== node.order || original.name !== node.name
      })) {
        abort(stale)
        return
      }
      const next = new Map(after.map((node) => [node.id, node]))
      const currentSheets = allSheets.filter(({ sheet }) => sheetTypeKey(sheet?.sheetType) === tab)
      if (currentSheets.some((sheet) => !next.has(sheet.id) && sheet.revision !== revisions.get(sheet.id))) {
        abort(stale)
        return
      }

      if (typeof type === 'object' && after.some(({ kind }) => kind === 'folder')) {
        const key = packLockKey(type)
        const installed = (packs.result as ContentPack[]).some(({ manifest }) => packLockKey(manifest) === key)
        const pinned = [...allFolders.map(({ type }) => type), ...allSheets.map(({ sheet }) => sheet?.sheetType)]
          .some((type) => typeof type === 'object' && packLockKey(type) === key)
        if (!installed && !pinned) {
          abort(new CharacterChangedError('This sheet type was uninstalled. Reopen the library to continue.'))
          return
        }
      }
      const savedFolders: LibraryFolder[] = []
      for (const folder of allFolders) {
        if (folder.tab !== tab) {
          savedFolders.push(folder)
        } else if (!next.has(folder.id)) {
          folderRecords.delete(folder.id)
        }
      }
      for (const node of after) {
        if (node.kind !== 'folder') continue
        const { id, name, folderId, order } = node
        const record: LibraryFolder = { id, name, folderId, order, tab, ...(typeof type === 'object' && { type }) }
        folderRecords.put(record)
        savedFolders.push(record)
      }

      const savedSheets: Character[] = []
      for (const sheet of allSheets) {
        const node = next.get(sheet.id)
        if (sheetTypeKey(sheet.sheet?.sheetType) !== tab) {
          savedSheets.push(sheet)
        } else if (!node) {
          sheetRecords.delete(sheet.id)
        } else {
          const original = prior.get(node.id)
          const moved = original && (original.order !== node.order || original.folderId !== node.folderId)
          if (moved) {
            const record = { ...sheet, placement: { folderId: node.folderId, order: node.order }, revision: sheet.revision + 1 }
            sheetRecords.put(record)
            savedSheets.push(record)
          } else {
            savedSheets.push(sheet)
          }
        }
      }
      done({ folders: savedFolders, sheets: savedSheets })
    }
  })
}
