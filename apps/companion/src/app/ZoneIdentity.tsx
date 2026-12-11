import { useEffect, useRef, useState } from 'react'
import type { EnvironmentalZone } from '../library/environment'
import { readPortrait } from './PortraitField'
import { SheetIcon } from './SheetIcon'
import { SheetThumbnail } from './SheetThumbnail'

type Props = {
  zone: EnvironmentalZone
  editable: boolean
  saving: boolean
  error: string
  update: (next: EnvironmentalZone) => Promise<boolean>
}

export function ZoneIdentity({ zone, editable, saving, error, update }: Props) {
  const [rename, setRename] = useState<EnvironmentalZone | null>(null)
  const [portrait, setPortrait] = useState<EnvironmentalZone | null>(null)
  const thumbnail = <SheetThumbnail name={zone.name} art={zone.art} />
  return <header className="sheet-identity zone-identity">
    {editable ? <button className="zone-portrait" aria-label="Edit Portrait" title="Edit Portrait"
      disabled={saving} onClick={() => setPortrait(zone)}>
      {thumbnail}<span className="zone-pencil"><SheetIcon name="Build" /></span>
    </button> : <span className="zone-portrait">{thumbnail}</span>}
    <div>
      <small>Environmental Zone</small>
      {editable && rename ?
        <input autoFocus className="zone-name" aria-label="Environmental Zone Name" defaultValue={rename.name}
          onFocus={event => event.currentTarget.select()}
          onKeyDown={event => {
            if (event.nativeEvent.isComposing) return
            if (event.key === 'Escape') event.currentTarget.value = rename.name
            if (event.key === 'Enter' || event.key === 'Escape') event.currentTarget.blur()
          }}
          onBlur={event => {
            const name = event.currentTarget.value.trim()
            setRename(null)
            if (name && name !== rename.name) void update({ ...rename, name })
          }} /> :
        <h1>{editable ? <button className="zone-rename" title="Rename Environmental Zone" disabled={saving}
          onClick={() => setRename(zone)}><span>{zone.name}</span><SheetIcon name="Build" /></button> : zone.name}</h1>}
    </div>
    {editable && portrait && <ZonePortrait zone={portrait} saving={saving} error={error} update={update}
      close={() => setPortrait(null)} />}
  </header>
}

function ZonePortrait({ zone, saving, update, error, close }: Omit<Props, 'editable'> & { close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const file = useRef<HTMLInputElement>(null)
  const [art, setArt] = useState(zone.art)
  const [message, setMessage] = useState('')
  const [loading, setLoading] = useState(false)
  useEffect(() => { dialog.current?.showModal() }, [])
  return <dialog className="zone-dialog" aria-labelledby="zone-dialog-title" ref={dialog} onClose={close}>
    <h2 id="zone-dialog-title">Environmental Zone Portrait</h2>
    <fieldset disabled={loading || saving}>
      <SheetThumbnail name={zone.name} art={art} />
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
      <button className="primary-button" disabled={loading || saving || art === zone.art} onClick={async () => {
        const next = { ...zone, art }
        if (!art) delete next.art
        if (await update(next)) dialog.current?.close()
      }}>Apply Portrait</button>
    </footer>
  </dialog>
}
