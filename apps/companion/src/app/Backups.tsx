import { exportFilename, selectionName, libraryChoices, type Choice } from '@mutts/core/library/library-selection'
import { libraryTab } from '../domain/library-folders'
import { ChoiceDialog } from './LibraryChoice'
import { entryRecord, type SavedEntry } from '../domain/saved-entries'
import type { BuildEntry } from '@mutts/core/library/item-exchange'
import { downloadEntries, LibraryEntryReview } from './ItemExchange'
import type { EnvironmentalZone } from '../library/environment'
import { downloadZone } from './EnvironmentalZones'
import type { LibraryFolder } from '../domain/library-folders'
import { TransferFilePicker } from './TransferFilePicker'
import { TextImport } from './TextImport'
import { Check } from './Check'
import { useRef, useState } from 'react'
import { sheetTypeName } from '@mutts/core/domain/sheet-type'
import { BackupError } from '@mutts/core/domain/backup'
import { backupFile, readLibraryFile } from '../storage/backup-file'
import type { CharacterBackup } from '@mutts/core/domain/backup'
import type { Character } from '@mutts/core/domain/character'
import { readBackupLibrary } from '../storage/backup-library'
import type { restoreBackup } from '../storage/backup-library'
import type { RestoreEntry } from '../storage/backup-library'
import { CharacterChangedError } from '../storage/characters'

function downloadBackup(characters: readonly Character[], filename: string, folders?: LibraryFolder[], zones?: EnvironmentalZone[], entries?: SavedEntry[]) {
  const url = URL.createObjectURL(backupFile(characters, folders, zones, entries))
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  document.body.append(link)
  link.click()
  link.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 30_000)
}

function errorText(error: unknown, fallback: string): string {
  return error instanceof BackupError ? error.message : fallback
}

