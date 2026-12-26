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
  const valid = rows.filter((a) => a.value !== '' && Number.isSafeInteger(Number(a.value)))
  const groups = new Map<string, typeof rows>()
  for (const row of valid) {
    const key = Number(row.value) + '/' + row.roll.base
    groups.set(key, [...(groups.get(key) ?? []), row])
  }
  const tied = [...groups.values()].filter((group) => group.length > 1)
  const rank = (a: Actor) => ties[a.id] ?? a.tie
  function reorder(group: typeof rows, index: number, id: string) {
    const next = [...group]
    const from = next.findIndex((a) => a.id === id)
    ;[next[index], next[from]] = [next[from], next[index]]
    tie({ ...ties, ...Object.fromEntries(next.map((a, i) => [a.id, i])) })
  }
  return (
    <form
      className="sheet-fields shared-order roll-order"
      onSubmit={async (e) => {
        e.preventDefault()
        if (busy || valid.length !== actors.length) return
        const data = new FormData(e.currentTarget)
        try {
          await save({
            type: 'order',
            mode,
            entries: rows.map((a) => ({
              id: a.id,
              revision: a.revision,
              ...(a.rolling && { roll: entry(a) }),
              initiative: Number(a.value),
              surprise: data.has('surprise-' + a.id),
              tie: rank(a),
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
              description={a.rolling ? a.value.replace('-', '−') + ' Initiative' : undefined}
              saved={!a.rolling && a.value ? 'Saved · ' + a.value.replace('-', '−') + ' Initiative' : undefined}
              r={a.roll}
              change={(v) => set(a, { raw: Number(v) })}
              mode={(m) => set(a, { mode: m })}
              mark={a.sheet ? marks(a.sheet, (a.play ?? emptyPlay()).root, 'Stamina') : ''}
            />
          )}
          {manual && (
            <label>
              Initiative
              <input
                type="number"
                name={a.id}
                required
                value={a.value}
                onChange={(event) => write({ ...scores, [a.id]: event.target.value })}
              />
            </label>
          )}
          <div>
            <input
              aria-label={'Surprise Turn for ' + a.name}
              type="checkbox"
              name={'surprise-' + a.id}
              defaultChecked={a.surprise}
            />
            <span>Surprise</span>
          </div>
        </div>
      ))}
      {tied.map((group) => {
        const sorted = [...group].sort((a, b) => rank(a) - rank(b))
        return (
          <div key={group[0].id} className="initiative-tie">
            <b>Tied{tied.length > 1 ? ' at ' + group[0].value : ''} · Who Acts First?</b>
            {sorted.slice(0, -1).map((row, index) => (
              <select
                key={index}
                aria-label={'Tied at ' + row.value + ' · Position ' + (index + 1)}
                value={row.id}
                onChange={(e) => reorder(sorted, index, e.target.value)}
              >
                {sorted.slice(index).map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </select>
            ))}
          </div>
        )
      })}
      <div className="shared-actions">
        <button disabled={busy || valid.length !== actors.length} className="primary-button">
          {mode === 'start' ? 'Confirm & Start Combat' : 'Save Initiative'}
        </button>
        <button type="button" disabled={busy} onClick={cancel} className="secondary-button">
          Cancel
        </button>
      </div>
    </form>
  )
}
