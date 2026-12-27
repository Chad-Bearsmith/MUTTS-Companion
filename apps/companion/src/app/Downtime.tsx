import {playNotice} from './PlayNotice'
import { useEffect, useId, useMemo, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { createPortal } from 'react-dom'
import type { Character } from '@mutts/core/domain/character'
import { editEntity, entityPlay, emptyPlay } from '@mutts/core/domain/play'
import type { PlayState } from '@mutts/core/domain/play'
import type { CharacterSheet } from '@mutts/core/domain/sheet'
import { applyPlayChange } from '../storage/characters'
import { downtimePlan } from '../library/downtime'

import { difficulty, Dice } from './RollFields'
import { evaluateRoll, marks, recordRoll, restDamage, type RollEntry } from '../library/rolls'
type Row = ReturnType<typeof downtimePlan>['rows'][number]
function restRoll(play: PlayState, row: Row, entries: Map<Row['id'], RollEntry>, modifier: number) {
  return evaluateRoll(
    entries.get(row.id) ?? { raw: 0, mode: 'Ordinary' },
    row.health === null ? null : Math.max(0, row.health + modifier),
    entityPlay(play, row.id),
    'Health',
  )
}

export function Downtime({
  sheet,
  beforeReview,
  onChange,
}: {
  sheet: CharacterSheet
  beforeReview: () => Promise<Character | undefined>
  onChange: (change: (play: PlayState) => PlayState, revision: number) => Promise<void>
}) {
  const [review, setReview] = useState<(ReturnType<typeof downtimePlan> & { rest: boolean; revision: number }) | null>(null)
  const [entries, setEntries] = useState(new Map<Row['id'], RollEntry>())
  const [modifier, setModifier] = useState(0)
  function set(id: Row['id'], fields: Partial<RollEntry>) {
    setEntries((old) => new Map(old).set(id, { raw: 0, mode: 'Ordinary', ...old.get(id), ...fields }))
  }
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const dialog = useRef<HTMLDialogElement>(null)
  const heading = useId()
  useEffect(() => {
    if (review) dialog.current?.showModal()
  }, [review])

  const result = useMemo(() => {
    if (!review) return null
    let next = review.projected
    for (const row of review.rows) {
      if (!review.rest || row.skipped || !row.damage) continue
      if (entityPlay(next, row.id).recoveryLocked) return null
      const r = restRoll(review.projected, row, entries, modifier)
      if (!r.valid) return null
      const damage = restDamage(r, row.damage)
      if (!Number.isSafeInteger(damage)) return null
      const owner = sheet.skills.find((s) => s.id === row.id && s.function === 'Independent')
      next = recordRoll(next, sheet, r, 'Health', owner?.function === 'Independent' ? owner : undefined).play
      next = editEntity(next, row.id, (state) => ({ ...state, damage, defeated: state.defeated && damage >= row.damage }))
    }
    return next
  }, [review, entries, modifier, sheet])
  const preview = useMemo(
    () => (review?.rest && result ? applyPlayChange(review.projected, sheet, () => result) : null),
    [review, result, sheet],
  )

  async function open(rest: boolean) {
    const current = await beforeReview()
    if (!current) return
    const { name, revision, play = emptyPlay() } = current
    setError('')
    setEntries(new Map())
    setModifier(0)
    try {
      setReview({ ...downtimePlan(current.sheet ?? sheet, play, name, rest), revision, rest })
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Could not review downtime.')
    }
  }
  async function confirm(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    event.stopPropagation()
    if (!review || !result || busy) return
    setBusy(true)
    try {
      // Apply only the reviewed downtime fields.
      await onChange(
        (current) =>
          review.rows.reduce((play, row) => {
            if (row.skipped && !review.rest) return play
            const after = entityPlay(result, row.id)
            return editEntity(play, row.id, (state) => {
              const next = {
                ...state,
                effects: after.effects,
                improvement: after.improvement,
                ...(review.rest && row.damage ? { damage: after.damage, defeated: after.defeated } : {}),
              }
              if (review.rest && row.damage) delete next.nextMode
              return next
            })
          }, current),
        review.revision,
      )
      if(review.rest)playNotice('Rest Complete',...review.rows.filter(row=>!row.skipped&&row.damage).map(row=>{
        const r=restRoll(review.projected,row,entries,modifier)
        const owner=sheet.skills.find(s=>s.id===row.id)
        const receipt=recordRoll(review.projected,sheet,r,'Health',owner?.function==='Independent'?owner:undefined).receipt
        return [row.name+' · Damage '+row.damage+' → '+entityPlay(result,row.id).damage,receipt].filter(Boolean).join(' · ')
      }))
      dialog.current?.close()
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Could not save downtime.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="panel sheet-fields build-downtime" aria-label="Downtime">
      <h2>Downtime</h2>
      <div className="inline-actions">
        <button type="button" className="secondary-button" aria-haspopup="dialog" onClick={() => open(true)}>
          Rest
        </button>
        <button type="button" className="secondary-button" aria-haspopup="dialog" onClick={() => open(false)}>
          Go Without Rest
        </button>
      </div>
      {error && !review && <p role="alert">{error}</p>}
      {review &&
        createPortal(
          <dialog
            ref={dialog}
            className="session-dialog downtime-dialog"
            aria-labelledby={heading}
            onCancel={(event) => {
              if (busy) event.preventDefault()
            }}
            onClose={() => {
              setReview(null)
              setError('')
            }}
          >
            <form onSubmit={confirm}>
              <header>
                <div>
                  <small>Downtime</small>
                  <h2 id={heading}>{review.rest ? 'Rest' : 'Go Without Rest'}</h2>
                </div>
                <button
                  type="button"
                  aria-label="Close"
                  className="secondary-button"
                  disabled={busy}
                  onClick={() => dialog.current?.close()}
                >
                  ×
                </button>
              </header>
              {review.rest ? (
                <><p>Fatigue clears before Health rolls. Enter each D100 as rolled.</p>{difficulty(modifier, setModifier)}</>
              ) : (
                <p>Record one missed Interval of cumulative Static Fatigue.</p>
              )}
              {review.rows.map((row) => (
                <details className="downtime-row" key={row.id ?? ''} open={!row.skipped}>
                  <summary>
                    <b>{row.name}</b>
                  </summary>
                  <small>
                    {row.skipped
                      ? '[Reset] · Skipped'
                      : review.rest
                        ? `Fatigue ${row.fatigue} → 0 · Damage Value ${row.damage}${row.damage && preview ? ' → ' + entityPlay(preview, row.id).damage : ''}${row.damage ? ' · Health ' + (row.health === null ? '—' : Math.max(0, row.health + modifier)) : ''}`
                        : `Static Fatigue ${row.interval?.before} → ${row.interval?.baseline}${row.interval?.current !== row.interval?.baseline ? ' · Current ' + row.interval?.current : ''}`}
                  </small>
                  {review.rest &&
                    !row.skipped &&
                    row.damage > 0 &&
                    (entityPlay(review.projected, row.id).recoveryLocked ? (
                      <p>Locked until combat ends.</p>
                    ) : row.health === null ? (
                      <p>Set Health in Build before rolling.</p>
                    ) : (
                      <div className="rest-reduction roll-rest">
                        <Dice
                          who={row.name}
                          r={restRoll(review.projected, row, entries, modifier)}
                          mark={marks(sheet, review.projected.root, sheet.skills.find((s) => s.id === row.id) ?? 'Health')}
                          change={(v) => set(row.id, { raw: Number(v) })}
                          mode={(mode) => set(row.id, { mode })}
                        />
                      </div>
                    ))}
                </details>
              ))}
              {error && (
                <p className="notice" role="alert">
                  {error}
                </p>
              )}
              <div className="backup-actions">
                <button type="button" className="secondary-button" disabled={busy} onClick={() => dialog.current?.close()}>
                  Cancel
                </button>
                <button className="primary-button" disabled={busy || !result}>
                  {review.rest ? 'Confirm Rest' : 'Record Missed Interval'}
                </button>
              </div>
            </form>
          </dialog>,
          document.body,
        )}
    </section>
  )
}
