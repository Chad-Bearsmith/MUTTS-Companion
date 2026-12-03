import { useRef, useState } from 'react'
import { categoryOrder } from '@mutts/core/domain/sheet'
import { orderedTags, tagLabel } from './sheet-display'
import type { BackupCharacter } from '@mutts/core/domain/backup'
import { skillCost, flawCost } from '@mutts/core/library/build-cost'
import { skillBase, sheetFlawMagnitude, sheetUniversalTotal } from '@mutts/core/library/skill-totals'
import { coreReference } from '../library/core'
import { parseTextSheets, textSheetRecord } from '../library/text-sheets'
import type { TextSheet } from '../library/text-sheets'

export interface TextImportProps {
  onImport: (records: BackupCharacter[]) => Promise<void>
}

type FileType = '' | 'character' | 'enemy'
interface ImportFile {
  id: string
  name: string
  type: FileType
  sheets: TextSheet[]
  messages: string[]
}

function SheetPreview({ draft }: { draft: TextSheet }) {
  const { sheet } = draft
  return <details className="sheet-item import-preview">
    <summary><strong>{draft.name}</strong><small>{sheet.skills.length} Skills · {sheet.flaws.length} Flaws{draft.notes.length > 0 && ' · Review'}</small></summary>
    <div className="sheet-fields">
      {draft.notes.length > 0 && <ul className="notice">{draft.notes.map((note, i) => <li key={i}>{note}</li>)}</ul>}
      <p>Health {sheetUniversalTotal(sheet, 'health') ?? '—'} · Stamina {sheetUniversalTotal(sheet, 'stamina') ?? '—'}</p>
      {[...sheet.skills, ...sheet.flaws].map(entry => {
        const category = 'function' in entry ? entry.function : 'Flaw'
        const tags = 'function' in entry ? orderedTags(entry.tags, categoryOrder[entry.function]) :
          [...orderedTags(entry.tags, ['Flaw']), ...(entry.bane ? [entry.bane] : [])]
        const points = 'function' in entry ? entry.buildPoints : entry.flawPoints
        const base = 'function' in entry ? skillBase(entry, skillCost(coreReference, entry), sheet) : undefined
        const value = 'function' in entry ? base?.total ?? ('Magnitude ' + base?.magnitude) :
          'Magnitude ' + sheetFlawMagnitude(entry, flawCost(coreReference, entry), sheet)
        return <div key={entry.id}><strong>{entry.name}</strong> · {category} · {value}{points !== null && ' · ' + points + ('function' in entry ? ' BP' : ' FP')}
          <small>{[entry.description, ...tags.map(tagLabel)].filter(Boolean).join(' ')}</small></div>
      })}
      {sheet.description && <p className="sheet-description">{sheet.description}</p>}
    </div>
  </details>
}

