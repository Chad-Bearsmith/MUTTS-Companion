import { useId, useState } from 'react'
import type { Character } from '@mutts/core/domain/character'
import { CharacterChangedError } from '../storage/characters'
import { ExportBackupButton } from './Backups'

export function CharacterActions({ character, dirty = false, onDuplicate, onDelete }: {
  character: Character
  dirty?: boolean
  onDuplicate: (character: Character) => Promise<void>
  onDelete: (character: Character) => Promise<void>
}) {
  const [prompt, setPrompt] = useState<'duplicate' | 'delete' | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const promptId = useId()
  const deleting = prompt === 'delete'

  function toggle(next: 'duplicate' | 'delete') {
    setError('')
    setPrompt(prompt === next ? null : next)
  }

  async function confirm() {
    if (!prompt || busy || dirty) return
    setBusy(true)
    setError('')
    try {
      await (deleting ? onDelete(character) : onDuplicate(character))
    } catch (failure) {
      setError(failure instanceof CharacterChangedError ? failure.message : 'Could not complete this action. Try again.')
    } finally {
      setPrompt(null)
      setBusy(false)
    }
  }

  return (
    <>
      {dirty && <p className="sheet-note">Save or discard your changes to use these actions.</p>}
      <div className="character-action-row">
        <ExportBackupButton label="Export" characterId={character.id} disabled={busy || dirty} />
        <button className="secondary-button" type="button" disabled={busy || dirty} aria-expanded={prompt === 'duplicate'}
          aria-controls={prompt === 'duplicate' ? promptId : undefined} onClick={() => toggle('duplicate')}>Duplicate</button>
        <button className="secondary-button" type="button" disabled={busy || dirty} aria-expanded={deleting}
          aria-controls={deleting ? promptId : undefined} onClick={() => toggle('delete')}>Delete</button>
      </div>
      {prompt && (
        <div id={promptId} role="group" aria-label={deleting ? 'Confirm character deletion' : 'Confirm character duplication'}>
          <p>{deleting ? `Delete ${character.name} from this library? You can export a backup first.` : `Create a copy of ${character.name} in this library?`}</p>
          <div className="backup-actions">
            <button className="secondary-button" type="button" disabled={busy} onClick={() => setPrompt(null)}>Cancel</button>
            <button className="primary-button" type="button" disabled={busy || dirty} onClick={confirm}>{deleting ? 'Confirm Deletion' : 'Confirm Duplication'}</button>
          </div>
        </div>
      )}
      {error && <p className="notice" role="alert">{error}</p>}
    </>
  )
}
