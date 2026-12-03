import { useEffect, useRef, useState } from 'react'
import type { PlayState } from '@mutts/core/domain/play'

type Draft = { base: string; text: string }

function readDraft(key: string, saved: string): Draft {
  try {
    const draft = JSON.parse(sessionStorage.getItem(key) ?? 'null')
    if (typeof draft?.base === 'string' && typeof draft.text === 'string') return draft
  } catch { /* IndexedDB saves also work when session storage is unavailable. */ }
  return { base: saved, text: saved }
}

export function SessionNotes({ id, saved, save }: {
  id: string
  saved: string
  save: (change: (state: PlayState) => PlayState) => Promise<void>
}) {
  const key = 'mutts-note-draft:' + id
  const [initial] = useState(() => readDraft(key, saved))
  const [text, setText] = useState(initial.text)
  const [message, setMessage] = useState('')
  const [conflict, setConflict] = useState<string | null>(() =>
    initial.base !== saved && initial.text !== saved ? saved : null)
  const draft = useRef(initial)
  const writing = useRef(false)

  function remember() {
    try {
      if (draft.current.text === draft.current.base) sessionStorage.removeItem(key)
      else sessionStorage.setItem(key, JSON.stringify(draft.current))
    } catch { /* Keep saving the draft to IndexedDB. */ }
  }

  async function persist() {
    if (writing.current) return
    writing.current = true
    setMessage('Saving…')
    try {
      while (draft.current.text !== draft.current.base) {
        const { base, text } = draft.current
        let other: string | null = null
        try {
          await save(current => {
            if (current.notes !== base && current.notes !== text) {
              other = current.notes
              throw new Error('Notes changed in another tab.')
            }
            return { ...current, notes: text }
          })
        } catch {
          if (other !== null) {
            setConflict(other)
            setMessage('Notes changed in another tab. Your text is still here.')
          } else setMessage('Could not save these notes. Try again.')
          return
        }
        draft.current.base = text
        remember()
      }
      setMessage('Saved on this device')
    } finally { writing.current = false }
  }

  useEffect(() => {
    // A reload may interrupt the last IndexedDB write. Resume the recovered draft.
    if (initial.base !== initial.text && conflict === null) void persist()
    // Run once for this sheet, with its initial stored draft.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  function change(next: string) {
    draft.current.text = next
    setText(next)
    remember()
    if (conflict === null) void persist()
  }

  function resolve(useSaved: boolean) {
    if (conflict === null) return
    draft.current.base = conflict
    setConflict(null)
    setMessage('')
    if (useSaved) {
      draft.current.text = conflict
      setText(conflict)
    }
    remember()
    void persist()
  }

  return <div className="session-notes" data-update-pending={text !== saved || undefined}>
    <label>Session Notes<textarea value={text} maxLength={20000} onChange={event => change(event.currentTarget.value)} /></label>
    {message && <small role="status">{message}</small>}
    {conflict !== null && <div className="panel"><h3>Saved notes from the other tab</h3>
      <p style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{conflict || 'Empty notes'}</p>
      <div className="backup-actions"><button type="button" className="secondary-button" onClick={() => resolve(true)}>Use saved notes</button>
        <button type="button" className="secondary-button" onClick={() => resolve(false)}>Save my notes</button></div></div>}
    {message.startsWith('Could not save') && <button type="button" className="secondary-button" onClick={() => void persist()}>Retry save</button>}
  </div>
}
