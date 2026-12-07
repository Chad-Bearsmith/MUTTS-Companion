import { ActionButton } from './ActionButton'
import { useRef, useState } from 'react'
import { categoryOrder } from '@mutts/core/domain/sheet'
import { orderedTags, tagLabel } from './sheet-display'
import type { BackupCharacter } from '@mutts/core/domain/backup'
import { skillCost, flawCost } from '@mutts/core/library/build-cost'
import { skillBase, sheetFlawMagnitude, sheetUniversalTotal } from '@mutts/core/library/skill-totals'
import { coreReference } from '../library/core'
import { parseTextSheets, textSheetRecord } from '../library/text-sheets'
import type { TextSheet } from '../library/text-sheets'

import { TransferFilePicker } from './TransferFilePicker'
import { TextLineReview } from './TextLineReview'
import type { LineChoices } from '../library/text-layout'

interface TextImportProps {
  onImport: (records: BackupCharacter[]) => Promise<void>
}

type FileType = '' | 'character' | 'enemy'
interface ImportFile {
  id: string
  name: string
  type: FileType
  source: string[]
  choices: LineChoices
  readings: Record<number, string>
  firstReview: number
  sheets: TextSheet[]
  messages: string[]
}

function preview(source: string[], choices: LineChoices) {
  const { sheets, preamble } = parseTextSheets(source.join('\n'), choices)
  const messages = preamble.length ? ['Outside a sheet: ' + preamble.join('\n')] : []
  const usable = sheets.filter(({ sheet }) => sheetUniversalTotal(sheet, 'health') !== null || sheetUniversalTotal(sheet, 'stamina') !== null || sheet.skills.length || sheet.flaws.length)
  for (const draft of sheets) {
    if (!usable.includes(draft)) messages.push(draft.name + ' has no recognized stats or entries. ' + draft.notes.join(' '))
  }
  if (!sheets.length) messages.unshift('No sheet heading recognized. Choose Review Lines and mark the name as Sheet Name.')
  const readings = Object.fromEntries(sheets.flatMap(draft => Object.entries(draft.readings)))
  const warning = sheets.flatMap(draft => draft.notes).find(note => /^Line \d+/.test(note))
  const firstReview = warning ? Number(warning.match(/^Line (\d+)/)![1]) - 1 : source.findIndex(line => line.trim())
  return { source, choices, readings, firstReview, sheets: usable, messages }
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
          <small>{[entry.description, ...tags.map(tagLabel)].filter(Boolean).join(' ')}</small></div>
      })}
      {sheet.description && <p className="sheet-description">{sheet.description}</p>}
    </div>
  </details>
}

export function TextImport({ onImport }: TextImportProps) {
  const [files, setFiles] = useState<ImportFile[]>([])
  const [excluded, setExcluded] = useState<Set<string>>(new Set())
  const [reviewing, setReviewing] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const lock = useRef(false)
  const focusFile = useRef<string | null>(null)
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
          const source = (await file.text()).replace(/^\uFEFF/, '').split(/\r\n?|\n/)
          return { ...base, ...preview(source, {}) }
        } catch {
          return { ...base, source: [], choices: {}, readings: {}, firstReview: 0, sheets: [], messages: ['Could not read this file as a TXT sheet.'] }
        }
      }))
      focusFile.current = next[0].id
      setFiles(current => [...current, ...next])
    } finally { lock.current = false; setBusy(false) }
  }

  async function save() {
    if (!count || missingType || reviewing || lock.current) return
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
      setFiles(current => current.map(f => {
        const source = [...f.source]
        const choices = { ...f.choices }
        for (const draft of f.sheets.filter(s => saved.has(s.id))) {
          for (let i = draft.startLine; i < draft.endLine; i++) { source[i] = ''; delete choices[i] }
        }
        const next = preview(source, choices)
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
          {reviewing !== file.id && file.source.some(line => line.trim()) && <button type="button" className="secondary-button"
            disabled={busy || !!reviewing} onClick={() => setReviewing(file.id)}>Review Lines</button>}
          <ActionButton icon="Close" disabled={busy} label={'Remove ' + file.name} onClick={() => {
            if (reviewing === file.id) setReviewing(null)
            focusFile.current = (files[index + 1] ?? files[index - 1])?.id ?? null
            if (!focusFile.current) document.getElementById('txt-files')?.focus({ preventScroll: true })
            setFiles(current => current.filter(f => f.id !== file.id))
          }} />
        </div>
      </header>
      {file.messages.map((message, i) => <p className="notice" key={i}>{message}</p>)}
      {reviewing === file.id && <TextLineReview source={file.source} choices={file.choices}
        first={file.firstReview} readings={file.readings}
        onClose={() => setReviewing(null)} onApply={(line, choice) => {
          const choices = { ...file.choices }
          if (choice) choices[line] = choice
          else delete choices[line]
          const next = preview(file.source, choices)
          for (const draft of next.sheets) draft.id = file.sheets.find(s => s.startLine === draft.startLine)?.id ?? draft.id
          setFiles(current => current.map(f => f.id === file.id ? { ...f, ...next } : f))
          setReviewing(null)
        }} />}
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
      disabled={busy || !!reviewing || !count || missingType} onClick={() => void save()}>Import {count} {count === 1 ? 'Sheet' : 'Sheets'}</button></div>}
    {status && <p role="status">{status}</p>}{error && <p className="notice" role="alert">{error}</p>}
  </div>
}
