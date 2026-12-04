import { useEffect, useId, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { createPortal } from 'react-dom'
import { editEntity } from '@mutts/core/domain/play'
import type { PlayState } from '@mutts/core/domain/play'
import type { CharacterSheet } from '@mutts/core/domain/sheet'
import { downtimePlan } from '../library/downtime'

export function Downtime({ name, sheet, play, revision, onChange }: {
  name: string; sheet: CharacterSheet; play: PlayState; revision: number
  onChange: (change: (play: PlayState) => PlayState, revision: number) => Promise<void>
}) {
  const [review, setReview] = useState<(ReturnType<typeof downtimePlan> & { rest: boolean; revision: number }) | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const dialog = useRef<HTMLDialogElement>(null)
  const heading = useId()
  useEffect(() => { if (review) dialog.current?.showModal() }, [review])

  function open(rest: boolean) {
    setError('')
    try { setReview({ ...downtimePlan(sheet, play, name, rest), revision, rest }) }
    catch (failure) { setError(failure instanceof Error ? failure.message : 'Could not review downtime.') }
  }
  async function confirm(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!review || busy) return
    setBusy(true)
    try {
      const data = new FormData(event.currentTarget)
      let result = review.projected
      for (const row of review.rows) {
        if (!review.rest || row.skipped || !row.damage) continue
        const raw = data.get(row.id ? 'independent:' + row.id : 'character')
        const damage = Number(raw)
        if (!raw || !Number.isSafeInteger(damage) || damage < 0) throw new Error('Enter a whole Damage Value for ' + row.name + '.')
        result = editEntity(result, row.id, state => ({ ...state, damage, defeated: state.defeated && damage >= row.damage }))
      }
      await onChange(() => result, review.revision)
      dialog.current?.close()
    } catch (failure) { setError(failure instanceof Error ? failure.message : 'Could not save downtime.') }
    finally { setBusy(false) }
  }

  return <section className="panel sheet-fields" aria-label="Downtime"><h3>Downtime</h3>
    <div className="inline-actions"><button type="button" className="secondary-button" aria-haspopup="dialog" onClick={() => open(true)}>Rest</button>
      <button type="button" className="secondary-button" aria-haspopup="dialog" onClick={() => open(false)}>Go Without Rest</button></div>
    {error && !review && <p role="alert">{error}</p>}
    {review && createPortal(<dialog ref={dialog} className="session-dialog" aria-labelledby={heading}
      onCancel={event => { if (busy) event.preventDefault() }} onClose={() => { setReview(null); setError('') }}>
      <form onSubmit={confirm}><h2 id={heading}>{review.rest ? 'Rest' : 'Go Without Rest'}</h2>
        <p>{review.rest ? 'Clear Fatigue. Enter the Damage Value after each Health roll at the table.' : 'Record one missed Interval of cumulative Static Fatigue.'}</p>
        {review.rows.map(row => <div className="downtime-row" key={row.id ?? ''}>
          <div><b>{row.name}</b><small>{row.skipped ? '[Reset] · Skipped' : review.rest
            ? `Fatigue ${row.fatigue} → 0 · Damage Value ${row.damage}${row.damage ? ' · Health ' + (row.health ?? '—') : ''}`
            : `Static Fatigue ${row.interval?.before} → ${row.interval?.baseline}${row.interval?.current !== row.interval?.baseline ? ' · Current ' + row.interval?.current : ''}`}</small></div>
          {review.rest && !row.skipped && row.damage > 0 && <label>Damage Value After Rest
            <input name={row.id ? 'independent:' + row.id : 'character'} aria-label={'Damage Value After Rest for ' + row.name} type="number" min="0" max={Number.MAX_SAFE_INTEGER} step="1" inputMode="numeric" required /></label>}
        </div>)}
        {error && <p className="notice" role="alert">{error}</p>}
        <div className="backup-actions"><button type="button" className="secondary-button" disabled={busy} onClick={() => dialog.current?.close()}>Cancel</button>
          <button className="primary-button" disabled={busy}>{review.rest ? 'Confirm Rest' : 'Record Missed Interval'}</button></div>
      </form></dialog>, document.body)}
  </section>
}
