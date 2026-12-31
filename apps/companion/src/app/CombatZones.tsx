import { useState, useContext } from 'react'
import { entityPlay } from '@mutts/core/domain/play'
import { combatZones as zones, independentRules, summonPlan } from '@mutts/core/library/combat-zones'
import { summonFlawChanges } from '@mutts/core/library/play-flaws'
import { SheetDialog } from './SheetDialog'
import { SheetIcon } from './SheetIcon'
import { SheetThumbnail } from './SheetThumbnail'
import { SharedCombat } from '../shared/context'
import { type Order, type OrderActor } from '../shared/model'
import { openingTasks, type TaskCommand } from '../shared/turn-review'
import { availableTarget } from '../library/combat-targets'
import { child, position, preview, side } from '../shared/movement'
import type { EnvironmentalZone } from '../library/environment'
import './combat-zones.css'

const Pin = () => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    width="16"
    height="16"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <path d="M20 10c0 6-8 12-8 12S4 16 4 10a8 8 0 1 1 16 0Z" />
    <circle cx="12" cy="10" r="2.6" />
  </svg>
)
const Fire = () => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    width="15"
    height="15"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinejoin="round"
  >
    <path d="M12 22a8 8 0 0 1-8-8c0-3 2-6 4-8 0 3 2 4 2 4s4-4 3-9c4 3 7 8 7 13a8 8 0 0 1-8 8Z" />
  </svg>
)

