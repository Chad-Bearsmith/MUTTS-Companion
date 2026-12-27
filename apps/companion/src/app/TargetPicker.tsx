import { triggerRole } from '@mutts/core/library/reactions'
import type { Trigger } from '@mutts/core/library/targeting'
import { useState } from 'react'
import { SheetDialog } from './SheetDialog'
import type { eligibility } from '../shared/targets'

type Row = { key: string; name: string }
export function TargetPicker({
  trigger,oppose,caption,
  rows,
  rules,
  value,
  change,
  busy,
  table = false,
}: {
  trigger?:Trigger
  oppose?:boolean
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
  const allowed = (r: Row) => rules.reasons.get(r.key)===''
  const legal = rows.filter(allowed)
  const ids = draft && (rules.automatic ? rules.expand([]) : draft.filter((id) => legal.some((r) => r.key === id)))
  function finish(next: string[]) {
    change(next)
    setDraft(undefined)
  }
  if(rules.automatic)return <div className="roll-pair">
    <b>Automatic Targets</b><small>{legal.map(r=>r.name).join(', ')||'No eligible targets.'}</small>
  </div>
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
          {trigger&&oppose&&legal.some(r=>r.key===trigger.source)&&<small>Oppose the initiator to protect all unresolved targets.</small>}
          <div className="combat-target-list" role="group" aria-label="Eligible Targets">
            <div className="target-heading">
              <strong>{rules.automatic || !Number.isFinite(rules.limit) ? ids.length+' Selected' : rules.area ? 'Up to '+rules.limit+(rules.limit===1?' Zone':' Zones') : ids.length+' of '+rules.limit+' Selected'}</strong>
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
            </div>
            {!legal.length&&<small>No eligible targets.</small>}
            {rows.map((row) => {
              const reason = rules.reasons.get(row.key)
              if (reason && !show) return null
              const checked = ids.includes(row.key)
              return rules.choices(ids, row.key).map(({zone, targets: next}) => {
                const label = zone ? row.name + ' · Zone ' + zone : row.name
                return (
                  <div key={row.key + '/' + zone} className={'combat-target-row'+(checked?' selected':'')}>
                    <input
                      type="checkbox"
                      aria-label={label}
                      checked={checked}
                      disabled={!!reason || rules.automatic || (!checked && !!rules.problem(next))}
                      onChange={() => setDraft(next)}
                    />
                    <span>
                      {label}
                    </span>
                    {trigger&&triggerRole(trigger,row.key)&&<small>{triggerRole(trigger,row.key)}</small>}
                    {reason && <small>{reason}</small>}
                  </div>
                )
              })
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
              disabled={busy || !!rules.problem(ids,!table)}
              onClick={() => finish(ids)}
            >
              Confirm
            </button>
          </div>
        </SheetDialog>
      )}
    </>
  )
}
