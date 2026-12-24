import { EntryContext } from './entry-context'
import { entryKind } from '../domain/saved-entries'
import { useContext, useEffect, useRef, useState } from 'react'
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
type Review = { fromLibrary?: boolean; file: string; entries: BuildEntry[]; text?: TextReview }

function readText(source: string, kind: EntryKind, definitions: Definitions = {}): TextReview {
  return { source, kind, definitions, ...parseTextItems(source, () => crypto.randomUUID(), kind, definitions) }
}

interface Props {
  owner: string
  skills: Skill[]
  existing: BuildEntry[]
  subordinate: boolean
  onImport: (copy: ReturnType<typeof copyEntries>) => void | Promise<void>
}

export function downloadEntries(entries: BuildEntry[], filename?: string) {
  const blob = new Blob([JSON.stringify(itemFile(entries))], {type:'application/json'})
  if (blob.size > itemFileLimit) throw new Error('Choose fewer entries. The file exceeds 32 MiB.')
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = filename ?? entries[0].name.replace(/[^\p{L}\p{N}_-]+/gu, '-') + '.mutts.json'
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 1000)
}

type ReviewProps = ({ entries: BuildEntry[]; close: () => void; saveCopy?: (chosen: BuildEntry[]) => Promise<void> }) & (
  | (Props & Review)
  | { file?: undefined; owner: string }
)

