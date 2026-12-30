import { remapLibraryBindings } from '@mutts/core/library/item-exchange'
import { prepareSheetImport, refreshOfficialRules } from '@mutts/core/library/official-play'
import { sheetTypeKey } from '@mutts/core/domain/sheet-type'
import type { LibraryFolder } from '../domain/library-folders'
import { sameReferenceData } from '@mutts/core/library/content-pack'
import type { EnvironmentalZone } from '../library/environment'
import type { BackupCharacter, BackupZone } from '@mutts/core/domain/backup'
import type { Character } from '@mutts/core/domain/character'
import { CharacterChangedError } from './characters'
import { entryKind, entryRecord, refreshEntry, type SavedEntry } from '../domain/saved-entries'
import { entryStore, characterStore, zoneStore, folderStore, transactStores } from './database'

interface BackupLibrary {
  saved: SavedEntry[]
  zones: EnvironmentalZone[]
  characters: Character[]
  folders: LibraryFolder[]
}

function readLibrary(transaction: IDBTransaction, ready: (library: BackupLibrary) => void) {
  const characters = transaction.objectStore(characterStore).getAll()
  const zones = transaction.objectStore(zoneStore).getAll()
  const saved = transaction.objectStore(entryStore).getAll()
  const folders = transaction.objectStore(folderStore).getAll()
  // Requests in an IndexedDB transaction finish in submission order.
  folders.onsuccess = () => ready({ saved:saved.result.map(refreshEntry), zones:zones.result, characters: (characters.result as Character[]).map(refreshOfficialRules), folders: folders.result })
}

export function readBackupLibrary(): Promise<BackupLibrary> {
  return transactStores([characterStore, zoneStore, folderStore, entryStore], 'readonly', readLibrary)
}

export interface RestoreEntry {
  character: BackupCharacter | BackupZone | SavedEntry
  existing?: Character | EnvironmentalZone | SavedEntry
  replace?: boolean
  copyName?: string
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

export function restoreBackup(entries: readonly RestoreEntry[], folders: readonly LibraryFolder[] = []):
  Promise<{ saved: SavedEntry[]; records: Character[]; zones: EnvironmentalZone[]; folders: LibraryFolder[] }> {
  return transactStores([characterStore, zoneStore, folderStore, entryStore], 'readwrite', (transaction, done, abort) => {
    readLibrary(transaction, ({ characters, zones, saved, folders: savedFolders }) => {
      const current = new Map([...characters, ...zones, ...saved].map((character) => [character.id, character]))
      // Compare the entire preview before scheduling any writes.
      for (const entry of entries) {
        if (current.get(entry.character.id)?.revision !== entry.existing?.revision) {
          abort(new CharacterChangedError('The library changed after preview. Review the updated matches and try again.'))
          return
        }
      }
      try {
        // Keep incoming IDs reserved while allocating IDs for copies.
        const reserved = new Set([...current.keys(), ...entries.map(({ character }) => character.id)])
        const { additions, remap } = mergeFolders(savedFolders, folders, reserved)
        const folderRecords = transaction.objectStore(folderStore)
        for (const folder of additions) folderRecords.add(folder)
        for (const folder of [...savedFolders, ...additions]) reserved.add(folder.id)
        const restoredEntries: SavedEntry[] = []
        const ids = new Map<string,string>()
        const copies = new Map<string,{id:string; name:string}>()
        for (const {character, existing, replace, copyName} of entries) {
          if ('entry' in character && ((existing && !replace) || savedFolders.some(f => f.id === character.id))) {
            const id = crypto.randomUUID()
            ids.set(character.id, id)
            if ('function' in character.entry)
              copies.set(character.id, {id, name:copyName?.trim() || character.entry.name})
          }
        }
        const restored: Character[] = []
        const restoredZones: EnvironmentalZone[] = []
        const store = transaction.objectStore(characterStore)
        for (const { character, existing, replace, copyName } of entries) {
          if (existing && replace && ('entry' in character || 'entry' in existing) &&
              (!('entry' in character && 'entry' in existing) || entryKind(character.entry) !== entryKind(existing.entry)))
            throw new Error('Incompatible library entries.')
          if ('entry' in character) {
            const {entry,placement} = structuredClone(character)
            entry.id = ids.get(entry.id) ?? entry.id
            if (existing && !replace) entry.name = copyName?.trim() || entry.name
            remapLibraryBindings(entry, copies)
            if (placement?.folderId) placement.folderId = remap.get(placement.folderId) ?? placement.folderId
            const row = refreshEntry(entryRecord({entry,placement}, existing && replace ? existing.revision+1 : 1))
            transaction.objectStore(entryStore).put(row)
            restoredEntries.push(row)
            continue
          }
          if ('coverage' in character) {
            const folder = character.placement?.folderId
            const placement = character.placement && {...character.placement, folderId:folder ? remap.get(folder) ?? folder : null}
            const replacing = replace && existing && 'coverage' in existing
            const copy = !replacing && (existing || savedFolders.some(f=>f.id === character.id))
            const zone = {...character, placement, id:copy ? crypto.randomUUID() : character.id,
              name:copy ? copyName?.trim() || character.name : character.name,
              revision:replacing ? existing.revision+1 : 1, active:replacing ? existing.active : false}
            transaction.objectStore(zoneStore).put(zone)
            restoredZones.push(zone)
            continue
          }
          if (existing && 'coverage' in existing && replace) throw new Error('Incompatible sheet types.')
          const { placement, ...rest } = prepareSheetImport(structuredClone(character))
          const nextPlacement = placement ? { ...placement, folderId: placement.folderId ? remap.get(placement.folderId) ?? placement.folderId : null } :
            replace && sheetTypeKey(existing && 'sheet' in existing ? existing.sheet?.sheetType : undefined) === sheetTypeKey(character.sheet.sheetType) ? existing?.placement : undefined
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
            const record = { ...saved, id, name: existing ? copyName?.trim() || saved.name : saved.name, revision: 1 }
            store.add(record)
            restored.push(record)
          }
        }
        done({ saved: restoredEntries, records: restored, zones: restoredZones, folders: [...savedFolders, ...additions] })
      } catch (error) {
        abort(error instanceof Error ? error : new Error('Could not restore the backup.'))
      }
    })
  })
}