export function TextImport({ onImport }: TextImportProps) {
  const [files, setFiles] = useState<ImportFile[]>([])
  const [excluded, setExcluded] = useState<Set<string>>(new Set())
  const [busy, setBusy] = useState(false)
  const lock = useRef(false)
  const [status, setStatus] = useState('')
  const [error, setError] = useState('')
  const selected = (file: ImportFile) => file.sheets.filter(s => !excluded.has(s.id))
  const count = files.reduce((n, file) => n + selected(file).length, 0)
  const missingType = files.some(file => !file.type && selected(file).length > 0)

  const usesCredits = files.some(file => selected(file).some(({ sheet }) => sheet.skills.some(skill =>
    skill.tags.some(tag => tag.creditConfirmed))))
  const hasPassives = files.some(file => selected(file).some(({ sheet }) => sheet.skills.some(skill =>
    skill.function === 'Passive' && skill.buildPoints !== null)))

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
          const { sheets, preamble } = parseTextSheets(await file.text())
          const messages = preamble.length ? ['Outside a sheet: ' + preamble.join('\n')] : []
          const usable = sheets.filter(({ sheet }) => sheetUniversalTotal(sheet, 'health') !== null || sheetUniversalTotal(sheet, 'stamina') !== null || sheet.skills.length || sheet.flaws.length)
          for (const draft of sheets) {
            if (!usable.includes(draft)) messages.push(draft.name + ' has no recognized stats or entries. ' + draft.notes.join(' '))
          }
          if (!sheets.length) messages.unshift('No sheets found. Use a name and rank heading followed by Health, Stamina, or Skill lines.')
          return { ...base, sheets: usable, messages }
        } catch {
          return { ...base, sheets: [], messages: ['Could not read this file as a TXT sheet.'] }
        }
      }))
      setFiles(current => [...current, ...next])
    } finally { lock.current = false; setBusy(false) }
  }

  async function save() {
    if (!count || missingType || lock.current) return
    lock.current = true
    setBusy(true)
    setError('')
    try {
      const records = files.flatMap(file => {
        const type = file.type
        return type ? selected(file).map(draft => textSheetRecord(draft, type)) : []
      })
      await onImport(records)
      const saved = new Set(records.map(r => r.id))
      setFiles(current => current.map(f => ({ ...f, sheets: f.sheets.filter(s => !saved.has(s.id)) }))
        .filter(f => f.sheets.length || f.messages.length))
      setStatus('Imported ' + records.length + (records.length === 1 ? ' sheet' : ' sheets') + ' into the Sheet Library.')
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save the sheets. Try again.')
    } finally { lock.current = false; setBusy(false) }
  }

  return <section data-update-pending={busy || files.length > 0 || undefined} className="panel sheet-fields text-import" aria-labelledby="import-title">
    <h2 id="import-title">Import TXT Sheets</h2>
    <label className="secondary-button import-picker">Choose TXT files<input type="file" multiple accept=".txt,text/plain" disabled={busy} onChange={e => {
      const picked = Array.from(e.currentTarget.files ?? [])
      e.currentTarget.value = ''
      void read(picked)
    }} /></label>
    {files.map(file => <section key={file.id} className="panel sheet-fields" aria-label={file.name}>
      <header className="ledger-head"><h3>{file.name}</h3><button type="button" className="secondary-button" disabled={busy}
        aria-label={'Remove ' + file.name} onClick={() => setFiles(current => current.filter(f => f.id !== file.id))}>Remove</button></header>
      {file.messages.map((message, i) => <p className="notice" key={i}>{message}</p>)}
      {!!file.sheets.length && <><label>Sheet Type<select value={file.type} disabled={busy} onChange={e => {
        const type = e.currentTarget.value
        if (type === '' || type === 'character' || type === 'enemy') setFiles(current => current.map(f => f.id === file.id ? { ...f, type } : f))
      }}><option value="">Choose for this file</option><option value="character">Character</option><option value="enemy">Enemy</option></select></label>
        {file.sheets.map(draft => <div key={draft.id} className="import-row">
          <input type="checkbox" aria-label={'Import ' + draft.name} checked={!excluded.has(draft.id)} disabled={busy}
            onChange={e => {
              const checked = e.currentTarget.checked
              setExcluded(current => { const next = new Set(current); if (checked) next.delete(draft.id); else next.add(draft.id); return next })
            }} />
          <SheetPreview draft={draft} />
        </div>)}</>}
    </section>)}
    {files.some(f => f.sheets.length > 0) && <div className="backup-actions build-savebar">
      {hasPassives && <small>Passive BP uses the minimum investment for the printed Magnitude, with zero unprinted remainder.</small>}
      {usesCredits && <small>Importing confirms the listed Tag credits used to calculate BP, including any overlapping Restrictions.</small>}
      {missingType && <small>Choose a Sheet Type for each selected file.</small>}
      <button type="button" className="primary-button"
      disabled={busy || !count || missingType} onClick={() => void save()}>Import {count} {count === 1 ? 'Sheet' : 'Sheets'}</button></div>}
    {status && <p role="status">{status}</p>}{error && <p className="notice" role="alert">{error}</p>}
  </section>
}
