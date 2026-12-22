import { useState } from 'react'
import { entryKinds, sheetLines } from '@mutts/core/library/text-layout'
import type { LineChoice, LineChoices, LineRole } from '@mutts/core/library/text-layout'

interface Props {
  source: string[]
  choices: LineChoices
  readings: Record<number, string>
  first: number
  onApply: (line: number, choice?: LineChoice) => void
  onClose: () => void
}

export function TextLineReview({ source, choices, first, readings, onApply, onClose }: Props) {
  const [line, setLine] = useState(first)
  const lines = sheetLines(source, choices)
  const detected = lines[line]
  const initial = (i: number): LineChoice => choices[i] ?? {
    role: lines[i].header ? 'Sheet Name' : 'Details',
    value: lines[i].header ?? source[i].trim(), amount: '', tags: '',
  }
  const [choice, setChoice] = useState(() => initial(first))
  const amountOnly = choice.role === 'Health' || choice.role === 'Stamina'
  const nameRole = choice.role === 'Sheet Name' || choice.role === 'Start Sheet Before Line'
  const entry = !amountOnly && !nameRole && choice.role !== 'Details'
  const needsNumber = entry || amountOnly
  const valueLabel = nameRole ? 'Sheet Name' : choice.role === 'Details' ? 'Details Text' : 'Entry Name'
  function update(key: keyof LineChoice, value: string) {
    setChoice(previous => ({ ...previous, [key]: value }))
  }
  return <form className="sheet-fields import-correction" onSubmit={event => {
    event.preventDefault()
    if (needsNumber && (!/^\d+$/.test(choice.amount) || !Number.isSafeInteger(Number(choice.amount)))) return
    onApply(line, choice)
  }}>
    <label>Source Line<select value={line} onChange={e => {
      const i = Number(e.target.value)
      setLine(i); setChoice(initial(i))
    }}>{source.map((raw, i) => raw.trim() && <option value={i} key={i}>{i + 1} · {raw.trim()}</option>)}</select></label>
    <div className="import-reading"><div><small>Original Text</small><p>{source[line]}</p></div>
      <div><small>Current Interpretation</small><p>{readings[line] ?? (detected.text ? 'Outside a sheet' : 'Section heading or separator')}</p></div></div>
    <label>Interpret As<select value={choice.role} onChange={e => update('role', e.target.value as LineRole)}>
      {['Sheet Name', 'Start Sheet Before Line', 'Details', 'Health', 'Stamina', ...entryKinds].map(role => <option key={role}>{role}</option>)}</select></label>
    {!amountOnly && <label>{valueLabel}<input required value={choice.value}
      onChange={e => update('value', e.target.value)} /></label>}
    {needsNumber && <label>{choice.role === 'Passive' || choice.role === 'Flaw' ? 'Magnitude' : 'Printed Total'}
      <input required type="number" min="0" max={Number.MAX_SAFE_INTEGER} step="1" value={choice.amount} onChange={e => update('amount', e.target.value)} /></label>}
    {entry && <label>Tags<input value={choice.tags} placeholder="Attack, 0, 1 Charge" onChange={e => update('tags', e.target.value)} /></label>}
    <div className="backup-actions"><button className="primary-button" disabled={!amountOnly && !choice.value.trim()}>Apply to Preview</button>
      {choices[line] && <button className="secondary-button" type="button" onClick={() => onApply(line)}>Use Detected Value</button>}
      <button className="text-button" type="button" onClick={onClose}>Cancel</button></div>
  </form>
}
