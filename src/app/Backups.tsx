import { useState } from 'react'
import { BackupError, backupFile, readBackup } from '../domain/backup'
import type { CharacterBackup } from '../domain/backup'
import type { Character } from '../domain/character'
import { collectBackupPacks, planBackupPackRestore } from '../library/backup-packs'
import type { ContentPack } from '../library/content-pack'
import { bundledPackEnvironment } from '../library/core'
import { readBackupLibrary, restoreBackup } from '../storage/backup-library'
import type { RestoreEntry } from '../storage/backup-library'
import { CharacterChangedError } from '../storage/characters'

function downloadBackup(characters: readonly Character[], installed: ContentPack[], filename: string) {
  const { contentPacks, unavailable } = collectBackupPacks(characters, installed, bundledPackEnvironment)
  const url = URL.createObjectURL(backupFile(characters, contentPacks))
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  document.body.append(link)
  link.click()
  link.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 30_000)
  return unavailable
}

function packAvailabilityMessage(unavailable: readonly string[]) {
  return unavailable.length ? `Pack files unavailable: ${unavailable.join(', ')}. Linked Tag snapshots are still available.` : ''
}

function errorText(error: unknown, fallback: string): string {
  return error instanceof BackupError ? error.message : fallback
}

export function ExportBackupButton({ label, characterId, expectedRevision, filename, onPrepared }: {
  label: string
  characterId?: string
  expectedRevision?: number
  filename?: string
  onPrepared?: () => void
}) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [warning, setWarning] = useState('')

  async function exportBackup() {
    setBusy(true)
    setError('')
    setWarning('')
    try {
      const { characters, installed } = await readBackupLibrary()
      if (characterId) {
        const character = characters.find(({ id }) => id === characterId)
        if (!character) throw new BackupError('This character could not be found on this device.')
        if (expectedRevision !== undefined && expectedRevision !== character.revision) {
          throw new BackupError('This character changed after the preview opened. Reopen Build to download the current backup.')
        }
        setWarning(packAvailabilityMessage(downloadBackup([character], installed, filename ?? `mutts-character-${characterId}.json`)))
      } else {
        setWarning(packAvailabilityMessage(downloadBackup(characters, installed, 'mutts-library.json')))
      }
      onPrepared?.()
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
      {warning && <p role="status" className="notice">{warning}</p>}
    </div>
  )
}

interface Preview {
  backup: CharacterBackup
  entries: RestoreEntry[]
  packPlan: ReturnType<typeof planBackupPackRestore>
}

async function previewBackup(backup: CharacterBackup): Promise<Preview> {
  const { characters, installed } = await readBackupLibrary()
  const current = new Map(characters.map((character) => [character.id, character]))
  return {
    backup,
    entries: backup.characters.map((character) => ({ character, existing: current.get(character.id) })),
    packPlan: planBackupPackRestore(backup.characters, backup.contentPacks ?? [], installed, bundledPackEnvironment),
  }
}

export function Backups({ onRestore }: { onRestore: (records: Character[]) => void }) {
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
      const { installed } = await readBackupLibrary()
      setMessage(packAvailabilityMessage(downloadBackup([character], installed, `mutts-before-restore-${character.id}.json`)))
    } catch (failure) {
      setError(errorText(failure, 'Could not export the saved character. Try again.'))
    } finally {
      setBusy(null)
    }
  }

  async function restore() {
    if (!preview || busy || preview.packPlan.issues.length) return
    setBusy('restoring')
    setError('')
    try {
      const records = await restoreBackup(preview.entries, preview.backup.contentPacks ?? [])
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
      } else if (failure instanceof BackupError) {
        try {
          const latest = await previewBackup(preview.backup)
          setPreview(latest)
          if (!latest.packPlan.issues.includes(failure.message)) setError(failure.message)
        } catch {
          setPreview(null)
          setError(failure.message)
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
          {!!preview.backup.contentPacks?.length && (
            <section aria-labelledby="restore-packs-title">
              <h4 id="restore-packs-title">Content packs in this backup</h4>
              <ul>
                {preview.backup.contentPacks.map((pack) => {
                  const { displayName, packId, contentVersion } = pack.manifest
                  return <li key={`${packId}@${contentVersion}`}>{displayName} · {packId} {contentVersion}</li>
                })}
              </ul>
              {preview.packPlan.issues.length === 0 && (
                <p>{preview.packPlan.packsToInstall.length === 0
                  ? 'All pack versions in this backup are already installed.'
                  : `${preview.packPlan.packsToInstall.length} pack ${preview.packPlan.packsToInstall.length === 1 ? 'version' : 'versions'} will be installed.`}</p>
              )}
            </section>
          )}
          {preview.packPlan.issues.length > 0 && (
            <div role="alert" className="notice">
              <p>Resolve these pack conflicts before restoring.</p>
              <ul>{preview.packPlan.issues.map((issue) => <li key={issue}>{issue}</li>)}</ul>
            </div>
          )}
          {preview.packPlan.unavailable.length > 0 && (
            <p className="notice">{packAvailabilityMessage(preview.packPlan.unavailable)}</p>
          )}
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
                        onClick={() => void exportExisting(existing)}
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
              <button type="button" className="primary-button" disabled={busy !== null || preview.packPlan.issues.length > 0} onClick={restore}>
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
