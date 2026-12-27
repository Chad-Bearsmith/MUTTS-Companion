import { entityPlay } from '@mutts/core/domain/play'
import { SheetIcon } from './SheetIcon'
import { useContext, useState } from 'react'
import type { OrderActor } from '../shared/model'
import { SharedCombat } from '../shared/context'
import { responses, reactionMode } from '../shared/responses'
import { skillsFor, type TaskCommand } from '../shared/turn-review'
import type { Edit } from './TurnReview'
import { SheetDialog } from './SheetDialog'
import { SkillUse } from './SkillUse'

export function Reactions({
  actors,
  round,
  edit,
  send,
  only,
  scope,
  trigger,
  shortcut,
}: {
  shortcut?: string
  trigger?: string
  scope?: string
  actors: OrderActor[]
  round: number
  edit?: Edit
  send?: (cmd: TaskCommand) => Promise<void>
  only?: string
}) {
  const shared = useContext(SharedCombat)
  const [picked, pick] = useState<ReturnType<typeof responses>>([])
  const open = picked[0]?.key ?? ''
  const show = (key: string) => pick(active.filter((r) => r.key === key))
  const mode = reactionMode(actors)
  const turn = useContext(TrackedTurn)
  edit ??= turn?.edit
  const command = send ?? shared?.send ?? turn?.send
  const owned = (a: string) => !shared || shared.view.owned.includes(a)
  const choices = responses(actors, round, trigger, shortcut ?? only).filter(
    (r) =>
      (!only || (only === r.actor.id && scope === (r.row.owner?.id ?? ''))) && (owned(r.actor.id) || shared?.view.gm),
  )
  const first = actors[0]
  const active = choices
    .filter((r) => (!r.passed || r.automatic) && !r.actor.review?.gmRoll)
    .sort((a, b) => Number(!!a.blocked) - Number(!!b.blocked) || Number(b.automatic) - Number(a.automatic))
  const groups = [...new Set(active.map((r) => r.key))]
  // Keep the mounted SkillUse while a paid child resolves. Never offer a stale row again.
  const current = active.filter((r) => r.key === open)
  const committed = picked.flatMap((r) => {
    const actor = actors.find((a) => a.id === r.actor.id)
    if (!actor?.play || current.some((c) => c.self === r.self && c.row.key === r.row.key)) return []
    return entityPlay(actor.play, r.row.owner?.id).skillUses?.some(
      (u) =>
        u.id === r.row.skill.id && u.triggerId === r.event.id && !u.result && !u.combat?.delay && !u.removal?.delay,
    )
      ? [{ ...r, actor }]
      : []
  })
  const rows = [...current, ...committed]
  const tracker = !shortcut && !only && !trigger
  const host = !shortcut && !only && !trigger && send && first
  const passableActors = actors.filter(
    (a) =>
      current.some((r) => r.actor.id === a.id && !r.automatic) &&
      !current.some((r) => r.actor.id === a.id && r.automatic && !r.blocked),
  )
  async function pass(ids: OrderActor[]) {
    const [actor, ...rest] = ids
    if (!actor || !command) return
    const others = ids.filter((a) => !owned(a.id))
    if (others.length && !window.confirm('Pass for ' + others.map((a) => a.name).join(', ') + '?')) return
    await command({
      type: 'turn-task',
      action: 'reaction-pass',
      id: actor.id,
      revision: actor.revision,
      round,
      key: open,
      others: rest.map((a) => a.id),
    })
    show('')
  }
  return (
    <>
      {!shortcut &&
        actors.map((a) => {
          const request = a.review?.gmRoll
          if (
            !request ||
            !shared ||
            (!owned(a.id) && !shared.view.gm) ||
            (trigger && trigger !== request.command.triggerId) ||
            (only && only !== a.id)
          )
            return null
          return (
            <div key={a.id} className="panel zo-line" role="status">
              <strong>
                Awaiting GM Choice · {a.name} · {request.name}
              </strong>
              <span>
                D100 {request.command.entry?.raw} · {Math.abs(request.degrees)} {request.degrees < 0 ? 'DoF' : 'DoS'}
              </span>
              {shared.view.gm &&
                [...request.options, ''].map((choice) => (
                  <button
                    type="button"
                    className="secondary-button"
                    key={choice}
                    onClick={() =>
                      void shared.send({ type: 'gm-critical', id: a.id, useId: request.command.useId!, choice })
                    }
                  >
                    {choice || 'Return Roll'}
                  </button>
                ))}
            </div>
          )
        })}
      {tracker &&
        actors
          .filter((a) => owned(a.id) || shared?.view.gm)
          .map((a) =>
            skillsFor(a).map((row) => {
              const pending = row.pending.filter((u) => u.triggerId && !u.combat?.delay && !u.removal?.delay)
              if (!pending.length) return null
              return (
                <div className="panel zo-line" key={a.id + row.key}>
                  <strong>
                    {a.name} · {row.skill.name} · Pending Reaction
                  </strong>
                  <SkillUse
                    review="pending"
                    character={a}
                    play={a.play!}
                    skill={row.skill}
                    total={row.total}
                    owner={row.owner}
                    inTracker
                    liveRoster={actors}
                    reactionEdit={edit}
                    eventRound={round}
                    onChange={
                      edit
                        ? edit(a, row.owner?.id)
                        : (change) => shared!.send({ type: 'play', id: a.id, play: change(a.play!) })
                    }
                  />
                </div>
              )
            }),
          )}
      {host &&
        actors.some((a) => a.sheet?.skills.some((s) => s.function === 'Reaction' || s.function === 'Independent')) && (
          <div className="zo-line">
            <b>Reactions</b>
            <select
              aria-label="Reaction Mode"
              style={{ width: 'auto' }}
              value={mode}
              onChange={(e) =>
                void send({
                  type: 'turn-task',
                  action: 'reaction-mode',
                  id: first.id,
                  revision: first.revision,
                  round,
                  mode: e.target.value as typeof mode,
                })
              }
            >
              {['Assisted', 'Guided', 'Manual'].map((m) => (
                <option key={m}>{m}</option>
              ))}
            </select>
          </div>
        )}
      {shortcut && groups.length > 1 && (
        <button
          type="button"
          className="secondary-button"
          aria-label={'Reactions · ' + active.length}
          onClick={() => pick(active)}
        >
          <SheetIcon name="Die" />
          {active.length}
        </button>
      )}
      {(!shortcut || groups.length === 1) &&
        groups.map((key) => {
          const options = active.filter((o) => o.key === key)
          const { event, stage } = options[0]
          const usable = options.filter((r) => !r.blocked)
          const mandatory = options.some((r) => r.automatic && !r.blocked)
          if (shortcut)
            return (
              <button
                type="button"
                key={key}
                className="secondary-button"
                title={event.label}
                aria-label={'React · ' + options.length}
                onClick={() => show(key)}
              >
                <SheetIcon name="Die" />
                {options.length}
              </button>
            )
          return (
            <div className="panel zo-line" key={key}>
              <div>
                <small>{stage}</small>
                <div>
                  <b>{event.label}</b>
                  {!!usable.length && (mandatory || mode === 'Guided') && (
                    <small>
                      Awaiting ·{' '}
                      {[
                        ...new Set(
                          options
                            .filter((r) => !r.blocked && (mode === 'Guided' || r.automatic))
                            .map(
                              (r) => r.actor.name + (shared?.offline?.includes(r.actor.id) ? ' (Disconnected)' : ''),
                            ),
                        ),
                      ].join(', ')}
                    </small>
                  )}
                </div>
              </div>
              <button type="button" className="primary-button" onClick={() => show(key)}>
                {!usable.length ? 'Unavailable' : mandatory ? 'Automatic Reaction' : 'React'} ·{' '}
                {usable.length || options.length}
              </button>
            </div>
          )
        })}
      {open && groups.length > 0 && picked.some((r) => r.key !== open) && (
        <SheetDialog title="Reactions" caption="Choose Event" busy={false} onClose={() => show('')}>
          {groups.map((k) => (
            <button key={k} className="secondary-button" onClick={() => show(k)}>
              {active.find((r) => r.key === k)?.event.label}
            </button>
          ))}
        </SheetDialog>
      )}
      {open && rows.length > 0 && picked.every((r) => r.key === open) && (
        <SheetDialog
          title="Reactions"
          caption={rows[0]?.event.label ?? 'Trigger event'}
          onClose={() => show('')}
          busy={false}
        >
          {command && passableActors.length > 1 && (
            <button className="secondary-button" onClick={() => void pass(passableActors)}>
              Pass All
            </button>
          )}
          {actors.map((a) => {
            const options = rows.filter((r) => r.actor.id === a.id)
            if (!options.length) return null
            const passable = command && passableActors.includes(a)
            return (
              <section className="sheet-fields" key={a.id}>
                <div className="zo-line">
                  <strong>
                    {a.name}
                    {shared?.offline?.includes(a.id) ? ' · Disconnected' : ''}
                  </strong>
                  {passable && (
                    <button type="button" className="secondary-button" onClick={() => void pass([a])}>
                      {owned(a.id) ? 'Pass' : 'Pass for ' + a.name}
                    </button>
                  )}
                </div>
                {(owned(a.id) || shared?.view.gm) &&
                  options.map(({ row, event, targets, automatic, blocked, ap }) => (
                    <div className="panel zo-line" key={row.key}>
                      <div>
                        <strong>
                          {row.owner && row.owner.name + ' · '}
                          {row.skill.name}
                        </strong>
                        <div>
                          <small>
                            {blocked ? 'Unavailable · ' : automatic ? 'Automatic · ' : 'Optional · '}Skill Total{' '}
                            {row.total} · {ap ?? 0} AP{blocked ? ' · ' + blocked : ''}
                          </small>
                        </div>
                      </div>
                      {!blocked && !a.review?.gmRoll && (
                        <SkillUse
                          character={a}
                          skill={row.skill}
                          owner={row.owner}
                          total={row.total}
                          play={a.play!}
                          inTracker
                          liveRoster={actors}
                          reactionEdit={edit}
                          eventId={event.id}
                          eventTargets={targets.length === 1 ? targets : []}
                          eventRound={round}
                          onChange={
                            edit
                              ? edit(a, row.owner?.id)
                              : (change) => shared!.send({ type: 'play', id: a.id, play: change(a.play!) })
                          }
                        />
                      )}
                    </div>
                  ))}
              </section>
            )
          })}
        </SheetDialog>
      )}
    </>
  )
}

