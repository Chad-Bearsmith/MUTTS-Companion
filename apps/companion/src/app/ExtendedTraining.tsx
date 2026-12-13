import { useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { CharacterSheet } from '@mutts/core/domain/sheet'
import type { PlayState } from '@mutts/core/domain/play'
import { improvementResult, trainingActivities } from '@mutts/core/library/training'
import { applyAward, payForTraining, trainingOptions, type SessionChange } from '../library/session-improvement'

type Result = { name: string; bp: number; detail: string }

export function ExtendedTraining({ name, sheet, play, onTrain }: {
  name: string; sheet: CharacterSheet; play: PlayState; onTrain: (change: SessionChange) => Promise<void>
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const [key, select] = useState('')
  const [history, record] = useState<Result[]>([])
  const [error, report] = useState('')
  const [busy, setBusy] = useState(false)
  const [die, enter] = useState('')
  const rows = trainingOptions(sheet, play, true)
  const row = rows.find(r => r.key === key) ?? rows.find(r => r.price !== null)
  const balance = play.wealth ?? 0
  const activities = trainingActivities(row?.before ?? null)

  async function train() {
    if (busy || !row || row.price === null || row.target === null || row.before === null) return
    setBusy(true)
    report('')
    try {
      const { bp, outcome } = improvementResult(Number(die), row.target)
      await onTrain((source, current) => {
        const paid = payForTraining(source, current, [row], true)
        const next = structuredClone(source)
        applyAward(next, row.owner, row.skillId, bp)
        return { sheet: next, play: paid }
      })
      const detail = outcome + ' · D100 ' + die + ' against ' + row.target + ' · BP ' + row.before + ' → ' +
        (row.before + bp) + ' · ' + row.price + '¤ paid · ' + activities + (activities === 1 ? ' activity' : ' activities')
      record(previous => [{ name: row.label, bp, detail }, ...previous])
      enter('')
    } catch (failure) { report(failure instanceof Error ? failure.message : 'Unable to train this Skill.') }
    finally { setBusy(false) }
  }

  return <><button type="button" className="secondary-button" aria-haspopup="dialog" onClick={() => {
    record([]); report(''); enter(''); select(''); ref.current?.showModal()
  }}>Train Skill</button>
    {createPortal(<dialog ref={ref} className="session-dialog training" aria-label="Train Skill"
      onCancel={event => { if (busy) event.preventDefault() }}>
      <form onSubmit={event => { event.preventDefault(); event.stopPropagation(); void train() }}>
        <small>{name} · Extended Downtime</small><h2>Train Skill</h2>
        {row && row.price !== null ? <>
          <label>Skill<select value={row.key} disabled={busy} onChange={event => { select(event.target.value); enter(''); report('') }}>
            {rows.map(r => <option key={r.key} value={r.key} disabled={r.price === null}>{r.label}</option>)}
          </select></label>
          <div className="training-stats">{['Build Points', 'Skill Total', 'Activities'].map((label, i) =>
            <span key={label}><small>{label}</small><b>{[row.before, row.target, activities][i]}</b></span>)}</div>
          <div className="training-cost"><span>Training Cost<small>Wealth {balance} → {balance - row.price}</small></span><b>{row.price}¤</b></div>
          <label>Improvement Roll · D100<input type="number" required min="1" max="100" step="1" inputMode="numeric"
            value={die} disabled={busy} onChange={event => enter(event.currentTarget.value)} /></label>
          <small>{row.price > balance ? 'Insufficient Wealth.' : 'Costs update after each Improvement. Session marks stay unchanged.'}</small>
        </> : <p>No eligible Skills. Check Build Points and Tag costs.</p>}
        {error && <p role="alert">{error}</p>}
        <div aria-live="polite">{history.map((r, i) => <details key={history.length - i} open={i === 0}>
          <summary>{r.name} · +{r.bp} BP</summary><p>{r.detail}</p>
        </details>)}</div>
        <div className="backup-actions"><button type="button" className="secondary-button" disabled={busy} onClick={() => ref.current?.close()}>Done</button>
          <button type="submit" className="primary-button" disabled={busy || row?.price == null || row.price > balance}>Pay &amp; Apply Improvement</button></div>
      </form>
    </dialog>, document.body)}
  </>
}
