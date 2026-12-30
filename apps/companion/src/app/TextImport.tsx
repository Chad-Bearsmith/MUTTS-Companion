import { displayBuild } from '@mutts/core/library/library-selection'
import { categories, type Choice } from '@mutts/core/library/library-selection'
import { ChoiceBody, ChoiceFrame } from './LibraryChoice'
import { ActionButton } from './ActionButton'
import { useContext, useRef, useState } from 'react'
import { categoryOrder } from '@mutts/core/domain/sheet'
import { orderedTags, tagLabel } from './sheet-display'
import { EntryContext } from './entry-context'
import { entryRecord, type SavedEntry } from '../domain/saved-entries'
import { isSkillEntry, itemSummary, itemWarnings } from '@mutts/core/library/item-exchange'
import { detectTextType, entryRows, entryType, isEntryList, readEntries, readTextSource, remainingSource,
  type EntryList, type EntryRow, type FileType } from '../library/text-library'
import { parseTextZones } from '../library/text-zones'
import { effectDisplayName } from '@mutts/core/domain/bound-name'
import type { BackupZone, BackupCharacter } from '@mutts/core/domain/backup'
import { skillCost, flawCost } from '@mutts/core/library/build-cost'
import { skillBase, sheetFlawMagnitude, sheetUniversalTotal } from '@mutts/core/library/skill-totals'
import { coreReference } from '../library/core'
import { parseTextSheets, textSheetRecord } from '../library/text-sheets'
import type { TextSheet } from '../library/text-sheets'

import { TransferFilePicker } from './TransferFilePicker'
import { textDetails } from '@mutts/core/library/text-items'
import { TagChoices } from './TagChoices'
import type { Definitions } from '@mutts/core/library/text-entry'
import { TextLineReview } from './TextLineReview'
import type { LineChoices } from '@mutts/core/library/text-layout'

interface TextImportProps {
  embedded?: boolean
  close?: ()=>void
  onImport: (records: (BackupCharacter | BackupZone | SavedEntry)[]) => Promise<void>
}

interface ImportFile {
  id: string
  name: string
  type: FileType
  source: string[]
  choices: LineChoices
  definitions: Definitions
  readings: Record<number, string>
  firstReview: number
  list?: EntryList
  zonePreview: ReturnType<typeof parseTextZones>
  sheets: TextSheet[]
  messages: string[]
}

function preview(source: string[], choices: LineChoices, definitions: Definitions = {}) {
  const { sheets, preamble } = parseTextSheets(source.join('\n'), choices, definitions)
  const messages = preamble.length ? ['Outside a sheet: ' + preamble.join('\n')] : []
  const usable = sheets.filter(({ sheet }) => sheetUniversalTotal(sheet, 'health') !== null || sheetUniversalTotal(sheet, 'stamina') !== null || sheet.skills.length || sheet.flaws.length)
  for (const draft of sheets) {
    if (!usable.includes(draft)) messages.push(draft.name + ' has no recognized stats or entries. ' + draft.notes.join(' '))
  }
  if (!sheets.length) messages.unshift('No sheet heading recognized. Choose Review Lines and mark the name as Sheet Name.')
  const readings = Object.fromEntries(sheets.flatMap(draft => Object.entries(draft.readings)))
  const warning = sheets.flatMap(draft => draft.notes).find(note => /^Line \d+/.test(note))
  const firstReview = warning ? Number(warning.match(/^Line (\d+)/)![1]) - 1 : source.findIndex(line => line.trim())
  return { source, choices, definitions, readings, firstReview, sheets: usable, messages }
}

