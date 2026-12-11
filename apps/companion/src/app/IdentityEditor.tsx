import { useEffect, useRef, useState } from 'react'
import type { ReactNode, Ref } from 'react'
import { readPortrait } from './read-portrait'
import { SheetIcon } from './SheetIcon'
import { SheetThumbnail } from './SheetThumbnail'

type Identity = { name: string; art?: string }
type Props<T extends Identity> = {
  kind: string
  value: T
  update?: (base: T, next: T) => Promise<void>
  busy?: boolean
  titleRef?: Ref<HTMLHeadingElement>
  children?: ReactNode
}

export function IdentityEditor<T extends Identity>({kind, value, update, busy, titleRef, children}: Props<T>) {
  const [rename, setRename] = useState<T | null>(null)
  const [portrait, setPortrait] = useState<T | null>(null)
  const [saving, setSaving] = useState(false)
  const [error, report] = useState('')
  const thumbnail = <SheetThumbnail name={value.name} art={value.art} />

  async function save(base: T, change: Partial<Identity>) {
    if (!update || saving) return false
    setSaving(true)
    report('')
    try {
      const next = {...base, ...change}
      if (!next.art) delete next.art
      await update(base, next)
      return true
    } catch (cause) {
      report(cause instanceof Error ? cause.message : 'Could not save these changes.')
      return false
    } finally { setSaving(false) }
  }

  function cancel() { setRename(null); report('') }
  return <>
    {update ? <button type="button" className="sheet-portrait" aria-label="Edit Portrait" title="Edit Portrait"
      disabled={busy || saving} onClick={() => { report(''); setPortrait(value) }}>
      {thumbnail}<span className="identity-pencil"><SheetIcon name="Build" /></span>
    </button> : <span className="sheet-portrait">{thumbnail}</span>}
    <div className="sheet-byline">
      <small>{kind}</small>
      {update && rename ?
        <input autoFocus className="identity-name" aria-label={kind + ' Name'} defaultValue={rename.name}
          readOnly={saving} onFocus={event => event.currentTarget.select()}
          onKeyDown={event => {
            if (event.nativeEvent.isComposing) return
            if (event.key === 'Escape') event.currentTarget.value = rename.name
            if (event.key === 'Enter' || event.key === 'Escape') { event.preventDefault(); event.currentTarget.blur() }
          }}
          onBlur={async event => {
            const name = event.currentTarget.value.trim()
            if (!name || name === rename.name) return cancel()
            if (await save(rename, {name})) setRename(null)
          }} /> :
        <h1 ref={titleRef} tabIndex={-1}>{update ? <button type="button" className="identity-rename"
          title={'Rename ' + kind} disabled={busy || saving}
          onClick={() => setRename(value)}><span>{value.name}</span><SheetIcon name="Build" /></button> : value.name}</h1>}
      {error && !portrait && <p role="alert">{error} <button type="button" className="secondary-button"
        onMouseDown={e => e.preventDefault()} onClick={cancel}>Discard Changes</button></p>}
      {children}
    </div>
    {update && portrait && <PortraitDialog kind={kind} value={portrait} saving={saving} error={error}
      save={change => save(portrait, change)} close={() => {setPortrait(null); report('')}} />}
  </>
}

function PortraitDialog({ value, kind, saving, save, error, close }: {
  value: Identity; kind: string; saving: boolean; error: string
  save: (change: Partial<Identity>) => Promise<boolean>; close: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const file = useRef<HTMLInputElement>(null)
  const [art, setArt] = useState(value.art)
  const [message, setMessage] = useState('')
  const [loading, setLoading] = useState(false)
  useEffect(() => { dialog.current?.showModal() }, [])
  return <dialog className="portrait-dialog" aria-labelledby="portrait-dialog-title" ref={dialog} onClose={close}>
    <h2 id="portrait-dialog-title">{kind} Portrait</h2>
    <fieldset disabled={loading || saving}>
      <SheetThumbnail name={value.name} art={art} />
      <input type="file" hidden ref={file} aria-label="Portrait File" accept="image/png,image/jpeg,image/webp,image/gif"
        onChange={async event => {
          const selected = event.target.files?.[0]
          event.target.value = ''
          if (!selected) return
          setLoading(true)
          setMessage('')
          try { setArt(await readPortrait(selected)) }
          catch (cause) { setMessage(cause instanceof Error ? cause.message : 'Could not read this image.') }
          finally { setLoading(false) }
        }} />
      <button className="secondary-button" onClick={() => file.current?.click()}>Choose Image</button>
      <button className="secondary-button" disabled={!art} onClick={() => { setMessage(''); setArt(undefined) }}>Remove Portrait</button>
    </fieldset>
    {(message || error) && <p role="alert">{message || error}</p>}
    <footer>
      <button className="secondary-button" onClick={() => dialog.current?.close()}>Cancel</button>
      <button className="primary-button" disabled={loading || saving || art === value.art} onClick={async () => {
        if (await save({art})) dialog.current?.close()
      }}>Apply Portrait</button>
    </footer>
  </dialog>
}
