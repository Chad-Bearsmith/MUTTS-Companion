import { useEffect, useId, useMemo, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { createPortal } from 'react-dom'
import type { Character } from '@mutts/core/domain/character'
import { editEntity, entityPlay, emptyPlay } from '@mutts/core/domain/play'
import type { PlayState } from '@mutts/core/domain/play'
import type { CharacterSheet } from '@mutts/core/domain/sheet'
import { applyPlayChange } from '../storage/characters'
import { downtimePlan } from '../library/downtime'

type Row = ReturnType<typeof downtimePlan>['rows'][number]

function RestReduction({ row, value, onChange }: { row: Row; value: string; onChange: (value: string) => void }) {
  const id = useId()
  const min = row.damage - Number.MAX_SAFE_INTEGER
  const amount = Number(value)
  function step(delta: number) {
    const start = Number.isSafeInteger(amount) ? amount : 0
    onChange(String(Math.max(min, Math.min(Number.MAX_SAFE_INTEGER, start + delta))))
  }
  return <div className="rest-reduction">
    <label htmlFor={id}>Damage Reduction</label>
    <div className="play-stepper">
      <button type="button" className="secondary-button" aria-label={'Decrease Damage Reduction for ' + row.name}
        disabled={amount <= min} onClick={() => step(-1)}>−</button>
      <input id={id} type="number" inputMode="text" step="1" min={min} max={Number.MAX_SAFE_INTEGER} required
        aria-label={'Damage Reduction for ' + row.name} value={value} onChange={event => onChange(event.currentTarget.value)} />
      <button type="button" className="secondary-button" aria-label={'Increase Damage Reduction for ' + row.name}
        disabled={amount >= Number.MAX_SAFE_INTEGER} onClick={() => step(1)}>+</button>
    </div>
    <button type="button" className="secondary-button" aria-label={'Critical Success for ' + row.name}
      onClick={() => onChange(String(row.damage))}>Critical Success</button>
  </div>
}

export function Downtime({ sheet, beforeReview, onChange }: {
  sheet: CharacterSheet
  beforeReview: () => Promise<Character | undefined>
  onChange: (change: (play: PlayState) => PlayState, revision: number) => Promise<void>
}) {
  const [review, setReview] = useState<(ReturnType<typeof downtimePlan> & { rest: boolean; revision: number }) | null>(null)
  const [reductions, setReductions] = useState<ReadonlyMap<Row['id'], string>>(new Map())
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const dialog = useRef<HTMLDialogElement>(null)
  const heading = useId()
  useEffect(() => { if (review) dialog.current?.showModal() }, [review])

  const result = useMemo(() => {
    if (!review) return null
    let next = review.projected
    for (const row of review.rows) {
      if (!review.rest || row.skipped || !row.damage) continue
      const value = reductions.get(row.id) ?? '0'
      const amount = Number(value)
      if (!value || !Number.isSafeInteger(amount) || amount < row.damage - Number.MAX_SAFE_INTEGER) return null
      const damage = Math.max(0, row.damage - amount)
      next = editEntity(next, row.id, state => ({ ...state, damage, defeated: state.defeated && damage >= row.damage }))
    }
    return next
  }, [review, reductions])
  const preview = useMemo(() => review?.rest && result
    ? applyPlayChange(review.projected, sheet, () => result) : null, [review, result, sheet])

  async function open(rest: boolean) {
    const current = await beforeReview()
    if (!current) return
    const { name, revision, play = emptyPlay() } = current
    setError('')
    setReductions(new Map())
    try { setReview({ ...downtimePlan(current.sheet ?? sheet, play, name, rest), revision, rest }) }
    catch (failure) { setError(failure instanceof Error ? failure.message : 'Could not review downtime.') }
  }
  async function confirm(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    event.stopPropagation()
    if (!review || !result || busy) return
    setBusy(true)
    try {
      // Apply only the reviewed downtime fields.
      await onChange(current => review.rows.reduce((play, row) => {
        if (row.skipped) return play
        const after = entityPlay(result, row.id)
        return editEntity(play, row.id, state => ({
          ...state, effects: after.effects,
          ...(review.rest && row.damage ? {damage: after.damage, defeated: after.defeated} : {}),
        }))
      }, current), review.revision)
      dialog.current?.close()
    } catch (failure) { setError(failure instanceof Error ? failure.message : 'Could not save downtime.') }
    finally { setBusy(false) }
  }

  return <section className="panel sheet-fields build-downtime" aria-label="Downtime"><h2>Downtime</h2>
    <div className="inline-actions"><button type="button" className="secondary-button" aria-haspopup="dialog" onClick={() => open(true)}>Rest</button>
      <button type="button" className="secondary-button" aria-haspopup="dialog" onClick={() => open(false)}>Go Without Rest</button>
    </div>
    {error && !review && <p role="alert">{error}</p>}
    {review && createPortal(<dialog ref={dialog} className="session-dialog downtime-dialog" aria-labelledby={heading}
      onCancel={event => { if (busy) event.preventDefault() }} onClose={() => { setReview(null); setError('') }}>
      <form onSubmit={confirm}><header><div><small>Downtime</small><h2 id={heading}>{review.rest ? 'Rest' : 'Go Without Rest'}</h2></div>
        <button type="button" aria-label="Close" className="secondary-button" disabled={busy} onClick={()=>dialog.current?.close()}>×</button></header>
        <p>{review.rest ? 'Enter the reduction from each Health roll. A negative value adds damage. Critical Success clears all damage.' : 'Record one missed Interval of cumulative Static Fatigue.'}</p>
        {review.rows.map(row => <details className="downtime-row" key={row.id ?? ''} open={!row.skipped}>
          <summary><b>{row.name}</b></summary><small>{row.skipped ? '[Reset] · Skipped' : review.rest
            ? `Fatigue ${row.fatigue} → 0 · Damage Value ${row.damage}${row.damage && preview ? ' → ' + entityPlay(preview, row.id).damage : ''}${row.damage ? ' · Health ' + (row.health ?? '—') : ''}`
            : `Static Fatigue ${row.interval?.before} → ${row.interval?.baseline}${row.interval?.current !== row.interval?.baseline ? ' · Current ' + row.interval?.current : ''}`}</small>
          {review.rest && !row.skipped && row.damage > 0 && <RestReduction row={row} value={reductions.get(row.id) ?? '0'}
            onChange={value => setReductions(current => new Map(current).set(row.id, value))} />}
        </details>)}
        {error && <p className="notice" role="alert">{error}</p>}
        <div className="backup-actions"><button type="button" className="secondary-button" disabled={busy} onClick={() => dialog.current?.close()}>Cancel</button>
          <button className="primary-button" disabled={busy || !result}>{review.rest ? 'Confirm Rest' : 'Record Missed Interval'}</button></div>
      </form></dialog>, document.body)}
  </section>
}
