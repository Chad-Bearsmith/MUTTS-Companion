import { useEffect, useId, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { normalizeCharacterName } from '@mutts/core/domain/character'

export function LibraryCreateForm({ label, onSave, onCancel, folder = false }: { label: string; folder?: boolean; onCancel?: () => void; onSave: (name: string) => Promise<void> }) {
  const [name, setName] = useState('')
  const nameInput = useRef<HTMLInputElement>(null)
  const fieldId = useId()
  const opened = Boolean(onCancel)
  useEffect(() => { if (opened) nameInput.current?.focus() }, [opened])
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (saving) return
    let normalized: string
    try {
      normalized = folder ? name.trim() : normalizeCharacterName(name)
      if (!normalized) throw new Error()
    } catch {
      setError('Enter a name.')
      return
    }

    setError('')
    setSaving(true)
    try {
      await onSave(normalized)
      setName(normalized)
    } catch {
      setError(`Could not save the ${label.toLowerCase()} on this device. Try again.`)
    } finally {
      setSaving(false)
    }
  }

  return (
    <form aria-label={`New ${label}`} data-update-pending={name || saving ? true : undefined} onSubmit={submit} aria-busy={saving} className="name-form">
      <h2>{opened ? `New ${label}` : `Create ${/^[aeiou]/i.test(label) ? 'an' : 'a'} ${label}`}</h2>
      <label htmlFor={fieldId}>{label} Name</label>
      <div className="name-fields">
        <input
          id={fieldId} maxLength={folder ? 100 : undefined} ref={nameInput}
          name={folder ? 'folder-name' : 'character-name'}
          value={name}
          onChange={(event) => {
            setName(event.target.value)
            setError('')
          }}
          required
          readOnly={saving}
          autoComplete="off"
          aria-describedby={error ? fieldId + '-error' : undefined}
        />
        <button className="primary-button" disabled={saving}>{saving ? 'Saving…' : 'Create'}</button>
      </div>
      {onCancel && <button className="text-button" type="button" disabled={saving} onClick={onCancel}>Cancel</button>}
      {error && <p id={fieldId + '-error'} role="alert" className="notice">{error}</p>}
    </form>
  )
}
