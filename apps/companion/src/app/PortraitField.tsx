import { ActionButton } from './ActionButton'
import { SheetIcon } from './SheetIcon'
import { useState } from 'react'
import { isCharacterArt } from '@mutts/core/domain/sheet-validation'

export async function readPortrait(file: File) {
  if (file.size > 1024 * 1024 || !['image/jpeg', 'image/png', 'image/webp', 'image/gif'].includes(file.type))
    throw new Error('Choose a PNG, JPEG, WebP, or GIF file of 1 MiB or less.')
  const reader = new FileReader()
  const result = await new Promise<unknown>((resolve, reject) => {
    reader.onload = () => resolve(reader.result)
    reader.onerror = reject
    reader.readAsDataURL(file)
  })
  if (!isCharacterArt(result)) throw new Error('Invalid image')
  const image = new Image()
  image.src = result
  await image.decode()
  return result
}

export function PortraitField({ art, alt, label, onChange, onLoading }: {
  art?: string
  alt: string
  label: string
  onChange: (art?: string) => void
  onLoading: (loading: boolean) => void
}) {
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)

  async function select(input: HTMLInputElement) {
    const file = input.files?.[0]
    input.value = ''
    if (!file) return
    setError('')
    setLoading(true)
    onLoading(true)
    try {
      onChange(await readPortrait(file))
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not read the character art.')
    } finally {
      setLoading(false)
      onLoading(false)
    }
  }

  return <div className="portrait-field">
    <label className="portrait-picker">
      {art ? <img className="character-art" src={art} alt={alt} /> : <span className="portrait-placeholder"><SheetIcon name="Portrait" /></span>}
      <span>{label}</span>
      <input type="file" aria-label={label} accept="image/png,image/jpeg,image/webp,image/gif" disabled={loading}
        onChange={event => void select(event.currentTarget)} />
    </label>
    {art && <ActionButton icon="Trash" label={'Remove ' + alt} disabled={loading} onClick={() => onChange()} />}
    {error && <p className="notice" role="alert">{error}</p>}
  </div>
}
