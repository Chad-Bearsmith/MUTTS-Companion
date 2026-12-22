import { ActionButton } from './ActionButton'
import { useRef, useState } from 'react'
import { categoryOrder } from '@mutts/core/domain/sheet'
import { orderedTags, tagLabel } from './sheet-display'
import { looksLikeZone, parseTextZones } from '../library/text-zones'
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
  zoneTab: boolean
  onImport: (records: (BackupCharacter | BackupZone)[]) => Promise<void>
}

type FileType = '' | 'character' | 'enemy' | 'environment'
interface ImportFile {
  id: string
  name: string
  type: FileType
  source: string[]
  choices: LineChoices
  definitions: Definitions
  readings: Record<number, string>
  firstReview: number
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
      {[...sheet.skills, ...sheet.flaws].map(entry => {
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

export function TextImport({ onImport, zoneTab }: TextImportProps) {
  const [files, setFiles] = useState<ImportFile[]>([])
  const [excluded, setExcluded] = useState<Set<string>>(new Set())
  const [reviewing, setReviewing] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const lock = useRef(false)
  const focusFile = useRef<string | null>(null)
  const [status, setStatus] = useState('')
  const [error, setError] = useState('')
  const selected = (file: ImportFile) => file.sheets.filter(s => !excluded.has(s.id))
  const selectedZones = (file: ImportFile) => file.zonePreview.zones.filter(z => !excluded.has(z.id))
  const zoneErrors = files.some(f => f.type === 'environment' && f.zonePreview.messages.length > 0)
  const missingDefinition = files.some(f => f.type !== 'environment' && selected(f).some(d => d.choices.some(c => !c.selected)))
  const count = files.reduce((n, file) => n + (file.type === 'environment' ? selectedZones(file).length : selected(file).length), 0)
  const missingType = files.some(file => !file.type && selected(file).length > 0)

  const selectedSkills = files.flatMap(file => file.type === 'environment' ? [] : selected(file).flatMap(({ sheet }) =>
    sheet.skills.flatMap(skill => skill.function === 'Independent' && skill.entity ? [skill, ...skill.entity.skills] : [skill])))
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
          const source = (await file.text()).replace(/^\uFEFF/, '').split(/\r\n?|\n/)
          const zoneFile = zoneTab || looksLikeZone(source)
          return { ...base, ...preview(source, {}), type: zoneFile ? 'environment' : '',
            zonePreview:zoneFile ? parseTextZones(source) : {zones:[],messages:[],starts:{}} }
        } catch {
          return { ...base, zonePreview:{zones:[],messages:[],starts:{}}, source: [], choices: {}, definitions: {}, readings: {}, firstReview: 0, sheets: [], messages: ['Could not read this file as a TXT sheet.'] }
        }
      }))
      focusFile.current = next[0].id
      setFiles(current => [...current, ...next])
    } finally { lock.current = false; setBusy(false) }
  }

  async function save() {
    if (!count || missingType || missingDefinition || zoneErrors || reviewing || lock.current) return
    lock.current = true
    setBusy(true)
    setError('')
    try {
      const records = files.flatMap<BackupCharacter | BackupZone>(file => {
        const type = file.type
        if (type === 'environment') return selectedZones(file)
        return type ? selected(file).map(draft => textSheetRecord(draft, type)) : []
      })
      await onImport(records)
      const saved = new Set(records.map(r => r.id))
      setFiles(current => current.map(f => {
        if (f.type === 'environment') {
          const source = [...f.source]
          const { zones, starts } = f.zonePreview
          for (const [index,zone] of zones.entries()) {
            if (saved.has(zone.id)) source.fill('',starts[zone.id],starts[zones[index+1]?.id] ?? source.length)
          }
          return {...f, ...preview(source,{}), zonePreview:{...f.zonePreview,zones:zones.filter(z=>!saved.has(z.id))}}
        }
        const source = [...f.source]
        const choices = { ...f.choices }
        for (const draft of f.sheets.filter(s => saved.has(s.id))) {
          for (let i = draft.startLine; i < draft.endLine; i++) { source[i] = ''; delete choices[i] }
        }
        const next = preview(source, choices, f.definitions)
        const remaining = f.sheets.filter(s => !saved.has(s.id))
        return { ...f, ...next, sheets: remaining, messages: source.some(line => line.trim()) ? next.messages : [] }
      })
        .filter(f => f.source.some(line => line.trim() && !/^[-–—=\s]+$/.test(line))))
      setStatus('Imported ' + records.length + (records.length === 1 ? ' sheet' : ' sheets') + ' into the Sheet Library.')
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save the sheets. Try again.')
    } finally { lock.current = false; setBusy(false) }
  }

  return <div data-update-pending={busy || files.length > 0 || undefined} className="sheet-fields text-import">
    <TransferFilePicker id="txt-files" label="Import TXT Sheets" accept=".txt,text/plain" multiple disabled={busy}
      selection={files.length > 1 ? files.length + ' Files Chosen' : files[0]?.name}
      onChoose={read} />
    {files.map((file, index) => <section key={file.id} className="panel sheet-fields import-file" aria-label={file.name}>
      <header className="ledger-head"><h4 tabIndex={-1} ref={heading => {
        if (heading && focusFile.current === file.id) {
          focusFile.current = null
          heading.focus()
        }
      }}>{file.name}</h4>
        <div className="import-file-actions">
          {file.type !== 'environment' && reviewing !== file.id && file.source.some(line => line.trim()) && <button type="button" className="secondary-button"
            disabled={busy || !!reviewing} onClick={() => setReviewing(file.id)}>Review Lines</button>}
          <ActionButton icon="Close" disabled={busy} label={'Remove ' + file.name} onClick={() => {
            if (reviewing === file.id) setReviewing(null)
            focusFile.current = (files[index + 1] ?? files[index - 1])?.id ?? null
            if (!focusFile.current) document.getElementById('txt-files')?.focus({ preventScroll: true })
            setFiles(current => current.filter(f => f.id !== file.id))
          }} />
        </div>
      </header>
      {(file.type === 'environment' ? file.zonePreview.messages : file.messages).map((message, i) => <p className="notice" key={i}>{message}</p>)}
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
      {file.source.length > 0 && <><label>Sheet Type<select value={file.type} disabled={busy} onChange={e => {
        const type = e.currentTarget.value
        if (type === '' || type === 'character' || type === 'enemy' || type === 'environment') setFiles(current => current.map(f => f.id === file.id
          ? { ...f, type, zonePreview:type === 'environment' ? parseTextZones(f.source, f.zonePreview.zones) : f.zonePreview } : f))
      }}><option value="">Choose for this file</option><option value="character">Character</option><option value="enemy">Enemy</option><option value="environment">Environmental Zone</option></select></label>
        {file.type === 'environment' ? <>
          {file.zonePreview.zones.map(z => <div className="import-row" key={z.id}>
            <input type="checkbox" aria-label={'Import ' + z.name} disabled={busy} checked={!excluded.has(z.id)} onChange={e => {
              const checked=e.currentTarget.checked
              setExcluded(current=>{const next=new Set(current);if(checked)next.delete(z.id);else next.add(z.id);return next})
            }}/>
            <div><strong>{z.name}</strong><small>Combat Zones {z.coverage.join(', ') || '—'} · {z.interactible ? '[Interactable]' : 'Not Interactable'}</small>
              {z.effects.map(effect=><div key={effect.id}>{effect.kind} · {effectDisplayName(effect)} · Magnitude {effect.current}</div>)}</div>
          </div>)}
          <details><summary>Edit Zone Text</summary><label>Zone Text<textarea value={file.source.join('\n')} disabled={busy} onChange={e=>{
            const source=e.currentTarget.value.split('\n')
            setFiles(current=>current.map(f=>f.id===file.id ? {...f,...preview(source,{}),zonePreview:parseTextZones(source, f.zonePreview.zones)} : f))
          }}/></label></details>
        </> : file.sheets.map(draft => <div key={draft.id} className="import-row">
          <input type="checkbox" aria-label={'Import ' + draft.name} checked={!excluded.has(draft.id)} disabled={busy}
            onChange={e => {
              const checked = e.currentTarget.checked
              setExcluded(current => { const next = new Set(current); if (checked) next.delete(draft.id); else next.add(draft.id); return next })
            }} />
          <div><SheetPreview draft={draft} />
            {!excluded.has(draft.id) && <TagChoices choices={draft.choices} onChoose={(key, value) => {
              const next = preview(file.source, file.choices, { ...file.definitions, [key]: value })
              for (const sheet of next.sheets) sheet.id = file.sheets.find(s => s.startLine === sheet.startLine)?.id ?? sheet.id
              setFiles(current => current.map(f => f.id === file.id ? { ...f, ...next } : f))
            }} />}
          </div>
        </div>)}</>}
    </section>)}
    {files.some(f => f.type === 'environment' ? f.zonePreview.zones.length : f.sheets.length) && <div className="backup-actions build-savebar">
      {hasPassives && <small>Passive BP uses the minimum investment for the printed Magnitude, with zero unprinted remainder.</small>}
      {usesCredits && <small>Skill cost approvals start checked. You can change them in the Skill Editor.</small>}
      {missingType && <small>Choose a Sheet Type for each selected file.</small>}
      <button type="button" className="primary-button"
      disabled={busy || !!reviewing || !count || missingType || missingDefinition || zoneErrors} onClick={() => void save()}>Import {count} {count === 1 ? 'Sheet' : 'Sheets'}</button></div>}
    {status && <p role="status">{status}</p>}{error && <p className="notice" role="alert">{error}</p>}
  </div>
}
