import type { BuildEntry } from '@mutts/core/library/item-exchange'
import { isCharacterSheet } from '@mutts/core/domain/sheet-validation'
import { editorRecord, entryRecord, refreshEntry, type SavedEntry } from '../domain/saved-entries'
import { entryStore, transact } from './database'
import { CharacterChangedError } from './characters'

export function listEntries(): Promise<SavedEntry[]> {
  return transact(entryStore, 'readonly', (store,done) => {
    const request = store.getAll()
    request.onsuccess = () => done(request.result.map(refreshEntry))
  })
}

function validate(row: SavedEntry) {
  if (!isCharacterSheet(editorRecord(row).sheet)) throw new Error('Check the name, points and Tags before saving.')
}

export function addEntries(entries: BuildEntry[]): Promise<SavedEntry[]> {
  const rows = entries.map(entry => entryRecord({entry}))
  rows.forEach(validate)
  return transact(entryStore, 'readwrite', (store,done) => {
    for (const row of rows) store.add(row)
    done(rows)
  })
}

export function changeEntry(id: string, revision: number, entry?: BuildEntry): Promise<SavedEntry | undefined> {
  return transact(entryStore, 'readwrite', (store,done,abort) => {
    const request = store.get(id)
    request.onsuccess = () => {
      const old: SavedEntry | undefined = request.result
      if (!old || revision !== old.revision || (entry && entry.id !== id))
        return abort(new CharacterChangedError('This entry changed in another tab. Reload it before saving.'))
      if (!entry) {
        store.delete(id)
        return done(undefined)
      }
      const next = entryRecord({entry, placement:old.placement}, revision+1)
      try { validate(next) } catch (error) { return abort(error as Error) }
      store.put(next)
      done(next)
    }
  })
}
