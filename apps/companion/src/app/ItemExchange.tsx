import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { Skill } from '@mutts/core/domain/sheet'
import { attachedEntries, copyEntries, isSkillEntry, itemFile, itemFileLimit, itemSummary, itemWarnings, parseItems } from '@mutts/core/library/item-exchange'
import type { BuildEntry, EntryKind } from '@mutts/core/library/item-exchange'
import { ActionButton } from './ActionButton'
import { Check } from './Check'

type Review = { file: string; entries: BuildEntry[] }
interface Props {
  owner: string
  skills: Skill[]
  existing: BuildEntry[]
  subordinate: boolean
  onImport: (copy: ReturnType<typeof copyEntries>) => void
}

function download(entries: BuildEntry[]) {
  const blob = new Blob([JSON.stringify(itemFile(entries))], {type:'application/json'})
  if (blob.size > itemFileLimit) throw new Error('Choose fewer entries. The file exceeds 32 MiB.')
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = entries[0].name.replace(/[^\p{L}\p{N}_-]+/gu, '-') + '.mutts.json'
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 1000)
}

type ReviewProps = ({ entries: BuildEntry[]; close: () => void }) & (
  | (Props & { file: string })
  | { file?: undefined; owner: string }
)

function ItemReview(props: ReviewProps) {
  const { entries, owner, file, close } = props
  const subordinate = !!props.file && props.subordinate
  const ref = useRef<HTMLDialogElement>(null)
  const [error, setError] = useState('')
  const blocked = (e: BuildEntry) => !!file && subordinate && isSkillEntry(e) && e.function === 'Independent'
  const [selected, setSelected] = useState(() => new Set(entries.filter(e => !blocked(e)).map(e => e.id)))
  const chosen = entries.filter(e => selected.has(e.id))
  const available = props.file ? [...props.skills, ...chosen.filter(isSkillEntry)] : []
  const duplicate = props.file && chosen.some(e => props.existing.some(old => old.name === e.name))
  const kind = isSkillEntry(entries[0]) ? 'Skill' : 'Flaw'
  const title = file ? 'Import ' + kind + 's' : 'Export ' + kind
  useEffect(() => { ref.current?.showModal() }, [])
  function confirm() {
    try {
      if (props.file) props.onImport(copyEntries(chosen, () => crypto.randomUUID(), subordinate))
      else download(chosen)
      close()
    } catch (cause) { setError((cause as Error).message) }
  }
  return createPortal(<dialog ref={ref} className="portrait-dialog item-exchange" onClose={close} aria-label={title}>
    <ActionButton icon="Close" label="Close Dialog" onClick={close} />
    <strong>{owner}</strong><h2>{title}</h2>
    {file && <p>{file}</p>}
    {entries.map((entry, i) => {
      const { description, points } = itemSummary(entry)
      const checked = selected.has(entry.id)
      const warnings = file && checked ? itemWarnings(entry, available, subordinate) : []
      return <div key={entry.id}>
        {!file && i === 1 && <b>Include Attached Skills</b>}
        <div className="exchange-row">
        {(file || i > 0) && <Check label={(file ? 'Import ' : 'Include Attached Skill · ') + entry.name} checked={checked}
          disabled={blocked(entry)} onChange={yes => {
            const next = new Set(selected)
            if (yes) next.add(entry.id)
            else next.delete(entry.id)
            setSelected(next)
          }} />}
        <div><b>{entry.name}</b><small>{description}</small>
          {blocked(entry) && <small>Only Characters and Enemies can add an Independent.</small>}
          {warnings.map(w => <small className="exchange-warning" key={w}>{w}</small>)}
        </div><b>{points}</b></div>
      </div>
    })}
    {file && duplicate && <p className="exchange-warning">Matching names will create new copies. Nothing will be replaced.</p>}
    <p>{file ? 'Totals use the current SRD. Review costs that need approval in the editor.' :
      'Only the build and Tag selections are exported. Effects, resources and Improvement marks stay on this sheet.'}</p>
    {error && <p role="alert">{error}</p>}
    <footer><button type="button" className="secondary-button" onClick={close}>Cancel</button>
      <button type="button" className="primary-button" disabled={!chosen.length} onClick={confirm}>
        {file ? 'Import ' + (chosen.length === 1 ? kind : chosen.length + ' ' + kind + 's') : title}</button></footer>
  </dialog>, document.body)
}

export function ExportEntry({ entry, skills = [] }: { entry: BuildEntry; skills?: Skill[] }) {
  const [open, setOpen] = useState(false)
  const kind = isSkillEntry(entry) ? 'Skill' : 'Flaw'
  return <><ActionButton icon="Download" label={'Export ' + kind + ' · ' + entry.name} onClick={() => setOpen(true)} />
    {open && <ItemReview entries={[entry, ...attachedEntries(entry, skills)]} owner="MUTTS Companion" close={() => setOpen(false)} />}</>
}

export function ImportEntries({ kind, ...props }: Props & { kind: EntryKind }) {
  const input = useRef<HTMLInputElement>(null)
  const [review, setReview] = useState<Review>()
  const [error, setError] = useState('')
  async function read(file: File) {
    try {
      setError('')
      if (file.size > itemFileLimit) throw new Error('Choose a file of 32 MiB or less.')
      const text = new TextDecoder('utf-8', { fatal:true }).decode(await file.arrayBuffer())
      setReview({ file:file.name, entries:parseItems(text, kind) })
    } catch (cause) { setError((cause as Error).message) }
  }
  return <>
    <ActionButton icon="Upload" label={kind === 'skills' ? 'Import Skills' : 'Import Flaws'} onClick={() => input.current?.click()} />
    <input type="file" ref={input} hidden accept=".json,application/json" onChange={event => {
      const file = event.target.files?.[0]
      event.target.value = ''
      if (file) void read(file)
    }} />
    {error && <span className="exchange-error" role="alert">{error} <button type="button" className="secondary-button" onClick={() => setError('')}>Dismiss</button></span>}
    {review && <ItemReview {...review} {...props} close={() => setReview(undefined)} />}
  </>
}
