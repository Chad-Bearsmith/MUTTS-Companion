import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { Skill } from '@mutts/core/domain/sheet'
import { attachedEntries, copyEntries, isSkillEntry, itemFile, itemFileLimit, itemSummary, itemWarnings, parseItems } from '@mutts/core/library/item-exchange'
import type { BuildEntry, EntryKind } from '@mutts/core/library/item-exchange'
import { ActionButton } from './ActionButton'
import { itemAccept, parseTextItems, textDetails } from '@mutts/core/library/text-items'
import type { Definitions } from '@mutts/core/library/text-entry'
import { TagChoices } from './TagChoices'
import { Check } from './Check'

type TextReview = { source: string; kind: EntryKind; definitions: Definitions } & ReturnType<typeof parseTextItems>
type Review = { file: string; entries: BuildEntry[]; text?: TextReview }

function readText(source: string, kind: EntryKind, definitions: Definitions = {}): TextReview {
  return { source, kind, definitions, ...parseTextItems(source, () => crypto.randomUUID(), kind, definitions) }
}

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
  | (Props & Review)
  | { file?: undefined; owner: string }
)

function ItemReview(props: ReviewProps) {
  const { owner, file, close } = props
  const [text, setText] = useState(props.file ? props.text : undefined)
  const [draft, setDraft] = useState(text?.source ?? '')
  const entries = text ? text.rows.map(row => row.entry) : props.entries
  const subordinate = !!props.file && props.subordinate
  const ref = useRef<HTMLDialogElement>(null)
  const [error, setError] = useState('')
  const blocked = (e: BuildEntry) => !!file && subordinate && isSkillEntry(e) && e.function === 'Independent'
  const [excluded, setExcluded] = useState(new Set<string>())
  const key = (entry: BuildEntry, i: number) => text ? String(text.rows[i].line) : entry.id
  const checked = (entry: BuildEntry, i: number) => !blocked(entry) && !excluded.has(key(entry, i))
  const chosen = entries.filter(checked)
  const dirty = text && draft !== text.source
  const invalid = !chosen.length || dirty || !!text?.errors.length ||
    text?.rows.some((r, i) => checked(r.entry, i) && r.choices.some(c => !c.selected))
  const available = props.file ? [...props.skills, ...chosen.filter(isSkillEntry)] : []
  const duplicate = props.file && chosen.some(e => props.existing.some(old => old.name === e.name))
  const kind = (text ? text.kind === 'skills' : isSkillEntry(entries[0])) ? 'Skill' : 'Flaw'
  const title = file ? 'Import ' + kind + 's' : 'Export ' + kind
  useEffect(() => { ref.current?.showModal() }, [])
  function confirm() {
    if (invalid) return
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
    {text && <>
      <details className="exchange-source" open={!!text.errors.length || undefined}>
        <summary>Edit Text</summary>
        <div className="sheet-fields"><textarea aria-label="Source Text" rows={5} value={draft} onChange={event => setDraft(event.target.value)} /></div>
        <button className="secondary-button" type="button" disabled={!dirty} onClick={() => {
          setText(readText(draft, text.kind))
          setExcluded(new Set())
          setError('')
        }}>Update Preview</button>
      </details>
      {dirty && <small className="exchange-warning">Update the preview to use your edits.</small>}
      {text.notice && <small>{text.notice}</small>}
      {text.errors.map(message => <small className="exchange-warning" role="alert" key={message}>{message}</small>)}
    </>}
    {entries.map((entry, i) => {
      const { description, points } = itemSummary(entry)
      const included = checked(entry, i)
      const row = text?.rows[i]
      const pending = row?.choices.some(c => !c.selected)
      const warnings = file && included && !pending ? itemWarnings(entry, available, subordinate) : []
      return <div key={key(entry, i)}>
        {!file && i === 1 && <b>Include Attached Skills</b>}
        <div className="exchange-row">
        {(file || i > 0) && <Check label={(file ? 'Import ' : 'Include Attached Skill · ') + entry.name} checked={included}
          disabled={blocked(entry)} onChange={yes => {
            const next = new Set(excluded)
            if (yes) next.delete(key(entry, i))
            else next.add(key(entry, i))
            setExcluded(next)
          }} />}
        <div><b>{entry.name}</b><small>{description}</small>
          {row && textDetails(entry).map((value, j) => <small key={j}>{value}</small>)}
          {row?.notes.map((note, j) => <small className="exchange-warning" key={j}>{note}</small>)}
          {blocked(entry) && <small>Only Characters and Enemies can add an Independent.</small>}
          {warnings.map(w => <small className="exchange-warning" key={w}>{w}</small>)}
        </div><b>{pending ? '—' : points}</b></div>
        {included && text && row && <TagChoices choices={row.choices} onChoose={(id, value) =>
          setText(readText(text.source, text.kind, { ...text.definitions, [id]: value }))} />}
      </div>
    })}
    {file && duplicate && <p className="exchange-warning">Matching names will create new copies. Nothing will be replaced.</p>}
    <p>{file ? 'Totals use the current SRD.' + (kind === 'Skill' ? ' Skill cost approvals start checked.' : '') :
      'Only the build and Tag selections are exported. Effects, resources and Improvement marks stay on this sheet.'}</p>
    {error && <p role="alert">{error}</p>}
    <footer><button type="button" className="secondary-button" onClick={close}>Cancel</button>
      <button type="button" className="primary-button" disabled={invalid} onClick={confirm}>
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
      setReview(/\.txt$/i.test(file.name) ? { file:file.name, entries:[], text:readText(text, kind) } :
        { file:file.name, entries:parseItems(text, kind) })
    } catch (cause) { setError((cause as Error).message) }
  }
  return <>
    <ActionButton icon="Upload" label={kind === 'skills' ? 'Import Skills' : 'Import Flaws'} onClick={() => input.current?.click()} />
    <input type="file" ref={input} hidden accept={itemAccept} onChange={event => {
      const file = event.target.files?.[0]
      event.target.value = ''
      if (file) void read(file)
    }} />
    {error && <span className="exchange-error" role="alert">{error} <button type="button" className="secondary-button" onClick={() => setError('')}>Dismiss</button></span>}
    {review && <ItemReview {...review} {...props} close={() => setReview(undefined)} />}
  </>
}
