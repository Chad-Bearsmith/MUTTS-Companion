import { useState } from 'react'
import { SheetDialog } from './SheetDialog'
import type { eligibility } from '../shared/targets'

type Row = { key: string; name: string }
export function TargetPicker({
  caption,
  rows,
  rules,
  value,
  change,
  busy,
  table = true,
}: {
  caption: string
  rows: Row[]
  rules: ReturnType<typeof eligibility>
  value: string[]
  change: (ids: string[]) => void
  busy: boolean
  table?: boolean
}) {
  const [draft, setDraft] = useState<string[]>()
  const [show, setShow] = useState(false)
  const allowed = (r: Row) => !rules.reasons.get(r.key)
  const legal = rows.filter(allowed)
  const ids = draft && (rules.automatic ? rules.expand([]) : draft.filter((id) => legal.some((r) => r.key === id)))
  function finish(next: string[]) {
    change(next)
    setDraft(undefined)
  }
  return (
    <>
      <div className="roll-pair">
        <div>
          <b>Targets</b>
          <small>
            {value.map((id) => rows.find((r) => r.key === id)?.name ?? 'Left Encounter').join(', ') ||
              (table ? 'At the Table' : 'Choose Targets')}
          </small>
        </div>
        <button
          type="button"
          className="secondary-button"
          disabled={busy}
          onClick={() => {
            setShow(false)
            setDraft(value)
          }}
        >
          Choose Targets
        </button>
      </div>
      {ids && (
        <SheetDialog title="Choose Targets" caption={caption} onClose={() => setDraft(undefined)}>
          <div className="combat-target-list" role="group" aria-label="Eligible Targets">
            {legal.length !== rows.length && (
              <div>
                <input
                  type="checkbox"
                  aria-label="Show Ineligible"
                  checked={show}
                  onChange={(e) => setShow(e.target.checked)}
                />{' '}
                Show Ineligible
              </div>
            )}
            {rows.map((row) => {
              const reason = rules.reasons.get(row.key)
              if (reason && !show) return null
              const checked = ids.includes(row.key)
              const next = rules.toggle(ids, row.key)
              return (
                <div key={row.key} className="combat-target-row">
                  <input
                    type="checkbox"
                    aria-label={row.name}
                    checked={checked}
                    disabled={!!reason || rules.automatic || (!checked && !!rules.problem(next))}
                    onChange={() => setDraft(next)}
                  />
                  <span>
                    {row.name}
                    {reason ? ' · ' + reason : ''}
                  </span>
                </div>
              )
            })}
            {table && !rules.automatic && (
              <button type="button" className="secondary-button" onClick={() => finish([])}>
                At the Table
              </button>
            )}
          </div>
          <div className="condition-actions pending-footer">
            <button type="button" className="secondary-button" onClick={() => setDraft(undefined)}>
              Cancel
            </button>
            <button
              type="button"
              className="primary-button"
              disabled={busy || !!rules.problem(ids)}
              onClick={() => finish(ids)}
            >
              Done
            </button>
          </div>
        </SheetDialog>
      )}
    </>
  )
}
