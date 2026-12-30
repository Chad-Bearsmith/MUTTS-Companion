import { displayEntries, exportFilename, buildChoices, looseChoices, savedChoices } from '@mutts/core/library/library-selection'
import { ChoiceDialog } from './LibraryChoice'
import { EntryContext } from './entry-context'
import { useContext, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { attachedEntries, copyEntries, isSkillEntry, itemFile, itemFileLimit, itemSummary } from '@mutts/core/library/item-exchange'
import type { Skill } from '@mutts/core/domain/sheet'
import type { BuildEntry } from '@mutts/core/library/item-exchange'
import { ActionButton } from './ActionButton'
import { itemAccept } from '@mutts/core/library/text-items'
import { Check } from './Check'

interface Props {
  owner: string
  existing: BuildEntry[]
  subordinate: boolean
  onImport: (copy: ReturnType<typeof copyEntries>) => void | Promise<void>
}

export function downloadEntries(entries: BuildEntry[]) {
  const blob = new Blob([JSON.stringify(itemFile(entries))], {type:'application/json'})
  if (blob.size > itemFileLimit) throw new Error('Choose fewer entries. The file exceeds 32 MiB.')
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = exportFilename(entries[0].name)
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 1000)
}

function ItemReview({entries,owner,close,saveCopy}: {
  entries:BuildEntry[];owner:string;close:()=>void;saveCopy?:(chosen:BuildEntry[])=>Promise<void>
}) {
  const [busy,setBusy] = useState(false)
  const [error,setError] = useState('')
  const [excluded,setExcluded] = useState(new Set<string>())
  const title = saveCopy ? 'Save to Library' : isSkillEntry(entries[0]) ? 'Export Skill' : 'Export Flaw'
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(()=>{ref.current?.showModal()},[])
  async function confirm() {
    setBusy(true)
    try {
      const chosen = entries.filter(entry=>!excluded.has(entry.id))
      if (saveCopy) await saveCopy(chosen)
      else downloadEntries(chosen)
      close()
    } catch (cause) { setError((cause as Error).message);setBusy(false) }
  }
  return createPortal(<dialog ref={ref} className="portrait-dialog item-exchange" data-update-pending="true" onCancel={e=>{if(busy)e.preventDefault()}} onClose={close} aria-label={title}>
    <ActionButton icon="Close" label="Close Dialog" disabled={busy} onClick={close} />
    <strong>{owner}</strong><h2>{title}</h2>
    {[entries[0],...displayEntries(entries.slice(1))].map((entry,i)=>{
      const {description,points}=itemSummary(entry)
      return <div key={entry.id}>
        {i===1 && <b>Include Attached Skills</b>}
        <div className="exchange-row">
          {i>0 && <Check label={'Include Attached Skill · '+entry.name} checked={!excluded.has(entry.id)}
            onChange={yes=>{
              const next=new Set(excluded)
              if (yes) next.delete(entry.id)
              else next.add(entry.id)
              setExcluded(next)
            }} />}
          <div><b>{entry.name}</b><small>{description}</small></div><b>{points}</b>
        </div>
      </div>
    })}
    <p>{saveCopy ? 'Save a separate copy of the build and Tags. Effects, resources and Improvement marks stay on this sheet.' :
      'Only the build and Tag selections are exported. Effects, resources and Improvement marks stay on this sheet.'}</p>
    {error && <p role="alert">{error}</p>}
    <footer><button type="button" className="secondary-button" disabled={busy} onClick={close}>Cancel</button>
      <button type="button" className="primary-button" disabled={busy} onClick={confirm}>{title}</button></footer>
  </dialog>, document.body)
}

export function SaveEntry({entry,skills=[]}: {entry: BuildEntry;skills?: Skill[]}) {
  const library = useContext(EntryContext)
  const [open,setOpen] = useState(false)
  const [saved,setSaved] = useState<BuildEntry>()
  if (!library) return null
  return <div className="inline-actions">
    <ActionButton icon="Library" label="Save to Library" onClick={()=>setOpen(true)} />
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
  return <ChoiceDialog owner="Sheet Library" nodes={looseChoices(entries)} filename={file} close={close} existing={existing}
    commit={async (_ids,selected) => {
      const {skills,flaws} = copyEntries(selected,()=>crypto.randomUUID())
      await library.add([...skills, ...flaws])
      const counts = [skills.length && (skills.length === 1 ? '1 Skill' : skills.length + ' Skills'),
        flaws.length && (flaws.length === 1 ? '1 Flaw' : flaws.length + ' Flaws')]
      imported('Imported ' + counts.filter(Boolean).join(' and ') + '.')
    }} />
}

export function ImportEntries(props: Props) {
  const library = useContext(EntryContext)
  const saved = library?.saved ?? []
  const input = useRef<HTMLInputElement>(null)
  const [choices,setChoices] = useState<ReturnType<typeof buildChoices> & {filename:string;source?:string;fromLibrary?:boolean}>()
  const [error, setError] = useState('')
  async function read(file: File) {
    try {
      setError('')
      if (file.size > itemFileLimit) throw new Error('Choose a file of 32 MiB or less.')
      const text = new TextDecoder('utf-8', { fatal:true }).decode(await file.arrayBuffer())
      if (/\.txt$/i.test(file.name)) setChoices({filename:file.name,nodes:[],source:text,preselect:true})
      else setChoices({...buildChoices(text,props.subordinate,()=>crypto.randomUUID()),filename:file.name})
    } catch (cause) { setError((cause as Error).message) }
  }
  return <>
    {saved.length>0 && <ActionButton icon="Library" label="Add from Library" onClick={()=>{
      try {
        setError('')
        setChoices({nodes:savedChoices(saved,library?.folders ?? [],props.subordinate),fromLibrary:true,filename:'Sheet Library',preselect:false})
      } catch (cause) { setError((cause as Error).message) }
    }} />}
    <ActionButton icon="Upload" label="Import Skills & Flaws" onClick={() => input.current?.click()} />
    <input type="file" ref={input} hidden accept={itemAccept} onChange={event => {
      const file = event.target.files?.[0]
      event.target.value = ''
      if (file) void read(file)
    }} />
    {error && <span className="exchange-error" role="alert">{error} <button type="button" className="secondary-button" onClick={() => setError('')}>Dismiss</button></span>}
    {choices && <ChoiceDialog {...choices} owner={props.owner+' · Build'} build existing={props.existing}
      subordinate={props.subordinate} close={()=>setChoices(undefined)}
      commit={(_ids,entries)=>props.onImport(copyEntries(entries,()=>crypto.randomUUID(),props.subordinate))} />}
  </>
}
