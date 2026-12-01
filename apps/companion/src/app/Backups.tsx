import type { LibraryFolder } from '../domain/library-folders'
import { Check } from './Check'
import { useState } from 'react'
import { BackupError } from '@mutts/core/domain/backup'
import { backupFile, readBackup } from '../storage/backup-file'
import type { CharacterBackup } from '@mutts/core/domain/backup'
import type { Character } from '@mutts/core/domain/character'
import { readBackupLibrary, restoreBackup } from '../storage/backup-library'
import type { RestoreEntry } from '../storage/backup-library'
import { CharacterChangedError } from '../storage/characters'

function downloadBackup(characters: readonly Character[], filename: string, folders?: LibraryFolder[]) {
  const url = URL.createObjectURL(backupFile(characters, folders))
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

export function ExportBackupButton({ label, characterId }: {
  label: string
  characterId?: string
}) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function exportBackup() {
    setBusy(true)
    setError('')
    try {
      const { characters, folders } = await readBackupLibrary()
      if (characterId) {
        const character = characters.find(({ id }) => id === characterId)
        if (!character) throw new BackupError('This character could not be found on this device.')
        downloadBackup([character], `mutts-character-${characterId}.json`)
      } else {
        downloadBackup(characters, 'mutts-library.json', folders)
      }
    } catch (failure) {
      setError(errorText(failure, 'Could not export this backup. Try again.'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div>
      <button className="secondary-button" type="button" disabled={busy} onClick={exportBackup}>
        {busy ? 'Preparing backup…' : label}
      </button>
      {error && <p role="alert" className="notice">{error}</p>}
    </div>
  )
}

interface Preview {
  backup: CharacterBackup
  entries: RestoreEntry[]
}

async function previewBackup(backup: CharacterBackup): Promise<Preview> {
  const { characters } = await readBackupLibrary()
  const current = new Map(characters.map((character) => [character.id, character]))
  return {
    backup,
    entries: backup.characters.map((character) => ({ character, existing: current.get(character.id) })),
  }
}

export function Backups({ onRestore }: { onRestore: (result: Awaited<ReturnType<typeof restoreBackup>>) => void }) {
  const [preview, setPreview] = useState<Preview | null>(null)
  const [busy, setBusy] = useState<'reading' | 'restoring' | 'exporting' | null>(null)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const replacements = preview?.entries.filter(({ replace }) => replace).length ?? 0

  async function selectFile(file: File) {
    setBusy('reading')
    setPreview(null)
    setMessage('')
    setError('')
    try {
      setPreview(await previewBackup(await readBackup(file)))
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

  async function exportExisting(character: Character) {
    setBusy('exporting')
    setError('')
    setMessage('')
    try {
      downloadBackup([character], `mutts-before-restore-${character.id}.json`)
    } catch (failure) {
      setError(errorText(failure, 'Could not export the saved character. Try again.'))
    } finally {
      setBusy(null)
    }
  }

  async function restore() {
    if (!preview || busy) return
    setBusy('restoring')
    setError('')
    try {
      const result = await restoreBackup(preview.entries, preview.backup.folders)
      const { records, folders } = result
      onRestore(result)
      setPreview(null)
      setMessage(`Restored ${records.length} ${records.length === 1 ? 'character' : 'characters'}.${preview.backup.folders?.length ? ` Library now has ${folders.length} folders.` : ''}`)
    } catch (failure) {
      if (failure instanceof CharacterChangedError) {
        try {
          setPreview(await previewBackup(preview.backup))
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
    <section className="panel backups" aria-labelledby="backups-title">
      <h2 id="backups-title">Backups</h2>
      <div className="backup-workflows"><section><h3>Export</h3><p>Save sheets and folders in one file.</p>
        <ExportBackupButton label="Export Library" /></section><section><h3>Restore</h3>

      <label htmlFor="backup-file">Restore from a JSON Backup</label>
      <input
        id="backup-file"
        type="file"
        accept=".json,application/json"
        disabled={busy !== null}
        onChange={(event) => {
          const file = event.currentTarget.files?.[0]
          event.currentTarget.value = ''
          if (file) void selectFile(file)
        }}
      />
      </section></div>
      {busy === 'reading' && <p role="status">Reading backup…</p>}
      {message && <p role="status">{message}</p>}
      {error && <p role="alert" className="notice">{error}</p>}

      {preview && (
        <section className="restore-preview" aria-labelledby="restore-title">
          <h3 id="restore-title" tabIndex={-1} autoFocus className="section-heading">Restore Preview</h3>
          <p>Exported {new Date(preview.backup.exportedAt).toLocaleString()}</p>
          {!!preview.backup.folders?.length && <p>{preview.backup.folders.length} library folders in this backup.</p>}
          {preview.entries.length > 0 ? (
            <ul>
              {preview.entries.map(({ character, existing, replace }) => (
                <li key={character.id}>
                  <strong>{character.name}</strong>
                  <p>{character.sheet.skills.length} Skills · {character.sheet.flaws.length} Flaws</p>
                  {existing ? (
                    <>
                      <p>Matches saved character <b>{existing.name}</b>. {replace ? 'Will replace saved character.' : 'Will import as a copy.'}</p>
                      <Check label={`Replace saved character ${existing.name}`} caption={`Replace saved character ${existing.name}`}
                        checked={replace ?? false} disabled={busy !== null}
                        onChange={(checked) => setReplacement(character.id, checked)} />
                      <button
                        type="button"
                        className="secondary-button"
                        disabled={busy !== null}
                        onClick={() => void exportExisting(existing)}
                        aria-label={`Export Saved Version of ${existing.name}`}
                      >Export Saved Version</button>
                    </>
                  ) : <p>Will add as a new character.</p>}
                </li>
              ))}
            </ul>
          ) : <p>This backup contains no characters.</p>}
          {replacements > 0 && (
            <p className="notice">
              {replacements} saved {replacements === 1 ? 'character will' : 'characters will'} be replaced.
              Export the saved versions above to keep a copy.
            </p>
          )}
          <div className="backup-actions">
            {(preview.entries.length > 0 || !!preview.backup.folders?.length) && (
              <button type="button" className="primary-button" disabled={busy !== null} onClick={restore}>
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
              }}
            >Cancel Preview</button>
          </div>
        </section>
      )}
    </section>
  )
}
