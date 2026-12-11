import { useId, useRef, useState } from 'react'
import type { Character } from '@mutts/core/domain/character'
import { ExportBackupButton } from './Backups'

export function CharacterActions({ character, dirty = false, onDuplicate, onDelete }: {
  character: Character
  dirty?: boolean
  onDuplicate: (character: Character) => Promise<void>
  onDelete: (character: Character) => Promise<void>
}) {
  return <LibraryActions name={character.name} dirty={dirty} kind="character"
    exportButton={disabled => <ExportBackupButton label="Export" characterId={character.id} disabled={disabled} />}
    onDuplicate={()=>onDuplicate(character)} onDelete={()=>onDelete(character)}/>
}

export function LibraryActions({name, kind, dirty = false, deleteNote, exportButton, onDuplicate, onDelete}: {
  name: string; kind: string; dirty?: boolean; deleteNote?: string; exportButton: (disabled: boolean) => React.ReactNode
  onDuplicate: () => Promise<void>; onDelete: () => Promise<void>
}) {
  const [prompt, setPrompt] = useState<'duplicate' | 'delete' | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const trigger = useRef<HTMLButtonElement>(null)
  const promptId = useId()
  const deleting = prompt === 'delete'

  function toggle(next: 'duplicate' | 'delete', button: HTMLButtonElement) {
    trigger.current = button
    setError('')
    setPrompt(prompt === next ? null : next)
  }

  async function confirm() {
    if (!prompt || busy || dirty) return
    setBusy(true)
    setError('')
    try {
      await (deleting ? onDelete() : onDuplicate())
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Could not complete this action. Try again.')
    } finally {
      setPrompt(null)
      setBusy(false)
    }
  }

  return (
    <>
      {dirty && <p className="sheet-note">Save or discard your changes to use these actions.</p>}
      <div className="character-action-row">
        {exportButton(busy || dirty)}
        <button className="secondary-button" type="button" disabled={busy || dirty} aria-expanded={prompt === 'duplicate'}
          aria-controls={prompt === 'duplicate' ? promptId : undefined} onClick={e => toggle('duplicate', e.currentTarget)}>Duplicate</button>
        <button className="secondary-button" type="button" disabled={busy || dirty} aria-expanded={deleting}
          aria-controls={deleting ? promptId : undefined} onClick={e => toggle('delete', e.currentTarget)}>Delete</button>
      </div>
      {prompt && (
        <div id={promptId} role="group" aria-label={deleting ? 'Confirm ' + kind + ' deletion' : 'Confirm ' + kind + ' duplication'}>
          <p>{deleting ? `Delete ${name} from this library? ${deleteNote ?? 'You can export a backup first.'}` : `Create a copy of ${name} in this library?`}</p>
          <div className="backup-actions">
            <button className="secondary-button" type="button" disabled={busy} onClick={() => { setPrompt(null); trigger.current?.focus({ preventScroll: true }) }}>Cancel</button>
            <button className="primary-button" type="button" disabled={busy || dirty} onClick={confirm}>{deleting ? 'Confirm Deletion' : 'Confirm Duplication'}</button>
          </div>
        </div>
      )}
      {error && <p className="notice" role="alert">{error}</p>}
    </>
  )
}