function SheetPreview({ draft }: { draft: TextSheet }) {
  const { sheet } = draft
  return <details className="sheet-item import-preview">
    <summary><strong>{draft.name}</strong><small>{sheet.skills.length} {sheet.skills.length === 1 ? 'Skill' : 'Skills'} · {sheet.flaws.length} {sheet.flaws.length === 1 ? 'Flaw' : 'Flaws'}{draft.notes.length > 0 && ' · Review'}</small></summary>
    <div className="sheet-fields">
      {draft.notes.length > 0 && <ul className="notice">{draft.notes.map((note, i) => <li key={i}>{note}</li>)}</ul>}
      <p>Health {sheetUniversalTotal(sheet, 'health') ?? '—'} · Stamina {sheetUniversalTotal(sheet, 'stamina') ?? '—'}</p>
      {displayBuild(sheet).map(entry => {
        const category = 'function' in entry ? entry.function : 'Flaw'
        const tags = 'function' in entry ? orderedTags(entry.tags, categoryOrder[entry.function]) :
          [...orderedTags(entry.tags, ['Flaw']), ...(entry.bane ? [entry.bane] : [])]
        const points = 'function' in entry ? entry.buildPoints : entry.flawPoints
        const base = 'function' in entry ? skillBase(entry, skillCost(coreReference, entry), sheet) : undefined
        const value = 'function' in entry ? entry.function === 'Passive' ? 'Magnitude ' + (base?.magnitude ?? '—') : 'Skill Total ' + (base?.total ?? '—') :
          'Magnitude ' + (sheetFlawMagnitude(entry, flawCost(coreReference, entry), sheet) ?? '—')
        return <div key={entry.id}><strong>{entry.name}</strong> · {category} · {value}{points !== null && ' · ' + points + ('function' in entry ? ' BP' : ' FP')}
          <small>{tags.map(tagLabel).join(' ')}</small>
          {textDetails(entry).map((line, index) => <small key={index}>{line}</small>)}</div>
      })}
      {sheet.description && <p className="sheet-description">{sheet.description}</p>}
    </div>
  </details>
}

function entryKey(file: ImportFile, row: EntryRow) {
  return file.id + '/' + row.line
}

function changeType(file: ImportFile, type: FileType): ImportFile {
  if (isEntryList(type)) return { ...file, type, list: file.list ?? readEntries(file.source,file.definitions) }
  if (type === 'environment') return { ...file, type, zonePreview:parseTextZones(file.source,file.zonePreview.zones) }
  return { ...file, type }
}

