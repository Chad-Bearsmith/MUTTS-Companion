import {taskOutcome} from '@mutts/core/library/reactions'
import {reactionLinks} from '../shared/targets'
import { useState } from 'react'
import { needsCompulsion } from '@mutts/core/library/compulsion'
import {
  currentFormer,
  formerResults,
  formerRecipients,
  formerRules,
  type FormerSkill,
} from '../shared/departed-delays'
import { targetDetails, type Order, type OrderActor } from '../shared/model'
import { heldEvent } from '../shared/responses'
import type { TaskCommand } from '../shared/turn-review'
import type { Picks } from '../library/removal-declaration'
import {useRole} from './useRole'
import {TargetPicker,RoleChoice} from './TargetPicker'
import { RemovalChoices } from './RemovalChoices'

export function FormerSkillReview({
  room,
  actor,
  item,
  busy,
  send,
}: {
  room: Order
  actor: OrderActor
  item: FormerSkill
  busy: boolean
  send?: (cmd: TaskCommand) => Promise<void>
}) {
  const [selected, select] = useState<string[]>([])
  const [picks, pick] = useState<Picks>([])
  const [compulsion, choose] = useState('')
  const [outcomes, record] = useState<Record<string, boolean>>({})
  const [error, report] = useState('')
  const current = currentFormer(room, item)
  const { use, key } = current
  const { roll, combat, removal } = use
  const delay = removal?.delay ?? combat?.delay
  const rules = formerRules(room, item)
  const role=useRole(use.useId,rules,use.reactionTrigger,use.eventTags)
  const rows = [
    ...targetDetails(room.actors),
    ...(room.zones ?? []).filter((z) => rules.reasons.has(z.id)).map((z) => ({ key: z.id, name: z.name })),
  ]
  const possible = rows.some((row) => rules.reasons.get(row.key) === '')
  const impossible = delay?.deferred && !rules.hasEligible && item.fn !== 'Expertise'
  const targets = item.fn==='Expertise' || impossible ? [] : rules.automatic ? rules.expand([]) : selected
  const recipients = formerRecipients(room, current)
  const missing = !impossible && use.options.some(needsCompulsion)
  const held = use.useId && heldEvent(room.actors, room.round, use.useId, room.zones)
  const results = formerResults(room, current).map((r) => ({
    ...r,
    success: !r.missing && (outcomes[r.key] ?? r.success),
  }))
  function submit() {
    if (!send) return
    report('')
    const base = {
      type: 'turn-task' as const,
      id: actor.id,
      round: room.round,
      revision: actor.revision,
      key,
    }
    void send(
      delay
        ? { ...base, action: 'release-former', reactionRole:role.read(targets), targets, picks, compulsion }
        : {
            ...base,
            action: 'complete',
            recipients: recipients.ids,
            failedEffects: results.filter((r) => !r.success).map((r) => r.key),
          },
    ).catch((e) => report(e.message))
  }
  return (
    <div className="pr-box pr-stack">
      <b>{item.label}</b>
      <small>
        Former Combatant · {item.indefinite ? 'Delayed' : 'Initiative ' + item.initiative}
      </small>
      <span>
        {[
          use.paymentReceipt,
          use.rollMode,
          combat?.damage,
          combat?.total != null && 'Skill Total ' + combat.total,
        ]
          .filter(Boolean)
          .join(' · ')}
      </span>
      {roll && (
        <span>
          D100 {roll.raw}
          {roll.raw !== roll.die && ' → ' + roll.die} · {Math.abs(roll.degrees)}{' '}
          {roll.degrees < 0 ? 'DoF' : 'DoS'}
          {roll.choice && ' · ' + roll.choice}
          {roll.receipt && ' · ' + roll.receipt}
        </span>
      )}
      {use.expertise && roll && !held && !delay && <strong>
        {taskOutcome(roll,reactionLinks(room.actors,use,current.source),current.source).degrees} Final DoS
      </strong>}
      {!!(combat?.history.length || removal?.history.length) && (
        <details>
          <summary>Already Resolved</summary>
          {[...(combat?.history ?? []), ...(removal?.history ?? [])].map((line, i) => (
            <small key={i}>{line}</small>
          ))}
        </details>
      )}
      <small>{[...(combat?.tags ?? []), removal?.label].filter(Boolean).join(' · ')}</small>
      {use.options.map(
        (o) =>
          o.catalog?.definitionId === 'condition.bane.compel-x' &&
          o.variable && <strong key={o.id}>Compulsion · {o.variable}</strong>,
      )}
      {item.fn!=='Expertise' && delay?.deferred && send && (
        <>
          {missing && (
            <label>
              Compulsion
              <input value={compulsion} onChange={(e) => choose(e.target.value)} />
            </label>
          )}
          {possible ? (
            <TargetPicker role={role}
              caption={item.label}
              rows={rows}
              rules={rules}
              value={targets}
              busy={busy}
              trigger={use.reactionTrigger}
              change={(ids) => {
                select(ids)
                pick([])
              }}
            />
          ) : (
            <small>No eligible targets.</small>
          )}
          <RoleChoice role={role} ids={targets} nameOf={id=>rows.find(r=>r.key===id)?.name??'Target'} disabled={busy}/>
          {!impossible && removal?.delay && (
            <RemovalChoices
              rule={{ ...removal, targets }}
              mode={removal.delay.mode}
              actors={room.actors}
              zones={room.zones ?? []}
              picks={picks}
              onPick={pick}
            />
          )}
        </>
      )}
      {!!recipients.unavailable.length && <small>Unavailable · {recipients.unavailable.join(', ')}</small>}
      {delay ? (
        <span>{recipients.active.join(', ')}</span>
      ) : (
        <>
          <small>Resolve the original roll with the GM.</small>
          {results.map((r) => (
            <div className="pr-pair" key={r.key}>
              <span>
                {r.name} · {r.missing ? 'Missing condition' : r.final + ' FDoS'}
              </span>
              <select
                aria-label={r.name + ' Outcome'}
                disabled={busy || !send || !!held || r.missing}
                value={r.success ? 'Success' : 'Failure'}
                onChange={(e) => record({ ...outcomes, [r.key]: e.target.value === 'Success' })}
              >
                <option>Success</option>
                <option>Failure</option>
              </select>
            </div>
          ))}
        </>
      )}
      {error && <span role="alert">{error}</span>}
      {!send ? (
        <small>Awaiting GM</small>
      ) : held ? (
        <small>Awaiting Reaction</small>
      ) : (
        <button
          className="primary-button"
          disabled={
            busy ||
            !!(
              delay?.deferred && item.fn!=='Expertise' &&
              ((missing && !compulsion.trim()) || rules.problem(targets, possible))
            )
          }
          onClick={submit}
        >
          {impossible ? 'Record Failure' : delay ? 'Release Skill' : 'Record Resolution'}
        </button>
      )}
    </div>
  )
}
