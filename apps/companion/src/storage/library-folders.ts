import { refreshOfficialRules } from '../library/current-rules'
import type { LibraryRecord } from '../domain/library-folders'
import { libraryNodes, libraryTab } from '../domain/library-folders'
import type { LibraryFolder, LibraryNode } from '../domain/library-folders'
import { CharacterChangedError } from './characters'
import { refreshEntry } from '../domain/saved-entries'
import { entryStore, characterStore, zoneStore, folderStore, transact, transactStores } from './database'

export function listFolders(): Promise<LibraryFolder[]> {
  return transact(folderStore, 'readonly', (store, done) => {
    const request = store.getAll()
    request.onsuccess = () => done(request.result)
  })
}

export interface LibrarySnapshot { folders: LibraryFolder[]; sheets: LibraryRecord[] }

export function saveOrganization(
  tab: string, before: readonly LibraryNode[], after: readonly LibraryNode[],
  revisions: ReadonlyMap<string, number>,
): Promise<LibrarySnapshot> {
  const recordsStore = tab === 'skills' || tab === 'flaws' ? entryStore : tab === 'environment' ? zoneStore : characterStore
  return transactStores([recordsStore, folderStore], 'readwrite', (transaction, done, abort) => {
    const folderRecords = transaction.objectStore(folderStore)
    const sheetRecords = transaction.objectStore(recordsStore)
    const folders = folderRecords.getAll()
    const sheets = sheetRecords.getAll()

    sheets.onsuccess = () => {
      const allFolders = folders.result as LibraryFolder[]
      const allSheets = (sheets.result as LibraryRecord[]).map(row => 'entry' in row ? refreshEntry(row) : 'coverage' in row ? row : refreshOfficialRules(row))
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
      const currentSheets = allSheets.filter(row => libraryTab(row) === tab)
      if (currentSheets.some((sheet) => !next.has(sheet.id) && sheet.revision !== revisions.get(sheet.id))) {
        abort(stale)
        return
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
        const record: LibraryFolder = { id, name, folderId, order, tab }
        folderRecords.put(record)
        savedFolders.push(record)
      }

      const savedSheets: LibraryRecord[] = []
      for (const sheet of allSheets) {
        const node = next.get(sheet.id)
        if (libraryTab(sheet) !== tab) {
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
