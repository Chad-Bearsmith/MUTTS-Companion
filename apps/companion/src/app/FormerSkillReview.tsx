import { useState } from 'react'
import { needsCompulsion } from '@mutts/core/library/compulsion'
import { reactionTotals } from '@mutts/core/library/reactions'
import { currentFormer, formerRecipients, formerRules, type FormerSkill } from '../shared/departed-delays'
import { targetDetails, type Order, type OrderActor } from '../shared/model'
import { reactionLinks } from '../shared/targets'
import { heldEvent } from '../shared/responses'
import type { TaskCommand } from '../shared/turn-review'
import type { Picks } from '../library/removal-declaration'
import { TargetPicker } from './TargetPicker'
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
  const { use, source, key } = current
  const { roll, combat, removal } = use
  const delay = removal?.delay ?? combat?.delay
  const rules = formerRules(room, item)
  const rows = [
    ...targetDetails(room.actors),
    ...(room.zones ?? []).filter((z) => rules.reasons.has(z.id)).map((z) => ({ key: z.id, name: z.name })),
  ]
  const possible = rows.some((row) => rules.reasons.get(row.key) === '')
  const targets = rules.automatic ? rules.expand([]) : selected
  const recipients = formerRecipients(room, current)
  const missing = use.options.some(needsCompulsion)
  const held = use.useId && heldEvent(room.actors, room.round, use.useId, room.zones)
  const links = reactionLinks(room.actors, use, source)
  const results = recipients.ids.map((id, i) => {
    const { opposing, support } = reactionTotals(links, id)
    const degrees = roll?.degrees ?? 0
    const final = (roll?.weak && degrees > 0 ? Math.ceil(degrees / 2) : degrees) + support - opposing
    return { id, name: recipients.active[i], final, success: outcomes[id] ?? final >= 0 }
  })
  function submit() {
    if (!send) return
    report('')
    const base = { type: 'turn-task' as const, id: actor.id, round: room.round, revision: actor.revision, key }
    void send(
      delay
        ? { ...base, action: 'release-former', targets, picks, compulsion }
        : {
            ...base,
            action: 'complete',
            recipients: recipients.ids,
            failed: results.filter((r) => !r.success).map((r) => r.id),
          },
    ).catch((e) => report(e.message))
  }
  return (
    <div className="pr-box pr-stack">
      <b>{item.label}</b>
      <small>Former Combatant · {item.indefinite ? 'Delayed Indefinitely' : 'Initiative ' + item.initiative}</small>
      <span>
        {[use.paymentReceipt, use.rollMode, combat?.damage, combat?.total != null && 'Skill Total ' + combat.total]
          .filter(Boolean)
          .join(' · ')}
      </span>
      {roll && (
        <span>
          D100 {roll.raw}
          {roll.raw !== roll.die && ' → ' + roll.die} · {Math.abs(roll.degrees)} {roll.degrees < 0 ? 'DoF' : 'DoS'}
          {roll.choice && ' · ' + roll.choice}
          {roll.receipt && ' · ' + roll.receipt}
        </span>
      )}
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
      {delay?.deferred && send && (
        <>
          {missing && (
            <label>
              Compulsion
              <input value={compulsion} onChange={(e) => choose(e.target.value)} />
            </label>
          )}
          {possible ? (
            <TargetPicker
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
          {removal?.delay && (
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
            <div className="pr-pair" key={r.id}>
              <span>
                {r.name} · {r.final} FDoS
              </span>
              <select
                aria-label={r.name + ' Outcome'}
                disabled={busy || !send || !!held}
                value={r.success ? 'Success' : 'Failure'}
                onChange={(e) => record({ ...outcomes, [r.id]: e.target.value === 'Success' })}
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
              delay?.deferred &&
              ((missing && !compulsion.trim()) || rules.problem(targets, possible && item.fn !== 'Expertise'))
            )
          }
          onClick={submit}
        >
          {delay ? 'Release Skill' : 'Record Resolution'}
        </button>
      )}
    </div>
  )
}
