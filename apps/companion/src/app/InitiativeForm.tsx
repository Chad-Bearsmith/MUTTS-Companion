import {playNotice} from './PlayNotice'
import { Dice } from './RollFields'
import { emptyPlay } from '@mutts/core/domain/play'
import type { Character } from '@mutts/core/domain/character'
import { evaluateRoll, initiativeScore, marks, recordRoll, type RollEntry } from '../library/rolls'
import { ordered, stamina, type InitiativeEntry } from '../shared/model'
import { useState } from 'react'
type Actor = Character & { initiative: number; surprise: boolean; tie: number }
export function InitiativeForm({
  actors,
  save,
  cancel,
  busy,
}: {
  actors: Actor[]
  save: (cmd: { type: 'order'; entries: InitiativeEntry[] }) => Promise<void>
  cancel: () => void
  busy: boolean
}) {
  const [manual, switchEntry] = useState(false)
  const [dice, change] = useState<Record<string, RollEntry>>({}),
    [ties, tie] = useState<Record<string, number>>({})
  const entry = (a: Actor) => dice[a.id] ?? { raw: 0, mode: 'Ordinary' }
  const score = (a: Actor) => {
    const base = stamina(a),
      boost = base - stamina(a, false)
    const r = evaluateRoll(entry(a), base, (a.play ?? emptyPlay()).root, 'Stamina')
    return { ...r, base, boost, value: initiativeScore(r) }
  }
  const set = (a: Actor, fields: Partial<RollEntry>) => change({ ...dice, [a.id]: { ...entry(a), ...fields } })
  const rows = ordered({ actors }).map((a) => ({ ...a, roll: score(a) }))
  const preview = rows
    .map((a) => ({ ...a, ...a.roll }))
    .filter((r) => r.valid && Number.isSafeInteger(r.value))
    .sort((a, b) => b.value - a.value || b.base - a.base || (ties[a.id] ?? a.tie) - (ties[b.id] ?? b.tie))
  return (
    <form
      className="panel sheet-fields shared-order roll-order"
      onSubmit={async (e) => {
        e.preventDefault()
        const data = new FormData(e.currentTarget)
        try {
          await save({
            type: 'order',
            entries: actors.map((a) => ({
              id: a.id,
              ...(!manual && { roll: entry(a), revision: a.revision }),
              initiative: Number(data.get(a.id)),
              surprise: data.has('surprise-' + a.id),
              tie: Number(data.get('tie-' + a.id)),
            })),
          })
          if(!manual)playNotice('Initiative Saved',...rows.map(a=>{
            const receipt=a.sheet&&recordRoll(a.play??emptyPlay(),a.sheet,a.roll,'Stamina').receipt
            return receipt&&a.name+' · '+receipt
          }))
          cancel()
        } catch {
          /* shown at room level */
        }
      }}
    >
      <h3>Edit Initiative</h3>
      <label>
        Entry
        <select value={manual ? 'manual' : 'dice'} onChange={(e) => switchEntry(e.target.value === 'manual')}>
          <option value="dice">D100 Rolls</option>
          <option value="manual">Manual Scores</option>
        </select>
      </label>
      {rows.map((a) => (
        <div key={a.id} className="shared-order-row">
          <strong>
            {a.name}
            {!manual && (
              <small className="score-name">
                Stamina {a.roll.base}
                {a.roll.boost ? ' · ' + (a.roll.boost > 0 ? 'Boost' : 'Hinder') + ' Initiative ' + Math.abs(a.roll.boost) : ''}
              </small>
            )}
          </strong>
          {!manual && (
            <Dice
              who={a.name}
              r={a.roll}
              change={(v) => set(a, { raw: Number(v) })}
              mode={(m) => set(a, { mode: m })}
              mark={a.sheet ? marks(a.sheet, (a.play ?? emptyPlay()).root, 'Stamina') : ''}
            />
          )}
          <label>
            Initiative
            <input
              type="number"
              name={a.id}
              key={String(manual)}
              required
              {...(manual ? { defaultValue: a.initiative } : { value: a.roll.valid ? a.roll.value : '', readOnly: true })}
            />
          </label>
          <label>
            Tie Order
            <input
              type="number"
              min="0"
              name={'tie-' + a.id}
              required
              defaultValue={a.tie}
              onChange={(e) => tie({ ...ties, [a.id]: Number(e.target.value) })}
            />
          </label>
          <div>
            <input
              aria-label={'Surprise Turn for ' + a.name}
              type="checkbox"
              name={'surprise-' + a.id}
              defaultChecked={a.surprise}
            />{' '}
            Surprise Turn
          </div>
        </div>
      ))}
      {!manual && (
        <div className="target-step">
          <b>Initiative Order</b>
          <small>{preview.map((r) => r.name + ' ' + r.value).join(' · ')}</small>
        </div>
      )}
      <div className="shared-actions">
        <button disabled={busy || (!manual && preview.length !== actors.length)} className="primary-button">
          Save Initiative
        </button>
        <button type="button" onClick={cancel} className="secondary-button">
          Cancel
        </button>
      </div>
    </form>
  )
}
