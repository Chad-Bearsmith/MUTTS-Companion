import { useState } from 'react'
import { universalRow } from '@mutts/core/library/universal-improvement'
import type { CharacterSheet } from '@mutts/core/domain/sheet'
import type { trainingOptions } from '../library/session-improvement'
import { SheetDialog } from './SheetDialog'
import { Check } from './Check'

type Options = ReturnType<typeof trainingOptions>

export function TrainingDialog({ sheet, options, selected, balance, onClose, onConfirm }: {
  sheet: CharacterSheet
  options: Options
  selected: string[]
  balance: number
  onClose: () => void
  onConfirm: (keys: string[]) => void
}) {
  const [draft, setDraft] = useState(selected)
  const [search, setSearch] = useState('')
  const query = search.trim().toLowerCase()
  const cost = options.reduce((sum, row) => sum + (draft.includes(row.key) ? row.price ?? 0 : 0), 0)
  const insufficient = cost > balance || !Number.isSafeInteger(cost)
  const groups = new Map<string, Options>([['', []]])
  for (const row of options) {
    if (!row.label.toLowerCase().includes(query)) continue
    if (!groups.has(row.owner)) groups.set(row.owner, [])
    groups.get(row.owner)!.push(row)
  }
  return <SheetDialog title="Train Skills" onClose={onClose}>
    <div className="training-picker">
      <input type="search" aria-label="Search Skills" placeholder="Search Skills" value={search}
        onChange={event => setSearch(event.target.value)} />
      <div className="training-options">
        {[...groups].map(([owner, rows]) => {
          if (!rows.length) return null
          const parent = sheet.skills.find(skill => skill.id === owner)
          return <section key={owner}>
            {parent && <h3>{parent.name}</h3>}
            {rows.map(row => {
              const name = parent?.function === 'Independent'
                ? parent.entity?.skills.find(skill => skill.id === row.skillId)?.name ?? row.label
                : row.label
              const caption = row.key === universalRow.key && row.before !== null ? name + ' · ' + row.before + ' BP' : name
              return <div className="training-option" key={row.key}>
                <Check label={'Train ' + row.label} caption={caption} checked={draft.includes(row.key)} disabled={row.price === null}
                  onChange={checked => setDraft(checked ? [...draft, row.key] : draft.filter(key => key !== row.key))} />
                <small>{row.price === null ? 'Review BP' : row.price + '¤'}</small>
              </div>
            })}
          </section>
        })}
        {!groups.get('')?.length && groups.size === 1 && <p>No matching Skills.</p>}
      </div>
      <div className="sheet-note" role="status">{draft.length} selected · Training {cost}¤ · Wealth {balance} → {balance - cost}{insufficient && ' · Insufficient Wealth'}</div>
      <div className="condition-actions">
        <button type="button" className="secondary-button" onClick={onClose}>Cancel</button>
        <button type="button" className="primary-button" disabled={insufficient} onClick={() => onConfirm(draft)}>Confirm</button>
      </div>
    </div>
  </SheetDialog>
}