export function TextImport({ onImport, embedded, close }: TextImportProps) {
  const savedEntries = useContext(EntryContext)?.saved ?? []
  const [files, setFiles] = useState<ImportFile[]>([])
  const [excluded, setExcluded] = useState<Set<string>>(new Set())
  const [reviewing, setReviewing] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const lock = useRef(false)
  const [open,setOpen] = useState(false)
  const [status, setStatus] = useState('')
  const [error, setError] = useState('')
  const selected = (file: ImportFile) => file.sheets.filter(s => !excluded.has(s.id))
  const selectedZones = (file: ImportFile) => file.zonePreview.zones.filter(z => !excluded.has(z.id))
  const entries = (file: ImportFile) => file.list ? entryRows(file.list,file.type) : []
  const selectedEntries = (file: ImportFile) => entries(file).filter(row => !excluded.has(entryKey(file,row)))
  const standalone = files.flatMap(selectedEntries)
  const sheets = files.filter(f => !isEntryList(f.type) && f.type !== 'environment').flatMap(selected)
  const zones = files.filter(f => f.type === 'environment').flatMap(selectedZones)
  const errors = files.some(f => f.type === 'environment' ? f.zonePreview.messages.length :
    isEntryList(f.type) && (f.list?.errors.length || !entries(f).length))
  const missingDefinition = [...sheets,...standalone].some(d => d.choices.some(c => !c.selected))
  const count = sheets.length + zones.length + standalone.length
  const missingType = files.some(file => !file.type && selected(file).length > 0)
  const builds = standalone.map(r => r.entry)
  const skills = builds.filter(isSkillEntry)
  const available = [...savedEntries.map(r => r.entry).filter(isSkillEntry), ...skills]
  const selectedSkills = [...skills, ...sheets.flatMap(({sheet}) => sheet.skills)]
    .flatMap(skill => skill.function === 'Independent' && skill.entity ? [skill, ...skill.entity.skills] : [skill])
  const noun = !count || standalone.length !== count ? 'Sheet' : !skills.length ? 'Flaw' : skills.length === count ? 'Skill' : 'Entry'
  const label = count === 1 ? noun : noun === 'Entry' ? 'Entries' : noun + 's'
  function update(file: ImportFile) {
    setFiles(current => current.map(f => f.id === file.id ? file : f))
  }
  const usesCredits = selectedSkills.some(skill => skill.gmApprovedNegativeCost || skill.tags.some(tag => tag.creditConfirmed))
  const hasPassives = selectedSkills.some(skill => skill.function === 'Passive' && skill.buildPoints !== null)

  async function read(filesToRead: File[]) {
    if (!filesToRead.length || lock.current) return
    lock.current = true
    setBusy(true)
    setStatus('')
    setError('')
    try {
      const next = await Promise.all(filesToRead.map(async (file): Promise<ImportFile> => {
        const base = { id: crypto.randomUUID(), name: file.name, type: '' as const }
        try {
          const source = await readTextSource(file)
          const detected = detectTextType(source)
          return { ...base, ...preview(source, {}), ...detected,
            zonePreview:detected.type === 'environment' ? parseTextZones(source) : {zones:[],messages:[],starts:{}} }
        } catch (error) {
          return { ...base, zonePreview:{zones:[],messages:[],starts:{}}, source: [], choices: {}, definitions: {}, readings: {}, firstReview: 0, sheets: [], messages: [error instanceof Error && !(error instanceof TypeError) ? error.message : 'Choose a UTF-8 TXT file.'] }
        }
      }))
      setOpen(true)
      setFiles(current => [...current, ...next])
    } finally { lock.current = false; setBusy(false) }
  }

  async function save() {
    if (!count || missingType || missingDefinition || errors || reviewing || lock.current) return
    lock.current = true
    setBusy(true)
    setError('')
    try {
      const records = files.flatMap<BackupCharacter | BackupZone | SavedEntry>(file => {
        const type = file.type
        if (type === 'environment') return selectedZones(file)
        if (type === 'skill' || type === 'flaw' || type === 'mixed')
          return selectedEntries(file).map(({entry}) => entryRecord({entry}))
        return type ? selected(file).map(draft => textSheetRecord(draft, type)) : []
      })
      await onImport(records)
      const saved = new Set(records.map(r => r.id))
      setFiles(current => current.map(f => {
        if (isEntryList(f.type) && f.list) {
          const source = remainingSource(f.source, f.list, saved)
          const remaining = readEntries(source,f.definitions)
          const type = entryType(remaining)
          return { ...f, ...preview(source,{},f.definitions), type, list: remaining }
        }
        if (f.type === 'environment') {
          const source = [...f.source]
          const { zones, starts } = f.zonePreview
          for (const [index,zone] of zones.entries()) {
            if (saved.has(zone.id)) source.fill('',starts[zone.id],starts[zones[index+1]?.id] ?? source.length)
          }
          return {...f, ...preview(source,{}), list:undefined, zonePreview:{...f.zonePreview,zones:zones.filter(z=>!saved.has(z.id))}}
        }
        const source = [...f.source]
        const choices = { ...f.choices }
        for (const draft of f.sheets.filter(s => saved.has(s.id))) {
          for (let i = draft.startLine; i < draft.endLine; i++) { source[i] = ''; delete choices[i] }
        }
        const next = preview(source, choices, f.definitions)
        const remaining = f.sheets.filter(s => !saved.has(s.id))
        return { ...f, ...next, list:undefined, sheets: remaining, messages: source.some(line => line.trim()) ? next.messages : [] }
      })
        .filter(f => f.source.some(line => line.trim() && !/^[-–—=\s]+$/.test(line))))
      setStatus('Imported ' + records.length + ' ' + label.toLowerCase() + ' into the Sheet Library.')
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save the sheets. Try again.')
    } finally { lock.current = false; setBusy(false) }
  }

  function fileTools(file:ImportFile) {
    return <div className="choice-file sheet-fields">
        <div className="import-file-actions">
          {file.type !== 'environment' && !isEntryList(file.type) && reviewing !== file.id && file.source.some(line => line.trim()) && <button type="button" className="secondary-button"
            disabled={busy || !!reviewing} onClick={() => setReviewing(file.id)}>Review Lines</button>}
          <ActionButton icon="Close" disabled={busy} label={'Remove ' + file.name} onClick={() => {
            if (reviewing === file.id) setReviewing(null)

            setFiles(current => current.filter(f => f.id !== file.id))
          }} />
        </div>

      {(file.type === 'environment' ? file.zonePreview.messages : isEntryList(file.type) ? [] : file.messages).map((message, i) => <p className="notice" key={i}>{message}</p>)}
      {reviewing === file.id && <TextLineReview source={file.source} choices={file.choices}
        first={file.firstReview} readings={file.readings}
        onClose={() => setReviewing(null)} onApply={(line, choice) => {
          const choices = { ...file.choices }
          if (choice) choices[line] = choice
          else delete choices[line]
          const next = preview(file.source, choices, file.definitions)
          for (const draft of next.sheets) draft.id = file.sheets.find(s => s.startLine === draft.startLine)?.id ?? draft.id
          setFiles(current => current.map(f => f.id === file.id ? { ...f, ...next } : f))
          setReviewing(null)
        }} />}
      {file.source.length > 0 && <><label>Sheet Type<select value={file.type} disabled={busy || !!reviewing}
        onChange={e => update(changeType(file,e.currentTarget.value as FileType))}>
        <option value="">Choose for this file</option>
        <option value="character">Character</option><option value="enemy">Enemy</option>
        <option value="skill">Skill</option><option value="flaw">Flaw</option>
        <option value="environment">Environmental Zone</option>
        {(file.type === 'mixed' || (file.list && entryType(file.list) === 'mixed')) &&
          <option value="mixed">Skills &amp; Flaws</option>}
      </select></label>
        {file.type === 'environment' ? <>
          <details><summary>Edit Zone Text</summary><label>Zone Text<textarea value={file.source.join('\n')} disabled={busy} onChange={e=>{
            const source=e.currentTarget.value.split('\n')
            setFiles(current=>current.map(f=>f.id===file.id ? {...f,...preview(source,{}),list:undefined,zonePreview:parseTextZones(source, f.zonePreview.zones)} : f))
          }}/></label></details>
        </> : isEntryList(file.type) && file.list ? <>
          <details className="exchange-source">
            <summary>Edit Text</summary>
            <label>Source Text<textarea rows={5} value={file.source.join('\n')} disabled={busy} onChange={e => {
              const source = e.currentTarget.value.split('\n')
              const list = readEntries(source)
              update({...file,...preview(source,{}),list})
            }} /></label>
          </details>
          {file.list.errors.map(message => <small className="notice" role="alert" key={message}>{message}</small>)}
          {!entries(file).length && !file.list.errors.length && <p className="notice">No matching entries. Check the Sheet Type.</p>}
          {entries(file).length > 0 && entries(file).length < file.list.rows.length &&
            <small>Showing {entries(file).length} of {file.list.rows.length} entries. Choose Skills &amp; Flaws to see all.</small>}
        </> : null}</>}
    </div>
  }

  const content = new Map<string,React.ReactNode>()
  const tabs = new Map<string,Choice[]>()
  for (const file of files) {
    const children = file.type==='environment' ? file.zonePreview.zones.map(z=>{
      content.set(z.id,<div><strong>{z.name}</strong><small>Combat Zones {z.coverage.join(', ') || '—'} · {z.interactible ? <span className="choice-tag">Interactable</span> : 'Not Interactable'}</small>
        {z.effects.map(effect=><div key={effect.id}>{effect.kind} · {effectDisplayName(effect)} · Magnitude {effect.current}</div>)}</div>)
      return {id:z.id,name:z.name,description:z.effects.map(effectDisplayName).join(' ')}
    }) : isEntryList(file.type) ? entries(file).map(row=>{
            const {entry,choices,notes} = row
            const {description,points} = itemSummary(entry)
            const key = entryKey(file,row)
            const pending = choices.some(c => !c.selected)
            const warnings = pending || excluded.has(key) ? [] : itemWarnings(entry, available)
            content.set(key,<div className="sheet-fields"><div><strong>{entry.name}</strong> · {pending ? '—' : points}</div>
                <small>{description}</small>
                {textDetails(entry).map((line,i) => <small key={i}>{line}</small>)}
                {[...notes,...warnings].map((line,i) => <small className="notice" key={i}>{line}</small>)}
                {!excluded.has(key) && <TagChoices choices={choices} onChoose={(id,value) => {
                  const definitions = {...file.definitions,[id]:value}
                  update({...file,definitions,list:readEntries(file.source, definitions)})
                }} />}
              </div>)
      return {id:key,name:entry.name,description,needsReview:pending,tab:isSkillEntry(entry)?'skills':'flaws'}
    }) : file.sheets.map(draft=>{
      content.set(draft.id,
          <div><SheetPreview draft={draft} />
            {!excluded.has(draft.id) && <TagChoices choices={draft.choices} onChoose={(key, value) => {
              const next = preview(file.source, file.choices, { ...file.definitions, [key]: value })
              for (const sheet of next.sheets) sheet.id = file.sheets.find(s => s.startLine === sheet.startLine)?.id ?? sheet.id
              setFiles(current => current.map(f => f.id === file.id ? { ...f, ...next } : f))
            }} />}
          </div>)
      return {id:draft.id,name:draft.name,needsReview:!file.type || draft.choices.some(c=>!c.selected),description:displayBuild(draft.sheet).map(e=>e.name).join(' ')}
    })
    const needsReview = !children.length || reviewing===file.id || (file.type==='environment' ? !!file.zonePreview.messages.length :
      isEntryList(file.type) ? !!file.list?.errors.length : !!file.messages.length)
    // The same file can supply both Skills and Flaws. Its editor and line IDs
    // stay shared, while each tab selects just the lines of that type.
    const types = file.type==='mixed' ? ['skills','flaws'] : [file.type==='skill' || file.type==='flaw' ? file.type+'s' : file.type || 'review']
    for (const type of types) {
      const rows = children.filter(n=>!('tab' in n) || n.tab===type)
      if (!rows.length && types.length>1 && (children.length || type==='flaws')) continue
      const group = tabs.get(type) ?? []
      group.push({id:file.id,name:file.name,children:rows,needsReview})
      tabs.set(type,group)
    }
  }
  const nodes = Object.entries({review:'Review',...categories}).flatMap(([id,name])=>
    tabs.has(id) ? [{id,name,children:tabs.get(id)}] : [])

  const dismiss = ()=>{ setOpen(false); close?.() }
  const picker = <TransferFilePicker id="txt-files" label="Import TXT Sheets" accept=".txt,text/plain" multiple disabled={busy}
    selection={files.length > 1 ? files.length + ' Files Chosen' : files[0]?.name} onChoose={read} />
  const body = <ChoiceBody nodes={nodes} close={dismiss} commit={save} text={{
    excluded, exclude:setExcluded, busy, disabled:busy || !!reviewing || missingType || missingDefinition || errors,
    button:'Import '+count+' '+label,
    header:id=>fileTools(files.find(file=>file.id===id)!),
    content:id=>content.get(id),
    notice:<div className="choice-notes">
      {hasPassives && <small>Passive BP uses the minimum investment for the printed Magnitude, with zero unprinted remainder.</small>}
      {builds.some(entry => savedEntries.some(r => r.name === entry.name)) && <small>Matching names will create new copies. Nothing will be replaced.</small>}
      {usesCredits && <small>Skill cost approvals start checked. You can change them in the Skill Editor.</small>}
      {missingType && <small>Choose a Sheet Type for each selected file.</small>}
      {missingDefinition && <small>Choose a definition for each selected Tag.</small>}
      {status && <small role="status">{status}</small>}{error && <small role="alert">{error}</small>}
    </div>,
  }} />
  if (embedded) return <>{picker}{files.length ? body : status && <p role="status">{status}</p>}</>
  return <div data-update-pending={busy || files.length > 0 || undefined} className="sheet-fields text-import">
    {picker}
    {!!files.length && (open ? <ChoiceFrame title="Import TXT Sheets" owner="Sheet Library" close={dismiss}>{body}</ChoiceFrame> :
      <button type="button" className="secondary-button" onClick={()=>setOpen(true)}>Review TXT Files</button>)}
    {(!files.length || !open) && status && <p role="status">{status}</p>}
  </div>
}
