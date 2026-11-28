import { useState } from 'react'
import { BackupError, backupFile, readBackup } from '../domain/backup'
import type { CharacterBackup } from '../domain/backup'
import type { Character } from '../domain/character'
import { CharacterChangedError, listCharacters, restoreCharacters } from '../storage/characters'
import type { RestoreEntry } from '../storage/characters'

function downloadBackup(characters: readonly Character[], filename: string) {
  const url = URL.createObjectURL(backupFile(characters))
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

export function ExportBackupButton({ label, characterId }: { label: string; characterId?: string }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function exportBackup() {
    setBusy(true)
    setError('')
    try {
      const characters = await listCharacters()
      if (characterId) {
        const character = characters.find(({ id }) => id === characterId)
        if (!character) throw new BackupError('This character could not be found on this device.')
        downloadBackup([character], `mutts-character-${characterId}.json`)
      } else {
        downloadBackup(characters, 'mutts-library.json')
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
  const current = new Map((await listCharacters()).map((character) => [character.id, character]))
  return {
    backup,
    entries: backup.characters.map((character) => ({ character, existing: current.get(character.id) })),
  }
}

export function Backups({ onRestore }: { onRestore: (records: Character[]) => void }) {
  const [preview, setPreview] = useState<Preview | null>(null)
  const [busy, setBusy] = useState<'reading' | 'restoring' | null>(null)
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

  function exportExisting(character: Character) {
    setError('')
    try {
      downloadBackup([character], `mutts-before-restore-${character.id}.json`)
    } catch (failure) {
      setError(errorText(failure, 'Could not export the saved character. Try again.'))
    }
  }

  async function restore() {
    if (!preview || busy) return
    setBusy('restoring')
    setError('')
    try {
      const records = await restoreCharacters(preview.entries)
      onRestore(records)
      setPreview(null)
      setMessage(`Restored ${records.length} ${records.length === 1 ? 'character' : 'characters'}.`)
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
      <ExportBackupButton label="Export library" />

      <label htmlFor="backup-file">Restore from a JSON backup</label>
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
      {busy === 'reading' && <p role="status">Reading backup…</p>}
      {message && <p role="status">{message}</p>}
      {error && <p role="alert" className="notice">{error}</p>}

      {preview && (
        <section className="restore-preview" aria-labelledby="restore-title">
          <h3 id="restore-title">Restore preview</h3>
          <p>Exported {new Date(preview.backup.exportedAt).toLocaleString()}</p>
          {preview.entries.length > 0 ? (
            <ul>
              {preview.entries.map(({ character, existing, replace }) => (
                <li key={character.id}>
                  <strong>{character.name}</strong>
                  <p>{character.sheet.skills.length} Skills · {character.sheet.flaws.length} Flaws</p>
                  {existing ? (
                    <>
                      <p>Matches saved character <b>{existing.name}</b>. {replace ? 'Will replace saved character.' : 'Will import as a copy.'}</p>
                      <label className="replace-option">
                        <input
                          type="checkbox"
                          checked={replace ?? false}
                          disabled={busy !== null}
                          onChange={(event) => setReplacement(character.id, event.target.checked)}
                        />
                        Replace saved character {existing.name}
                      </label>
                      <button
                        type="button"
                        className="secondary-button"
                        disabled={busy !== null}
                        onClick={() => exportExisting(existing)}
                        aria-label={`Export saved version of ${existing.name}`}
                      >Export saved version</button>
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
            {preview.entries.length > 0 && (
              <button type="button" className="primary-button" disabled={busy !== null} onClick={restore}>
                {busy === 'restoring' ? 'Restoring…' : replacements ? 'Restore and replace selected' : 'Restore backup'}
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
            >Cancel preview</button>
          </div>
        </section>
      )}
    </section>
  )
}