import { TrackedTurn } from './TrackedTurn'
import type { Transfer } from '../library/transfer'
import type { ChangePlay } from '../storage/characters'

export function SheetReactions({
  actors,
  onChange,
  independent,
}: {
  actors: Transfer['roster']
  onChange: ChangePlay
  independent?: { id: string }
}) {
  const turn = useContext(TrackedTurn)
  if (!turn?.turn || turn.round <= 1) return null
  return (
    <Reactions
      actors={actors.map((a) => ({
        initiative: 0,
        tie: 0,
        surprise: false,
        ...a,
        ...(a.id === turn.actor.id ? turn.actor : {}),
      }))}
      edit={turn.edit ?? (() => onChange)}
      only={turn.actor.id}
      scope={independent?.id ?? ''}
      send={turn.send}
      round={turn.round}
    />
  )
}

import { tableFields, type TableEvent } from '@mutts/core/library/reactions'
import type { Skill } from '@mutts/core/domain/sheet'

export function TableTrigger({
  event,
  skills,
  change,
}: {
  event: TableEvent
  skills: Skill[]
  change: (e: TableEvent) => void
}) {
  return (
    <div className="panel sheet-fields">
      <strong>At the Table</strong>
      {tableFields(event, skills).map(({ key, label, values }) => {
        const update = (value: string) =>
          change({ ...event, [key]: value, ...(key === 'kind' ? { tag: '', initial: '', origin: 'Other' } : {}) })
        return (
          <label key={key}>
            {label}
            {values ? (
              <select value={event[key]} onChange={(e) => update(e.target.value)}>
                {values.map((v) => (
                  <option key={v} value={v}>
                    {v || 'Unknown'}
                  </option>
                ))}
              </select>
            ) : (
              <input value={event[key]} onChange={(e) => update(e.target.value)} />
            )}
          </label>
        )
      })}
      <small>Check range, conditions and individual outcomes at the table. Results stay unlinked.</small>
    </div>
  )
}