export function ExportBackupButton({ label, characterId, disabled = false }: {
  disabled?: boolean
  label: string
  characterId?: string
}) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const [preview,setPreview] = useState<{nodes: Choice[], library: Awaited<ReturnType<typeof readBackupLibrary>>}>()

  async function exportBackup() {
    setBusy(true)
    setError('')
    try {
      const library = await readBackupLibrary()
      const { characters, folders, zones, saved } = library
      if (characterId) {
        const character = characters.find(({ id }) => id === characterId)
        if (!character) throw new BackupError('This character could not be found on this device.')
        downloadBackup([character], exportFilename(character.name))
      } else {
        const nodes = libraryChoices([
          ...folders.map(folder=>({...folder,folder:true})),
          ...[...characters,...zones,...saved].map(row=>({
            id:row.id, name:row.name, tab:libraryTab(row), order:row.placement?.order ?? Number.MAX_SAFE_INTEGER,
            folderId:row.placement?.folderId ?? null,
          })),
        ])
        setPreview({nodes,library})
      }
    } catch (failure) {
      setError(errorText(failure, 'Could not export this backup. Try again.'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div>
      <button className="secondary-button" type="button" disabled={busy || disabled} onClick={exportBackup}>
        {busy ? 'Preparing backup…' : label}
      </button>
      {preview && <ChoiceDialog owner="Sheet Library" nodes={preview.nodes} close={()=>setPreview(undefined)}
        commit={ids=>{
          const {characters,folders,zones,saved} = preview.library
          const chosen = (row:{id:string})=>ids.has(row.id)
          downloadBackup(characters.filter(chosen),exportFilename(selectionName(preview.nodes,ids)),folders.filter(chosen),zones.filter(chosen),saved.filter(chosen))
        }} />}
      {error && <p role="alert" className="notice">{error}</p>}
    </div>
  )
}

interface Preview {
  filename: string
  backup: CharacterBackup
  nodes: Choice[]
  entries: RestoreEntry[]
}

function recordType(row: RestoreEntry['character'] | NonNullable<RestoreEntry['existing']>) {
  if ('entry' in row) return 'function' in row.entry ? 'Skill' : 'Flaw'
  return 'coverage' in row ? 'Environmental Zone' : sheetTypeName(row.sheet?.sheetType)
}

async function previewBackup(backup: CharacterBackup, filename: string): Promise<Preview> {
  const library = await readBackupLibrary()
  const characters = [...library.characters, ...library.zones, ...library.saved]
  const sheets = [...backup.characters, ...(backup.environmentalZones ?? []), ...(backup.savedEntries ?? []).map(row => entryRecord(row))]
  const current = new Map(characters.map((character) => [character.id, character]))
  const names = new Set([...characters, ...sheets].map(({ name }) => name.toLocaleLowerCase()))
  const entries = sheets.map((character): RestoreEntry => {
    const existing = current.get(character.id)
    if (!existing) return { character }
    let suffix = 1
    let copyName = `${character.name} (restored copy)`
    while (names.has(copyName.toLocaleLowerCase())) copyName = `${character.name} (restored copy ${++suffix})`
    names.add(copyName.toLocaleLowerCase())
    return { character, existing, copyName }
  })
  entries.sort((a, b) => Number(!!b.existing) - Number(!!a.existing))
  const nodes = libraryChoices([
    ...(backup.folders ?? []).map(folder=>({...folder,folder:true})),
    ...entries.map(({character,existing})=>{
      const tab = 'entry' in character ? 'function' in character.entry ? 'skills' : 'flaws' :
        'coverage' in character ? 'environment' : character.sheet.sheetType === 'enemy' ? 'enemy' : 'character'
      const info = 'sheet' in character ? character.sheet.skills.length+' Skills · '+character.sheet.flaws.length+' Flaws' : recordType(character)
      return {id:character.id, name:character.name, tab, description:existing?'Matches '+existing.name:info,
        order:character.placement?.order ?? 0,folderId:character.placement?.folderId ?? null}
    }),
  ])
  return { backup, entries, filename, nodes }
}

export function Backups({ restore, hasRecords }: { restore: typeof restoreBackup; hasRecords: boolean }) {
  const [standalone, setStandalone] = useState<{ file: string; entries: BuildEntry[] }>()
  const [preview, setPreview] = useState<Preview | null>(null)
  const [busy, setBusy] = useState<'reading' | 'restoring' | 'exporting' | null>(null)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')


  const fileInput = useRef<HTMLInputElement>(null)
  async function selectFile(file: File) {
    setBusy('reading')
    setPreview(null)
    setMessage('')
    setError('')
    try {
      const data = await readLibraryFile(file)
      if (Array.isArray(data)) setStandalone({ file: file.name, entries: data })
      else setPreview(await previewBackup(data, file.name))
    } catch (failure) {
      setError(errorText(failure, 'Could not read or preview this backup. Try again.'))
    } finally {
      setBusy(null)
    }
  }

  function setReplacement(id: string, replace: boolean) {
    setPreview((current) => current && {
      ...current,
      entries: current.entries.map((entry) => entry.character.id === id ? { ...entry, replace } : entry),
    })
  }

  async function exportExisting(character: Character | EnvironmentalZone | SavedEntry) {
    setBusy('exporting')
    setError('')
    setMessage('')
    try {
      if ('entry' in character) return downloadEntries([character.entry])
      if ('coverage' in character) return downloadZone(character)
      downloadBackup([character], exportFilename(character.name))
    } catch (failure) {
      setError(errorText(failure, 'Could not export the saved character. Try again.'))
    } finally {
      setBusy(null)
    }
  }

  async function applyRestore(ids:Set<string>) {
    if (!preview || busy) return
    setBusy('restoring')
    setError('')
    try {
      const { records, zones, folders, saved } = await restore(preview.entries.filter(row=>ids.has(row.character.id)),
        preview.backup.folders?.filter(folder=>ids.has(folder.id)))
      setPreview(null)
      requestAnimationFrame(() => fileInput.current?.focus())
      const count = records.length + zones.length + saved.length
      const label = saved.length ? (count === 1 ? 'entry' : 'entries') : (count === 1 ? 'sheet' : 'sheets')
      setMessage(`Restored ${count} ${label}.${preview.backup.folders?.length ? ` Library now has ${folders.length} ${folders.length === 1 ? 'folder' : 'folders'}.` : ''}`)
    } catch (failure) {
      if (failure instanceof CharacterChangedError) {
        try {
          setPreview(await previewBackup(preview.backup, preview.filename))
        } catch {
          setError('The library changed after preview. Choose the file again to review the current matches.')
          setPreview(null)
          return
        }
        throw failure
      } else {
        throw new Error('Could not restore the backup. Your saved library is unchanged.',{cause:failure})
      }
    } finally {
      setBusy(null)
    }
  }

  return (
    <section data-update-pending={busy || preview || standalone ? true : undefined} className="panel backups" aria-labelledby="backups-title">
      <h2 id="backups-title">Import &amp; Export</h2>
      <div className="backup-workflows">
        <div className="transfer-export">
          <ExportBackupButton label="Export Library" disabled={!hasRecords} />
        </div>
        <TransferFilePicker id="backup-file" inputRef={fileInput} label="Import Sheets & Library"
          accept=".json,application/json" disabled={busy !== null} selection={preview?.filename}
          onChoose={([file]) => { void selectFile(file) }} />
        <TextImport onImport={async records => {
          await restore(records.map(character => ({ character })))
        }} />
      </div>
      {standalone && <LibraryEntryReview {...standalone} imported={setMessage} close={() => setStandalone(undefined)} />}
      {busy === 'reading' && <p role="status">Reading backup…</p>}
      {message && <p role="status">{message}</p>}
      {error && <p role="alert" className="notice">{error}</p>}

      {preview && <ChoiceDialog owner="Sheet Library" filename={preview.filename} nodes={preview.nodes}
        close={()=>{setPreview(null);fileInput.current?.focus({preventScroll:true})}} commit={applyRestore}
        review={ids=>{
          const selected = preview.entries.filter(row=>ids.has(row.character.id))
          const replacements = selected.filter(row=>row.replace).length
          const copies = selected.filter(row=>row.existing && !row.replace).length
          const entries = new Map(selected.map(row=>[row.character.id,row]))
          return {
            button: replacements ? 'Restore & Replace Selected' : 'Restore Backup',
            disabled: !!busy || selected.some(row=>row.existing && !row.replace && !row.copyName?.trim()),
            notice: error || (copies || replacements ? copies+' to copy · '+replacements+' to replace' : ''),
            detail: id=>{
              const row = entries.get(id)
              if (!row?.existing) return null
              const {existing,character,replace,copyName} = row
              const caption = 'Replace saved '+recordType(existing).toLowerCase()+' '+existing.name
              return <div className="choice-match">
                <Check label={caption} caption={caption} checked={replace ?? false}
                  disabled={!!busy || ('entry' in existing || 'entry' in character ? recordType(existing)!==recordType(character) : ('coverage' in existing)!==('coverage' in character))}
                  onChange={checked=>setReplacement(id,checked)} />
                {!replace && <label>Restored copy name<input value={copyName ?? character.name} required disabled={!!busy}
                  onChange={event=>{
                    const name = event.target.value
                    setPreview(current=>current && {...current, entries:current.entries.map(entry=>
                      entry.character.id===id ? {...entry,copyName:name} : entry)})
                  }} /></label>}
                <button type="button" className="secondary-button" disabled={!!busy} onClick={()=>void exportExisting(existing)}
                  aria-label={'Export Saved Version of '+existing.name}>Export Saved Version</button>
              </div>
            },
          }
        }} />}
    </section>
  )
}
