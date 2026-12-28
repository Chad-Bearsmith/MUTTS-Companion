import { useContext, useEffect, useRef, useState } from 'react'
import { activationGroups } from '@mutts/core/library/activation'
import { activationDialog } from '../activation-dialog'
import { dueFormer, formerRecipients } from '../shared/departed-delays'
import { availableTarget } from '../library/combat-targets'
import { SharedCombat } from '../shared/context'
import { ordered, retainedAP, successor, combatThresholds, type Order, type OrderActor } from '../shared/model'
import {
  changedEvent,
  pendingDeployment,
  waitingForDelay,
  startTasks,
  endTasks,
  planFor,
  skillsFor,
  due,
  type TaskCommand,
  type Advance,
} from '../shared/turn-review'
import { apGain, evaluateRoll, marks } from '../library/rolls'
import type { ChangePlay } from '../storage/characters'
import { SheetDialog } from './SheetDialog'
import {heldEvent} from '../shared/responses'
import { SkillUse } from './SkillUse'
import { Dice, difficulty } from './RollFields'

export type Edit = (a: OrderActor, owner?: string) => ChangePlay
type Props = {
  room: Order
  actor: OrderActor
  busy: boolean
  advance?: (command: Advance | TaskCommand) => Promise<void>
  edit?: Edit
}
type Roll = ReturnType<typeof startTasks>['rolls'][number]
function TurnRoll({
  row,
  actor,
  submit,
  busy,
}: {
  row: Roll
  actor: OrderActor
  submit: (cmd: Pick<Extract<TaskCommand, { action: 'complete' }>, 'entry' | 'difficulty'>) => void
  busy: boolean
}) {
  const [raw, set] = useState(''),
    [mode, choose] = useState('Ordinary'),
    [mod, adjust] = useState(0)
  const { recovery, stat, state, owner, total } = row
  const entry = { raw: Number(raw), mode }
  const r = evaluateRoll(entry, Math.max(0, total + mod), state, stat)
  const value = recovery ? state.damage : (state.ap ?? 0)
  const after = recovery ? Math.max(0, value - (r.crit && r.ok ? r.deg : 0)) : value + apGain(r)
  return (
    <details className="pr-item" open>
      <summary>
        <b>{owner ? owner.name + ' · Defeated' : recovery ? 'Health · Recovery' : 'Stamina'}</b>
        <small>Total {r.base}</small>
      </summary>
      <div className="pr-stack">
        {difficulty(mod, adjust)}
        <Dice
          r={r}
          change={set}
          mode={choose}
          mark={marks(actor.sheet!, owner ? actor.play!.root : state, owner ?? stat)}
        />
        {r.valid && (
          <div className="pr-pair pr-tint">
            <b>{recovery ? (r.crit && !r.ok ? 'Removed from Combat' : 'Damage') : '+' + apGain(r) + ' AP'}</b>
            <b>
              {value} → {after}
            </b>
          </div>
        )}
        <button
          className="primary-button"
          disabled={busy || !r.valid}
          onClick={() => submit({ entry, difficulty: mod })}
        >
          {recovery ? 'Recover' : 'Add Action Points'}
        </button>
      </div>
    </details>
  )
}
export function TurnReview({ room, actor, busy, advance, edit }: Props) {
  const shared = useContext(SharedCombat)
  const { round, actors } = room
  const [hidden, hide] = useState(false),
    [end, showEnd] = useState(false),
    [fulfilled, mark] = useState<string[]>([])
  const [error, fail] = useState('')
  const [override, ask] = useState('')
  const [review, inspect] = useState(false)
  const closing = round === 1 && actor.review?.closing
  const deploy = !actor.review?.children && (round === 1 || !actor.position || !!actor.review?.arriving)
  const play = actor.play!,
    sheet = actor.sheet!
  const owned = (a: OrderActor) => !shared || shared.view.owned.includes(a.id)
  const allowed = !!advance || owned(actor)
  const send = advance ?? shared!.send
  const latest = useRef(send)
  useEffect(() => {
    latest.current = send
  })
  const command = (a: OrderActor) => ({ type: 'turn-task' as const, id: a.id, revision: a.revision, round })
  const report = (e: unknown) => fail(e instanceof Error ? e.message : 'Review the tracker.')
  const revision = actor.revision
  useEffect(() => {
    if (!deploy || hidden || !allowed || (!owned(actor) && !end)) return
    const dialog = activationDialog({
      name: actor.name,
      groups: activationGroups(sheet, play),
      play,
      round,plan: planFor(room, actor),
      submit: async (choice, _receipt, placement) =>
        latest.current({ ...command(actor), action: 'deploy', placement: placement!, choice }),
    })
    const close = () => {
      hide(true)
      showEnd(false)
    }
    dialog?.addEventListener('close', close)
    return () => {
      dialog?.removeEventListener('close', close)
      dialog?.close()
      dialog?.remove()
    }
    // Keep in-progress declarations across unrelated tracker updates. The server checks zone availability again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [revision, deploy, hidden, allowed, end])
  const next = successor(room)
  const first = ordered(room).find(
    (a) => !a.pendingInitiative && (round !== 2 || a.surprise) && !a.play?.root.recoveryLocked,
  )
  const unlocked = !deploy && round > 1 && !play.root.recoveryLocked
  const { rolls, effects, delayed } = unlocked ? startTasks(actor) : { rolls: [], effects: [], delayed: [] }
  const early = unlocked ? due(actor, round, 'start', actor === first) : []
  const late = unlocked ? due(actor, round, 'end', !next) : []
  const { compel, disable } = endTasks(actor)
  const event=actor.review?.reactionTask
  const changed=changedEvent(actor)
  const held=!!event && heldEvent(actors,round,event.id,room.zones)
  const former = dueFormer(actor)
  const firstFormer = former[0]
  const targets = firstFormer?.kind === 'skill' ? formerRecipients(room,firstFormer) : undefined
  const paid = firstFormer?.kind === 'skill' ? firstFormer.use : undefined
  const roll = paid?.roll
  const [recipient, child] = firstFormer?.kind === 'effect' ? firstFormer.scheduled.target.split('/') : []
  const applicable = actors.some(a => a.id === recipient && availableTarget(a,child))
  const start = !!(former.length || event && !event.to && event.success===undefined || rolls.length || effects.length || delayed.length || early.length)

  const ap = retainedAP(actor)
  const pending = skillsFor(actor).map(s => ({
    ...s, pending:s.pending.filter(use => !waitingForDelay(use, round, actor.surprise)),
  })).filter(s => s.pending.length)
  const count = pending.reduce((n, s) => n + s.pending.length, 0)
  const groups = closing
    ? actors
        .filter((a) => advance || owned(a))
        .map((a) => ({ a, rows: skillsFor(a).filter((s) => s.deploy || s.spent) }))
    : []
  const waiting = groups.some((g) => g.rows.some(pendingDeployment))
  const advancing = useRef(false)
  useEffect(() => {
    if (!closing || waiting || busy || !advance || advancing.current || error) return
    advancing.current = true
    void advance({ type: 'advance' })
      .catch(report)
      .finally(() => {
        advancing.current = false
      })
  }, [closing, waiting, busy, advance, error])
  function close() {
    hide(true)
    showEnd(false)
    mark([])
    ask('')
    inspect(false)
    fail('')
  }
  function finish() {
    if (!advance || busy) return
    void advance({ type: 'advance', fulfilled })
      .then(() => {
        showEnd(false)
        hide(false)
      })
      .catch(report)
  }
  const title = closing ? 'End of Deployment' : deploy ? 'Deployment' : start ? 'Start of Turn' : 'End of Turn'
  const show = closing
    ? (waiting || !!error) && !hidden
    : round > 1 && !deploy && allowed && (start ? !hidden && (owned(actor) || end || !!advance && !!firstFormer) : end)
  const required = deploy || start || closing
  const outgoing = round > 1 && !!(ap !== undefined || late.length || pending.length || disable.length || compel.length)
  function open() {
    if (!required && !outgoing && !held && (!event?.to || event.success!==undefined)) return finish()
    hide(false)
    showEnd(true)
    fail('')
  }
  function use(a: OrderActor, s: ReturnType<typeof skillsFor>[number]) {
    return (
      <SkillUse
        character={a}
        skill={s.skill}
        owner={s.owner}
        play={a.play!}
        total={s.total}
        inTracker
        liveRoster={actors}
        reviewIds={closing ? undefined : s.pending.map(u=>u.useId ?? u.id)}
        review={closing && s.available ? 'deployment' : 'pending'}
        onChange={
          edit ? edit(a, s.owner?.id) : (change) => shared!.send({ type: 'play', id: a.id, play: change(a.play!) })
        }
      />
    )
  }
  const submit = (key: string, fields: Partial<Extract<TaskCommand, { action: 'complete' }>> = {}) =>
    void send({ ...command(actor), action: 'complete', key, ...fields })
      .then(() => showEnd(false))
      .catch(report)
  const tasks=closing?groups.reduce((n,g)=>n+g.rows.filter(pendingDeployment).length,0):start?former.length+rolls.length+effects.length+delayed.length+early.length:late.length
  const caption = closing
    ? 'Round 1 · Deployment'
    : actor.name + ' · Round ' + round + (round === 2 ? ' · Surprise' : '')
  return (
    <>
      {(advance || (owned(actor) && (required || outgoing)) || (closing && waiting)) && (
        <button className={advance ? 'primary-button' : 'secondary-button'} disabled={busy} onClick={open}>
          {required || !advance ? title : 'End Turn'}
        </button>
      )}
      {show && (
        <SheetDialog title={title} caption={caption+(tasks?' · '+tasks+' Pending':'')} onClose={close} busy={busy}>
          <section className="turn-review pr-stack sheet-fields skill-use">
            {error && <p role="alert">{error}</p>}
            {firstFormer ? (
              <div className="pr-box pr-stack">
                <b>{firstFormer.label}</b>
                <small>Former Combatant · Initiative {firstFormer.initiative}</small>
                {firstFormer.kind === 'effect' ? (
                  <span>{firstFormer.scheduled.name} · {firstFormer.cumulative && 'Cumulative '}
                    {firstFormer.scheduled.effect.name} {firstFormer.scheduled.effect.current}</span>
                ) : <>
                  <span>{[paid?.paymentReceipt, paid?.rollMode, paid?.combat?.damage,
                    paid?.combat?.total != null && 'Skill Total '+paid.combat.total].filter(Boolean).join(' · ')}</span>
                  {roll && <span>D100 {roll.raw}{roll.raw !== roll.die && ' → '+roll.die} · {Math.abs(roll.degrees)} {roll.degrees < 0 ? 'DoF' : 'DoS'}
                    {roll.choice && ' · '+roll.choice}{roll.receipt && ' · '+roll.receipt}</span>}
                  <span>{targets?.active.join(', ') ||
                    (firstFormer.use.removal?.delay?.deferred || firstFormer.use.combat?.delay?.deferred
                      ? 'Choose targets on resolution' : 'No remaining targets')}</span>
                  {!!targets?.unavailable.length && <small>Unavailable · {targets.unavailable.join(', ')}</small>}
                  {!!(firstFormer.use.combat?.history.length || firstFormer.use.removal?.history.length) &&
                    <details><summary>Already Resolved</summary>
                      {[...firstFormer.use.combat?.history ?? [], ...firstFormer.use.removal?.history ?? []]
                        .map((line,i)=><small key={i}>{line}</small>)}
                    </details>}
                  <small>{[...(firstFormer.use.combat?.tags ?? []), firstFormer.use.removal?.label].filter(Boolean).join(' · ')}</small>
                  <small>Resolve the original roll with the GM.</small>
                </>}
                {advance ? <button className="primary-button" disabled={busy} onClick={() => submit(firstFormer.key,targets ? {recipients:targets.ids} : {})}>
                  {firstFormer.kind === 'skill' ? 'Record Resolution' : applicable ? 'Apply' : 'Target Unavailable · Clear'}
                </button> : <small>Awaiting GM</small>}
              </div>
            ) : closing ? (
              <>
                <div>
                  Each Skill can be used once for <b>0 AP</b>. Target yourself or an ally.
                </div>
                {groups
                  .filter((g) => g.rows.length)
                  .map(({ a, rows }) => (
                    <div className="pr-box" key={a.id}>
                      <div className="pr-pair">
                        <b>{a.name}</b>
                        <small>{rows.filter(pendingDeployment).length} Pending</small>
                      </div>
                      {rows.map((s) => {
                        const id = a.id + s.key,
                          confirm = override === id
                        return (
                          <div className="pr-pair" key={id}>
                            <b>
                              {s.owner && s.owner.name + ' · '}
                              {s.skill.name}
                            </b>
                            {s.available || s.pending.length ? (
                              <span className="pr-controls">
                                {s.available && confirm && (
                                  <button className="secondary-button" onClick={() => ask('')}>
                                    Cancel
                                  </button>
                                )}
                                {s.available && (
                                  <button
                                    className="secondary-button"
                                    disabled={busy}
                                    onClick={() => {
                                      if (!owned(a) && !confirm) return ask(id)
                                      void send({ ...command(a), action: 'pass', key: s.key })
                                        .then(() => ask(''))
                                        .catch(report)
                                    }}
                                  >
                                    {confirm ? 'Pass for ' + a.name + '?' : owned(a) ? 'Pass' : 'Review'}
                                  </button>
                                )}
                                {(!s.available || owned(a)) && use(a, s)}
                              </span>
                            ) : (
                              <small className="pr-good">✓ {s.passed ? 'Passed' : 'Used'}</small>
                            )}
                          </div>
                        )
                      })}
                    </div>
                  ))}
              </>
            ) : (
              <>
                {compel.map((g) => (
                  <div className="pr-box" key={g.task}>
                    <b>{g.label}</b>
                    <small>Spend at least 1 AP to fulfill this compulsion.</small>
                    {!start && advance && (
                      <button
                        className="secondary-button"
                        onClick={() =>
                          mark(
                            fulfilled.includes(g.task) ? fulfilled.filter((t) => t !== g.task) : [...fulfilled, g.task],
                          )
                        }
                      >
                        {fulfilled.includes(g.task) ? '✓ Fulfilled' : 'Mark Fulfilled'}
                      </button>
                    )}
                  </div>
                ))}
                {(start ? early : late).map((s) => (
                  <div className="pr-pair pr-box" key={s.key}>
                    Delayed Skill · {s.skill.name}
                    {use(actor, s)}
                  </div>
                ))}
                {event?.to && event.success===undefined && <small>Complete Move in the Combat Tracker.</small>}
                {start ? (
                  <>
                    {event&&event.success===undefined&&!event.to?<div className="pr-pair pr-box">
                      <b>{event.label} · {event.roll?.deg??event.magnitude} DoS</b>
                      {changed ? <div>{changed} Resolve at the table · Awaiting GM Choice
                        {advance && [true,false].map(success=><button className="secondary-button" key={String(success)}
                          disabled={busy||held} onClick={()=>void send({...command(actor),action:'adjudicate',event:event.id,success}).catch(report)}>
                          {success?'Record Success':'Record Failure'}</button>)}</div> :
                        <button className="primary-button" disabled={busy||held} onClick={()=>submit(event.key)}>Resolve</button>}
                    </div>:<>
                    {rolls.map((row) => (
                      <TurnRoll
                        key={row.key}
                        row={row}
                        actor={actor}
                        busy={busy}
                        submit={(fields) => submit(row.key, fields)}
                      />
                    ))}
                    {delayed.map((d) => (
                      <div className="pr-pair pr-effect" key={d.id}>
                        <b>
                          {d.name} · {d.effect.name} {d.effect.current}
                        </b>
                        <button className="secondary-button" disabled={busy} onClick={() => submit(d.id)}>
                          {actors.some((a) => a.id === d.target.split('/')[0]) ? 'Apply' : 'Target Unavailable · Clear'}
                        </button>
                      </div>
                    ))}
                    {effects.map((g) => (
                      <div className="pr-pair pr-effect" key={g.task}>
                        <b>{g.label}</b>
                        <span className="pr-controls">
                          <small>{g.magnitude} DoS</small>
                          <button className="secondary-button" disabled={busy} onClick={() => submit(g.task)}>
                            Apply
                          </button>
                        </span>
                      </div>
                    ))}
                    </>}
                    {!!actor.review?.automatic?.length && <details className="pr-box"><summary>Automatic Refresh · {actor.review.automatic.length}</summary>{actor.review.automatic.map((line, i) => (
                      <div key={i}><small>✓ {line}</small></div>
                    ))}</details>}
                  </>
                ) : (
                  <>
                    {ap !== undefined && (
                      <div className="pr-box">
                        <div className="pr-pair">
                          <b>Action Points</b>
                          <strong>
                            {play.root.ap} → {ap}
                          </strong>
                        </div>
                        <div className="pr-pair">
                          <small>Threshold {ap}</small>
                          <small>−{play.root.ap! - ap} AP</small>
                        </div>
                      </div>
                    )}
                    {disable.map((g) => (
                      <div className="pr-pair pr-soft" key={g.task}>
                        {g.label}
                        <strong>
                          {g.magnitude} → {g.after}
                        </strong>
                      </div>
                    ))}
                    {!!pending.length && (
                      <>
                        <div className="pr-pair">
                          {count} Unresolved Skill Use{count === 1 ? '' : 's'}
                          <button className="secondary-button" onClick={() => inspect(!review)}>
                            Review
                          </button>
                        </div>
                        {review &&
                          pending.map((s) => (
                            <div className="pr-pair" key={s.key}>
                              {s.skill.name}
                              {use(actor, s)}
                            </div>
                          ))}
                      </>
                    )}
                  </>
                )}
              </>
            )}
            <div className="pr-stack pr-footer">
              <small>
                {firstFormer ? 'Resolve before the next turn.' : closing
                  ? 'Finish or pass each use before the next round.'
                  : start
                    ? rolls.some((r) => r.recovery && !r.owner)
                      ? 'Resolve Health before Stamina.'
                      : effects.length
                        ? 'Resolve in any order.'
                        : 'Threshold ' + (combatThresholds(sheet, play.root).ap ?? '—')
                    : !advance
                      ? 'Only the host can advance the turn.'
                      : late.length
                        ? 'Resolve the delayed Skill before advancing.'
                        : next
                          ? 'Next Turn · ' + actors.find((a) => a.id === next)?.name
                          : 'End of Round'}
              </small>
              <div className="pr-controls">
                <button className="secondary-button" onClick={close}>
                  {start ? 'Later' : closing || !advance ? 'Close' : 'Cancel'}
                </button>
                {!start && !closing && advance && (
                  <button className="primary-button" disabled={busy || !!late.length || held || !!event && event.success===undefined} onClick={finish}>
                    End Turn
                  </button>
                )}
              </div>
            </div>
          </section>
        </SheetDialog>
      )}
    </>
  )
}
