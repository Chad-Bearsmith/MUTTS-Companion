import { entryRecord, type SavedEntry } from '../domain/saved-entries'
import type { BuildEntry } from '@mutts/core/library/item-exchange'
import { downloadEntries, LibraryEntryReview } from './ItemExchange'
import type { EnvironmentalZone } from '../library/environment'
import { downloadZone } from './EnvironmentalZones'
import type { LibraryFolder } from '../domain/library-folders'
import { TransferFilePicker } from './TransferFilePicker'
import { TextImport } from './TextImport'
import { Check } from './Check'
import { useEffect, useRef, useState } from 'react'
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

  async function exportBackup() {
    setBusy(true)
    setError('')
    try {
      const { characters, folders, zones, saved } = await readBackupLibrary()
      if (characterId) {
        const character = characters.find(({ id }) => id === characterId)
        if (!character) throw new BackupError('This character could not be found on this device.')
        downloadBackup([character], `mutts-character-${characterId}.json`)
      } else {
        downloadBackup(characters, 'mutts-library.json', folders, zones, saved)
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
      {error && <p role="alert" className="notice">{error}</p>}
    </div>
  )
}

interface Preview {
  filename: string
  backup: CharacterBackup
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
  return { backup, entries, filename }
}

export function Backups({ restore, hasRecords }: { restore: typeof restoreBackup; hasRecords: boolean }) {
  const [standalone, setStandalone] = useState<{ file: string; entries: BuildEntry[] }>()
  const [preview, setPreview] = useState<Preview | null>(null)
  const [busy, setBusy] = useState<'reading' | 'restoring' | 'exporting' | null>(null)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const replacements = preview?.entries.filter(({ replace }) => replace).length ?? 0

  const copies = preview?.entries.filter(entry => entry.existing && !entry.replace).length ?? 0
  const needsName = preview?.entries.some(entry => entry.existing && !entry.replace && !entry.copyName?.trim())
  const previewHeading = useRef<HTMLHeadingElement>(null)
  const fileInput = useRef<HTMLInputElement>(null)
  const previewFile = preview?.backup
  useEffect(() => {
    if (previewFile) previewHeading.current?.focus()
  }, [previewFile])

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
      downloadBackup([character], `mutts-before-restore-${character.id}.json`)
    } catch (failure) {
      setError(errorText(failure, 'Could not export the saved character. Try again.'))
    } finally {
      setBusy(null)
    }
  }

  async function applyRestore() {
    if (!preview || busy || needsName) return
    setBusy('restoring')
    setError('')
    try {
      const { records, zones, folders, saved } = await restore(preview.entries, preview.backup.folders)
      setPreview(null)
      requestAnimationFrame(() => fileInput.current?.focus())
      const count = records.length + zones.length + saved.length
      const label = saved.length ? (count === 1 ? 'entry' : 'entries') : (count === 1 ? 'sheet' : 'sheets')
      setMessage(`Restored ${count} ${label}.${preview.backup.folders?.length ? ` Library now has ${folders.length} ${folders.length === 1 ? 'folder' : 'folders'}.` : ''}`)
    } catch (failure) {
      if (failure instanceof CharacterChangedError) {
        try {
          setPreview(await previewBackup(preview.backup, preview.filename))
          setError(failure.message)
        } catch {
          setError('The library changed after preview. Choose the file again to review the current matches.')
          setPreview(null)
        }
      } else {
        setError('Could not restore the backup. Your saved library is unchanged.')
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

      {preview && (
        <section className="restore-preview" aria-labelledby="restore-title">
          <h3 id="restore-title" tabIndex={-1} ref={previewHeading} className="section-heading">Restore Preview</h3>
          <p>Exported {new Date(preview.backup.exportedAt).toLocaleString()}</p>
          <p>{preview.entries.length - copies - replacements} to add · {copies} to copy · {replacements} to replace</p>
          {!!preview.backup.folders?.length && <p>{preview.backup.folders.length} library {preview.backup.folders.length === 1 ? 'folder' : 'folders'} in this backup.</p>}
          {preview.entries.length > 0 ? (
            <ul>
              {preview.entries.map(({ character, existing, replace, copyName }) => (
                <li key={character.id}>
                  <strong>{character.name}</strong>
                  <p>{'entry' in character || 'coverage' in character ? recordType(character) : <>{sheetTypeName(character.sheet.sheetType)} · {character.sheet.skills.length} {character.sheet.skills.length === 1 ? 'Skill' : 'Skills'} · {character.sheet.flaws.length} {character.sheet.flaws.length === 1 ? 'Flaw' : 'Flaws'}</>}</p>
                  {existing ? (
                    <>
                      <p>Matches <b>{existing.name}</b>{'updatedAt' in existing && ' · Saved ' + new Date(existing.updatedAt).toLocaleString()}.</p>
                      <Check label={`Replace saved ${recordType(existing).toLowerCase()} ${existing.name}`} caption={`Replace saved ${recordType(existing).toLowerCase()} ${existing.name}`}
                        checked={replace ?? false} disabled={busy !== null || ('entry' in existing || 'entry' in character ? recordType(existing) !== recordType(character) : ('coverage' in existing) !== ('coverage' in character))}
                        onChange={(checked) => setReplacement(character.id, checked)} />
                      {!replace && <label>Restored copy name<input value={copyName ?? character.name} required
                        disabled={busy !== null} onChange={event => {
                          const name = event.target.value
                          setPreview(current => current && { ...current, entries: current.entries.map(entry =>
                            entry.character.id === character.id ? { ...entry, copyName: name } : entry) })
                        }} /></label>}
                      <button
                        type="button"
                        className="secondary-button"
                        disabled={busy !== null}
                        onClick={() => void exportExisting(existing)}
                        aria-label={`Export Saved Version of ${existing.name}`}
                      >Export Saved Version</button>
                    </>
                  ) : <p>New {'entry' in character ? recordType(character) : 'sheet'}</p>}
                </li>
              ))}
            </ul>
          ) : <p>This backup contains no sheets.</p>}
          {replacements > 0 && (
            <p className="notice">
              {replacements} saved {replacements === 1 ? 'sheet will' : 'sheets will'} be replaced.
              Export the saved versions above to keep a copy.
            </p>
          )}
          <div className="backup-actions">
            {(preview.entries.length > 0 || !!preview.backup.folders?.length) && (
              <button type="button" className="primary-button" disabled={busy !== null || needsName} onClick={applyRestore}>
                {busy === 'restoring' ? 'Restoring…' : replacements ? 'Restore & Replace Selected' : 'Restore Backup'}
              </button>
            )}
            <button
              type="button"
              className="secondary-button"
              disabled={busy !== null}
              onClick={() => {
                setPreview(null)
                setError('')
                fileInput.current?.focus({ preventScroll: true })
              }}
            >Cancel Preview</button>
          </div>
        </section>
      )}
    </section>
  )
}