type Send = (cmd: TaskCommand) => Promise<void>
export type ZoneProps = {
  actor: OrderActor
  round: number
  turn: string | null
  busy: boolean
  send?: Send
  areas: EnvironmentalZone[]
}
function command(a: OrderActor, round: number) {
  return { type: 'turn-task' as const, id: a.id, revision: a.revision, round }
}
function restrictions(a: OrderActor, id?: string) {
  const s = child(a, id)
  return s ? independentRules(s) : undefined
}
export function Destinations({
  from,
  to,
  legal,
  choose,
}: {
  from?: number
  to?: number
  legal: (n: number) => unknown
  choose: (n: number) => void
}) {
  return (
    <>
      <div className="zo-line">
        <b>Destination</b>
        {from && <small>Current Zone {from}</small>}
      </div>
      <div className="zo-dests">
        {zones.map((n) => (
          <button
            key={n}
            aria-label={'Destination ' + n}
            className={(to === n ? 'primary-button' : 'secondary-button') + (from === n ? ' orig' : '')}
            aria-pressed={to === n}
            disabled={!legal(n)}
            onClick={() => choose(n)}
          >
            {n}
          </button>
        ))}
      </div>
    </>
  )
}
export function ZoneChange({
  from,
  plan,
  areas,
}: {
  from: number
  plan: { end: number; prevented: number; bane?: { magnitude: number } }
  areas: EnvironmentalZone[]
}) {
  return (
    <div className="zo-cost">
      {plan.bane && plan.prevented > 0 && (
        <>
          <div className="zo-line">
            <b>Immobile</b>
            <strong>
              {plan.bane.magnitude} → {plan.bane.magnitude - plan.prevented}
            </strong>
          </div>
          <small>
            {plan.prevented} {plan.prevented === 1 ? 'Zone' : 'Zones'} of movement prevented
          </small>
        </>
      )}
      <div className="zo-line">
        <b>Combat Zone</b>
        <strong>
          {from} → {plan.end}
        </strong>
      </div>
      {areas
        .filter((z) => z.active && z.coverage.includes(from!) !== z.coverage.includes(plan.end))
        .map((z) => (
          <div key={z.id} className="zo-warn">
            <Fire />
            {z.coverage.includes(plan.end) ? 'Enter' : 'Leave'} {z.name}
          </div>
        ))}
    </div>
  )
}
function MovePrompt({
  actor,
  round,
  turn,
  send,
  busy,
  areas,
  owner,
  initial,
  close,
}: ZoneProps & { owner?: string; initial?: number; close: () => void }) {
  const [dest, choose] = useState(initial)
  const [preferSummon, toggle] = useState(false)
  const [error, fail] = useState('')
  const from = position(actor, owner)
  const independent = child(actor, owner)
  const rules = restrictions(actor, owner)
  const removed = actor.review?.children?.[owner ?? ''] === null || !!(rules?.summon && !availableTarget(actor,owner))
  const ready = !!send && actor.id === turn && round > 1 && !busy
  const canMove = ready && !openingTasks(actor,round) && !rules?.fixed && !removed
  const canRedeploy = ready && !removed && !!rules?.summon && rules.detached && !openingTasks(actor, round)
  const adjacent = (n: number) => !!from && Math.abs(from - n) === 1
  const legal = (n: number) => removed ? rules?.detached || n === actor.position
    : n !== from && (canRedeploy || (canMove && adjacent(n)))
  const to = removed && !rules?.detached ? actor.position : dest
  const both = canRedeploy && canMove && !!to && adjacent(to)
  const redeploy = canRedeploy && (rules.fixed || (!!to && (!adjacent(to) || preferSummon)))
  const action = removed ? 'Summon' : redeploy ? 'Redeploy' : 'Move'
  let plan: ReturnType<typeof preview> | undefined
  let payment: ReturnType<typeof summonPlan> | undefined
  let problem = ''
  try {
    if ((removed || redeploy) && independent) payment = summonPlan(independent, actor.play!)
    else if (to && canMove) plan = preview(actor, owner, to)
  } catch (e) {
    problem = (e as Error).message
  }
  const retained = payment && owner ? entityPlay(actor.play!,owner).ap ?? 0 : 0
  const grant = payment && owner && actor.review?.round===round && (rules?.revive || !entityPlay(actor.play!,owner).defeated)
    ? actor.review.autonomousDue?.find(row=>row.id===owner)?.ap ?? 0 : 0
  const flaws = payment && independent ? summonFlawChanges(actor.sheet!,actor.play!.root,independent) : []
  async function commit(remove = false) {
    if (!send || !ready) return
    try {
      const base = command(actor, round)
      if (owner && (remove || removed)) await send({ ...base, action: 'summon', owner, to: remove ? null : to! })
      else if (owner && redeploy && payment && to) await send({ ...base, action:'redeploy', owner, to })
      else if (to && plan) await send({ ...base, action: 'move', owner, to })
      else return
      close()
    } catch (e) {
      fail((e as Error).message)
    }
  }
  return (
    <SheetDialog
      title={rules?.fixed && !canRedeploy && !removed ? 'Unsummon' : action}
      caption={(independent?.name ?? actor.name) + ' · Round ' + round}
      busy={busy}
      onClose={close}
    >
      <div className="zo-content">
        {rules?.fixed && !removed && !canRedeploy ? (
          <b>{rules.anchored ? 'Anchored · Follows ' + actor.name : 'Stationary · Cannot move'}</b>
        ) : (
          <Destinations from={from} to={to} legal={legal} choose={n => { choose(n); fail('') }} />
        )}
        {both && (
          <div className="zo-method">
            <button className="secondary-button" aria-pressed={!redeploy} onClick={() => { toggle(false); fail('') }}>Ordinary Move</button>
            <button className="secondary-button" aria-pressed={redeploy} onClick={() => { toggle(true); fail('') }}>Redeploy Summon</button>
          </div>
        )}
        {canRedeploy && !to && <small>{rules.fixed ? 'Stationary · Redeploy only' : 'Move one Zone or redeploy to any other Zone.'}</small>}
        {redeploy && from && !!to && <ZoneChange from={from} plan={{end:to,prevented:0}} areas={areas} />}
        {payment && rules && (
          <div className="zo-cost">
            <b>{payment.restrictions.join(' · ') || 'Free Action'}</b>
            {payment.costs.map((text,i) => <span key={i}>{text}</span>)}
            {retained>0 && <span>Retained AP · {retained}</span>}
            {grant>0 && <span>Autonomous · +{grant} AP → {retained+grant} AP</span>}
            {rules.revive && <span>Revive · Damage {entityPlay(actor.play!, owner).damage} → 0</span>}
            {flaws.map(row => <span key={row.id}>{row.name} · {row.before} → {row.after}</span>)}
          </div>
        )}
        {plan && (
          <>
            <ZoneChange from={from!} plan={plan} areas={areas} />
            <div className="zo-line zo-total">
              <b>{plan.pool === 'own' ? 'Autonomous AP' : 'Action Points'}</b>
              <strong>
                {plan.points} → {plan.points - 1}
              </strong>
            </div>
          </>
        )}
        {(error || problem) && <small role="alert">{error || problem}</small>}
      </div>
      <div className="condition-actions zo-buttons">
        {owner && rules?.summon && !removed && (
          <button className="secondary-button" disabled={!ready} onClick={() => commit(true)}>
            Unsummon
          </button>
        )}
        <button className="secondary-button" onClick={close}>
          Cancel
        </button>
        {(!rules?.fixed || removed || canRedeploy) && (
          <button
            disabled={!ready || (!plan && !payment) || !to || !legal(to)}
            className="primary-button"
            onClick={() => commit()}
          >
            {action}
          </button>
        )}
      </div>
    </SheetDialog>
  )
}
function committed(actor: OrderActor) {
  const event = actor.review?.reactionTask
  return !!event && event.success === undefined
}
export function ZoneButton(props: ZoneProps) {
  const [open, set] = useState(false)
  const { actor, turn, round, send, busy } = props
  const enabled = !committed(actor) && !openingTasks(actor,round) && !!send && turn === actor.id && round > 1 && !!actor.position && availableTarget(actor)
  return (
    <div className="combat-position new-zone">
      Zone
      <button
        className="zo-place"
        aria-label={'Move ' + actor.name}
        disabled={!enabled || busy}
        onClick={() => set(true)}
      >
        <Pin />
        <strong>{actor.position ?? '—'}</strong>
        {enabled && <SheetIcon name="Chevron" />}
      </button>
      {open && <MovePrompt {...props} close={() => set(false)} />}
    </div>
  )
}
export function CombatZones({
  actors,
  round,
  turn,
  busy,
  send,
  areas,
}: Order & { busy: boolean; send?: Send; areas: EnvironmentalZone[] }) {
  const shared = useContext(SharedCombat)
  const [opened, expand] = useState(true),
    [sel, pick] = useState(''),
    [dest, go] = useState<number>(),
    [manage, edit] = useState(false)
  const [error, fail] = useState('')
  const team = actors.flatMap((actor) => {
    const mine = send ?? (shared?.view.owned.includes(actor.id) ? shared.send : undefined)
    const ids = [undefined, ...actor.sheet!.skills.filter((s) => s.function === 'Independent').map((s) => s.id)]
    return ids.flatMap((owner) => {
      const s = child(actor, owner)
      const rules = restrictions(actor, owner)
      const removed = !!rules?.summon && !availableTarget(actor,owner)
      if (
        !availableTarget(actor) ||
        (!removed && !availableTarget(actor, owner)) ||
        (owner && !actor.review?.children)
      )
        return []
      return [
        {
          key: actor.id + '/' + (owner ?? ''),
          actor,
          owner,
          removed,
          locked: removed && !rules?.revive && !!actor.play && !!entityPlay(actor.play, owner).recoveryLocked,
          zone: removed ? undefined : position(actor, owner),
          name: s?.name ?? actor.name,
          art: s?.entity?.art ?? (!s ? actor.sheet?.art : undefined),
          rules,
          enemy: side(actor) === 'Enemy',
          mine,
          editable: !committed(actor) && (removed || !openingTasks(actor,round)) && !!mine && round > 1 && actor.id === turn && !busy && (!rules?.fixed || rules.summon),
        },
      ]
    })
  })
  const selected = team.find((a) => a.key === sel && a.editable && !a.locked)
  const close = () => {
    pick('')
    go(undefined)
  }
  function choose(a: (typeof team)[number]) {
    if (selected && selected.zone !== a.zone && a.zone) {
      go(a.zone)
      return
    }
    if (!a.editable) return
    if (sel === a.key) return close()
    pick(a.key)
    if (a.removed || a.rules?.summon) go(0)
  }
  const current = team.find((a) => a.actor.id === turn && !a.owner)
  const visible = areas.filter((a) => a.active && a.coverage.length)
  if (!actors.length) return null
  return (
    <div className="overview">
      <div className="zo-title">
        {turn ? (
          <button
            aria-expanded={opened}
            className="zo-toggle"
            onClick={() => {
              expand(!opened)
              close()
            }}
          >
            <SheetIcon name="Chevron" />
            Combat Zones
          </button>
        ) : (
          <b>Combat Sides</b>
        )}
        {selected ? (
          <button className="zo-stop" onClick={close}>
            Cancel
          </button>
        ) : (
          <button className="zo-key" disabled={!send} aria-label="Combat Sides" onClick={() => edit(true)}>
            <span>
              <i />
              Ally
            </span>
            <span>
              <i />
              Opponent
            </span>
            {send && <SheetIcon name="Build" />}
          </button>
        )}
      </div>
      {turn && opened && (
        <>
          {selected && (
            <div className="zo-ask">
              Choose a destination for <b>{selected.name}</b>
            </div>
          )}
          <div className="zo-grid">
            {zones.map((n) => {
              const occupants = team.filter((x) => x.zone === n)
              const choosing = !!selected?.zone && Math.abs(selected.zone - n) === 1
              return (
                <div
                  className={'zo-cell' + (n === current?.zone ? ' here' : '') + (choosing ? ' pick' : '')}
                  key={n}
                >
                  <button className="zo-head" onClick={() => go(n)} disabled={!choosing} aria-label={'Zone ' + n}>
                    <span>Zone </span>
                    {n}
                  </button>
                  <div
                    className="zo-people"
                    onClick={(e) => {
                      if (e.target === e.currentTarget && choosing) go(n)
                    }}
                  >
                    {occupants.map((a) => (
                      <button
                        className={
                          'zo-unit' +
                          (a.enemy ? ' foe' : '') +
                          (a === current ? ' turn' : '') +
                          (sel === a.key ? ' chosen' : '')
                        }
                        key={a.key}
                        onClick={() => choose(a)}
                        aria-label={a.name + ', ' + (a.enemy ? 'opponent' : 'ally') + ', Zone ' + n}
                        title={a.name}
                        disabled={!choosing && !a.editable}
                      >
                        <span className="zo-face">
                          <SheetThumbnail name={a.name} art={a.art} />
                          <i />
                        </span>
                        <span className="zo-name">{a.name}</span>
                      </button>
                    ))}
                    {!occupants.length && (
                      <button
                        disabled={!choosing}
                        className="zo-empty"
                        onClick={() => go(n)}
                        aria-label={'Empty Zone ' + n}
                      >
                        {choosing ? <SheetIcon name="Transfer" /> : '—'}
                      </button>
                    )}
                  </div>
                </div>
              )
            })}
            {visible.map((z, i) =>
              zones
                .filter((n) => z.coverage.includes(n) && !z.coverage.includes(n - 1))
                .map((n) => (
                  <div
                    key={z.id + n}
                    title={z.name}
                    className="zo-hazard"
                    style={{
                      gridColumn: n + '/' + (zones.find((e) => e > n && !z.coverage.includes(e)) ?? 6),
                      gridRow: i + 2,
                    }}
                  >
                    <Fire />
                    <span>{z.name}</span>
                  </div>
                )),
            )}
          </div>
          {team
            .filter((a) => a.removed && a.editable)
            .map((a) => (
              <button className="zo-stop" key={a.key} disabled={a.locked} onClick={() => choose(a)}>
                Summon {a.name}{a.locked && ' · Recovery locked until combat ends'}
              </button>
            ))}
        </>
      )}
      {selected && dest !== undefined && (
        <MovePrompt
          actor={selected.actor}
          owner={selected.owner}
          round={round}
          turn={turn}
          busy={busy}
          send={selected.mine}
          initial={dest || undefined}
          areas={areas}
          close={close}
        />
      )}
      {manage && send && (
        <SheetDialog title="Combat Sides" onClose={() => edit(false)} busy={busy}>
          {actors.map((a) => (
            <div className="zo-line" key={a.id}>
              {a.name}
              <select
                aria-label={'Side for ' + a.name}
                value={side(a)}
                disabled={busy}
                onChange={(e) =>
                  send({
                    ...command(a, round),
                    action: 'side',
                    side: e.target.value === 'Enemy' ? 'Enemy' : 'Character',
                  }).catch((e) => fail(e.message))
                }
              >
                <option value="Character">Ally</option>
                <option value="Enemy">Opponent</option>
              </select>
            </div>
          ))}
          {error && <small role="alert">{error}</small>}
        </SheetDialog>
      )}
    </div>
  )
}
