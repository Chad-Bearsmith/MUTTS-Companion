import { useEffect, useState } from 'react'
import { PortraitField } from './PortraitField'
import type { SheetIdentity } from '../storage/characters'

export function IdentityEditor({ identity, sheetType, onSave, onDirtyChange }: {
  identity: SheetIdentity
  sheetType: string
  onSave: (base: SheetIdentity, draft: SheetIdentity) => Promise<void>
  onDirtyChange: (dirty: boolean) => void
}) {
  const [edit, setEdit] = useState<{ base: SheetIdentity; draft: SheetIdentity } | null>(null)
  const [loading, setLoading] = useState(false)
  const [saving, setSaving] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const draft = edit?.draft ?? identity
  const pending = Boolean(edit) || loading || saving
  useEffect(() => {
    onDirtyChange(pending)
    if (!pending) return
    const warn = (event: BeforeUnloadEvent) => event.preventDefault()
    window.addEventListener('beforeunload', warn)
    return () => { onDirtyChange(false); window.removeEventListener('beforeunload', warn) }
  }, [pending, onDirtyChange])

  function change(patch: Partial<SheetIdentity>) {
    setMessage('')
    setError('')
    setEdit(previous => {
      const base = previous?.base ?? identity
      const draft = { ...(previous?.draft ?? identity), ...patch }
      return draft.name === base.name && draft.description === base.description && draft.art === base.art ? null : { base, draft }
    })
  }

  async function save() {
    if (!edit || loading || saving) return
    setSaving(true)
    setError('')
    try {
      await onSave(edit.base, edit.draft)
      setEdit(null)
      setMessage('Identity saved on this device.')
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Could not save the identity. Try again.')
    } finally { setSaving(false) }
  }

  return <form className="panel identity-editor" aria-label="Identity" onSubmit={event => { event.preventDefault(); void save() }}>
    <h3>Identity</h3>
    <fieldset disabled={saving}>
      <PortraitField art={draft.art} alt={'Art for ' + identity.name} label="Choose Portrait" onChange={art => change({ art })} onLoading={setLoading} />
      <div className="identity-writing">
        <label>{sheetType} Name<input required value={draft.name} onChange={event => change({ name: event.target.value })} /></label>
        <label>Description<textarea value={draft.description} onChange={event => change({ description: event.target.value })} /></label>
      </div>
    </fieldset>
    {error && <p role="alert">{error}</p>}
    {edit && <div className="identity-actions">
      <button type="submit" className="primary-button" disabled={loading || saving}>{saving ? 'Saving…' : 'Save Identity'}</button>
      <button type="button" className="secondary-button" disabled={loading || saving} onClick={() => { setEdit(null); setError(''); setMessage('') }}>Discard Changes</button>
    </div>}
    {message && <small role="status">{message}</small>}
  </form>
}
