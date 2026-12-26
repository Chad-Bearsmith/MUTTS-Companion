import { playNotice } from './PlayNotice'
import { Dice } from './RollFields'
import { emptyPlay } from '@mutts/core/domain/play'
import { evaluateRoll, initiativeScore, marks, recordRoll, type RollEntry } from '../library/rolls'
import { ordered, stamina, type OrderActor as Actor, type OrderCommand } from '../shared/model'
import { useState } from 'react'
export function InitiativeForm({
  mode,
  actors,
  save,
  cancel,
  busy,
}: {
  mode: OrderCommand['mode']
  actors: Actor[]
  save: (cmd: OrderCommand) => Promise<void>
  cancel: () => void
  busy: boolean
}) {
  const [manual, switchEntry] = useState(mode === 'edit')
  const [error, setError] = useState('')
  const [scores, write] = useState<Record<string, string>>({})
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
  const rows = ordered({ actors }).map((a) => {
    const roll = score(a)
    const saved = a.pendingInitiative ? '' : String(a.initiative)
    const rolling = !manual && !!entry(a).raw
    const value = manual ? (scores[a.id] ?? saved) : rolling ? (roll.valid ? String(roll.value) : '') : saved
    return { ...a, roll, rolling, value }
  })
  const preview = rows
    .filter((a) => a.value !== '' && Number.isSafeInteger(Number(a.value)))
    .sort(
      (a, b) =>
        Number(b.value) - Number(a.value) || b.roll.base - a.roll.base || (ties[a.id] ?? a.tie) - (ties[b.id] ?? b.tie),
    )
  return (
    <form
      className="sheet-fields shared-order roll-order"
      onSubmit={async (e) => {
        e.preventDefault()
        if (busy || preview.length !== actors.length) return
        const data = new FormData(e.currentTarget)
        try {
          await save({
            type: 'order',
            mode,
            entries: rows.map((a) => ({
              id: a.id,
              revision: a.revision,
              ...(a.rolling && { roll: entry(a) }),
              initiative: Number(data.get(a.id)),
              surprise: data.has('surprise-' + a.id),
              tie: Number(data.get('tie-' + a.id)),
            })),
          })
          if (!manual)
            playNotice(
              ...rows
                .filter((a) => a.rolling)
                .map((a) => {
                  const receipt = a.sheet && recordRoll(a.play ?? emptyPlay(), a.sheet, a.roll, 'Stamina').receipt
                  return receipt && a.name + ' · ' + receipt
                }),
            )
          cancel()
        } catch (cause) {
          setError(cause instanceof Error ? cause.message : 'Review Initiative again.')
        }
      }}
    >
      {error && <p role="alert">{error}</p>}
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
                {a.roll.boost
                  ? ' · ' + (a.roll.boost > 0 ? 'Boost' : 'Hinder') + ' Initiative ' + Math.abs(a.roll.boost)
                  : ''}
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
              required
              readOnly={!manual}
              value={a.value}
              onChange={(event) => write({ ...scores, [a.id]: event.target.value })}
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
      {!!preview.length && (
        <div className="target-step">
          <b>Initiative Order</b>
          <small>{preview.map((r) => r.name + ' ' + r.value).join(' · ')}</small>
        </div>
      )}
      <div className="shared-actions">
        <button disabled={busy || preview.length !== actors.length} className="primary-button">
          {mode === 'start' ? 'Confirm & Start Combat' : 'Save Initiative'}
        </button>
        <button type="button" disabled={busy} onClick={cancel} className="secondary-button">
          Cancel
        </button>
      </div>
    </form>
  )
}