function ItemReview(props: ReviewProps) {
  const { owner, file, close, saveCopy } = props
  const picking = props.file && props.fromLibrary
  const [busy,setBusy] = useState(false)
  const [query,setQuery] = useState('')
  const [text, setText] = useState(props.file ? props.text : undefined)
  const [draft, setDraft] = useState(text?.source ?? '')
  const entries = text ? text.rows.map(row => row.entry) : props.entries
  const subordinate = !!props.file && props.subordinate
  const ref = useRef<HTMLDialogElement>(null)
  const [error, setError] = useState('')
  const blocked = (e: BuildEntry) => !!file && subordinate && isSkillEntry(e) && e.function === 'Independent'
  const [excluded, setExcluded] = useState(() => new Set(picking ? entries.map(e=>e.id) : []))
  const key = (entry: BuildEntry, i: number) => text ? String(text.rows[i].line) : entry.id
  const checked = (entry: BuildEntry, i: number) => !blocked(entry) && !excluded.has(key(entry, i))
  const chosen = entries.filter(checked)
  const dirty = text && draft !== text.source
  const invalid = !chosen.length || dirty || !!text?.errors.length ||
    text?.rows.some((r, i) => checked(r.entry, i) && r.choices.some(c => !c.selected))
  const available = props.file ? [...props.skills, ...chosen.filter(isSkillEntry)] : []
  const duplicate = props.file && chosen.some(e => props.existing.some(old => old.name === e.name))
  const kind = (text ? text.kind === 'skills' : isSkillEntry(entries[0])) ? 'Skill' : 'Flaw'
  const mixed = !!file && !text && entries.some(isSkillEntry) && entries.some(e => !isSkillEntry(e))
  const title = mixed ? 'Import Skills & Flaws' : saveCopy ? 'Save to Library' : picking ? 'Add from Library' : file ? 'Import ' + kind + 's' : 'Export ' + kind
  useEffect(() => { ref.current?.showModal() }, [])
  async function confirm() {
    if (invalid || busy) return
    setBusy(true)
    try {
      if (saveCopy) await saveCopy(chosen)
      else if (props.file) await props.onImport(copyEntries(chosen, () => crypto.randomUUID(), subordinate))
      else downloadEntries(chosen)
      close()
    } catch (cause) { setError((cause as Error).message);setBusy(false) }
  }
  return createPortal(<dialog ref={ref} className="portrait-dialog item-exchange" data-update-pending="true" onCancel={e=>{if(busy)e.preventDefault()}} onClose={close} aria-label={title}>
    <ActionButton icon="Close" label="Close Dialog" disabled={busy} onClick={close} />
    <strong>{owner}</strong><h2>{title}</h2>
    {picking ? <div className="sheet-fields"><input type="search" aria-label={'Find a '+kind} placeholder={'Find a '+kind.toLowerCase()} value={query} onChange={e=>setQuery(e.target.value)} /></div> : file && <p>{file}</p>}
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
      if (picking && !entry.name.toLowerCase().includes(query.trim().toLowerCase())) return null
      const { description, points } = itemSummary(entry)
      const included = checked(entry, i)
      const row = text?.rows[i]
      const pending = row?.choices.some(c => !c.selected)
      const warnings = file && included && !pending ? itemWarnings(entry, available, subordinate) : []
      return <div key={key(entry, i)}>
        {!file && i === 1 && <b>Include Attached Skills</b>}
        <div className="exchange-row">
        {(file || i > 0) && <Check label={(picking ? 'Add ' : file ? 'Import ' : 'Include Attached Skill · ') + entry.name} checked={included}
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
    {picking && !entries.some(e=>e.name.toLowerCase().includes(query.trim().toLowerCase())) && <p>No matching {kind.toLowerCase()}s.</p>}
    <p>{saveCopy ? 'Save a separate copy of the build and Tags. Effects, resources and Improvement marks stay on this sheet.' : file ? 'Totals use the current SRD.' + (kind === 'Skill' ? ' Skill cost approvals start checked.' : '') :
      'Only the build and Tag selections are exported. Effects, resources and Improvement marks stay on this sheet.'}</p>
    {error && <p role="alert">{error}</p>}
    <footer><button type="button" className="secondary-button" disabled={busy} onClick={close}>Cancel</button>
      <button type="button" className="primary-button" disabled={invalid || busy} onClick={confirm}>
        {picking ? 'Add Selected (' + chosen.length + ')' : mixed ? 'Import Selected (' + chosen.length + ')' : file ? 'Import ' + (chosen.length === 1 ? kind : chosen.length + ' ' + kind + 's') : title}</button></footer>
  </dialog>, document.body)
}

export function SaveEntry({entry,skills=[]}: {entry: BuildEntry;skills?: Skill[]}) {
  const library = useContext(EntryContext)
  const [open,setOpen] = useState(false)
  const [saved,setSaved] = useState<BuildEntry>()
  if (!library) return null
  return <div className="inline-actions">
    <ActionButton icon="Library" showLabel label="Save to Library" onClick={()=>setOpen(true)} />
    {saved===entry && <small role="status">Copy Saved</small>}
    {open && <ItemReview entries={[entry,...attachedEntries(entry,skills)]} owner={entry.name} close={()=>setOpen(false)}
      saveCopy={async chosen=>{
        const copies=copyEntries(chosen,()=>crypto.randomUUID())
        await library.add([...copies.skills,...copies.flaws])
        setSaved(entry)
      }} />}
  </div>
}

export function ExportEntry({ entry, skills = [], button }: { entry: BuildEntry; skills?: Skill[]; button?: (open:()=>void)=>React.ReactNode }) {
  const [open, setOpen] = useState(false)
  const kind = isSkillEntry(entry) ? 'Skill' : 'Flaw'
  return <>{button ? button(()=>setOpen(true)) : <ActionButton icon="Download" label={'Export ' + kind + ' · ' + entry.name} onClick={() => setOpen(true)} />}
    {open && <ItemReview entries={[entry, ...attachedEntries(entry, skills)]} owner="MUTTS Companion" close={() => setOpen(false)} />}</>
}

export function LibraryEntryReview({ entries, file, close, imported }: {
  entries: BuildEntry[]; file: string; close: () => void; imported: (message: string) => void
}) {
  const library = useContext(EntryContext)!
  const existing = library.saved.map(row => row.entry)
  return <ItemReview owner="Sheet Library" entries={entries} file={file} close={close} existing={existing}
    skills={existing.filter(isSkillEntry)} subordinate={false}
    onImport={async ({skills,flaws}) => {
      await library.add([...skills, ...flaws])
      const counts = [skills.length && (skills.length === 1 ? '1 Skill' : skills.length + ' Skills'),
        flaws.length && (flaws.length === 1 ? '1 Flaw' : flaws.length + ' Flaws')]
      imported('Imported ' + counts.filter(Boolean).join(' and ') + '.')
    }} />
}

export function ImportEntries({ kind, ...props }: Props & { kind: EntryKind }) {
  const library = useContext(EntryContext)
  const saved = library?.saved.filter(row=>entryKind(row.entry)===kind).map(row=>row.entry) ?? []
  const label = kind === 'skills' ? 'Skills' : 'Flaws'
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
    {saved.length>0 && <ActionButton icon="Library" label="Add from Library" onClick={()=>setReview({fromLibrary:true,file:label,entries:saved.sort((a,b)=>a.name.localeCompare(b.name))})} />}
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
