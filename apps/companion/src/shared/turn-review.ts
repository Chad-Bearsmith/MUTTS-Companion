import { editEntity, entityPlay, type PlayState } from '@mutts/core/domain/play'
import { isEnemy } from '@mutts/core/domain/sheet-type'
import {side,move,summon} from './movement.ts'
import { activate, activationGroups, type ActivationChoice } from '@mutts/core/library/activation'
import { permanentSources } from '@mutts/core/library/automatic-play'
import { linked } from '@mutts/core/library/skill-payment'
import { availableSkills } from '@mutts/core/library/shared-skills'
import { lostRewards } from '@mutts/core/library/rewards'
import { tagVariableValue } from '@mutts/core/library/reference'
import { skillCost } from '@mutts/core/library/build-cost'
import { modifiedTotal, sheetUniversalTotal, skillBase, conditionId } from '@mutts/core/library/skill-totals'
import { deployment, checkPlacement, type Placement } from '../deployment.ts'
import { conditionCatalogKey, coreReference } from '../library/core.ts'
import { conditionGroups } from '../library/condition-groups.ts'
import { availableTarget } from '../library/combat-targets.ts'
import { applyScheduled, damageLimit, turnDamage } from '../library/fdos.ts'
import { reduceSources } from '../library/removal.ts'
import { apGain, evaluateRoll, recordRoll, type RollEntry } from '../library/rolls.ts'
import { applyPlayChange } from '../storage/characters.ts'
import type { OrderActor, Order } from './model.ts'

// Encounter-only state. Never attach turn receipts or placements to a library sheet.
export type Review = {
  arriving?: boolean
  lastMove?: {round:number; owner?:string; revision:number}
  side?: 'Character'|'Enemy'
  children?: Placement['children']
  closing?: boolean
  passed?: string[]
  round?: number
  done?: string[]
  initial?: string[]
  automatic?: string[]
}
export type TaskCommand = { type: 'turn-task'; id: string; revision: number; round: number } & (
  | { action: 'move'; owner?:string; to:number }
  | { action: 'summon'; owner:string; to:number|null }
  | { action: 'side'; side:'Character'|'Enemy' }
  | { action: 'deploy'; choice: ActivationChoice; placement: Placement }
  | { action: 'pass'; key: string }
  | { action: 'complete'; key: string; entry?: RollEntry; difficulty?: number }
)
export type Advance = { type: 'advance'; fulfilled?: string[] }
export function allies(a: OrderActor, b: OrderActor) {
  return side(a)===side(b)
}
// Resolve late participants one at a time without replacing the current turn.
export function arrivalFor(room:Order) {
  if (!room.turn) return
  return room.actors.find(a=>!a.pendingInitiative && !a.play?.root.recoveryLocked &&
    (a.review?.arriving || (room.round>1 && !a.position && !a.review?.children)))
}
export function planFor(room: Order, a: OrderActor) {
  const occupied = room.actors
    .filter((b) => !allies(a, b))
    .flatMap((b) => [b.position, ...Object.values(b.review?.children ?? {})])
    .filter((z): z is number => !!z)
  return deployment(a.sheet!, a.play!, occupied, a.position)
}
function entities(a: OrderActor) {
  return [
    undefined,
    ...(a.sheet?.skills ?? [])
      .filter((s) => s.function === 'Independent')
      .filter((s) => a.review?.children?.[s.id] !== null),
  ]
}
function save(a: OrderActor, change: (p: PlayState) => PlayState, review = a.review) {
  a.play = applyPlayChange(a.play!, a.sheet!, change, true)
  a.review = review
  a.updatedAt = new Date().toISOString()
  a.revision++
}
export function skillsFor(a: OrderActor) {
  if (!a.sheet || !a.play || a.play.root.recoveryLocked) return []
  return entities(a).flatMap((owner) => {
    const state = entityPlay(a.play!, owner?.id)
    const skills = availableSkills(a.sheet!.skills, owner)
    const lost = lostRewards(coreReference, skills, state)
    return skills.flatMap((skill) => {
      const uses = state.skillUses?.filter((u) => u.id === skill.id) ?? []
      const key = JSON.stringify([owner?.id, skill.id])
      const deploy =
        skill.function === 'Action' &&
        linked(skill).some((t) => t.id === 'unique.deployment') &&
        !lost.has(skill.id) &&
        !state.defeated
      const passed = a.review?.passed?.includes(key)
      const spent = uses.some((u) => u.deploymentSpent)
      const pending = uses.filter((u) => !u.result)
      if (!deploy && !pending.length) return []
      const base = skillBase(skill, skillCost(coreReference, skill), a.sheet!, 'display').total
      const total = modifiedTotal(base, skill, state.effects, conditionCatalogKey).total
      return [{ key, skill, owner, total, deploy, passed, spent, available: deploy && !passed && !spent, pending }]
    })
  })
}
export type SkillRow = ReturnType<typeof skillsFor>[number]
export function pendingDeployment(s: SkillRow) {
  return s.available || (s.spent && s.pending.some((u) => u.deploymentSpent && !u.dueWhen))
}
export function outstanding(room: Order) {
  return room.actors.some((a) => skillsFor(a).some(pendingDeployment))
}
export function waitingForDelay(use: import('@mutts/core/domain/play').PaidSkillUse, round?: number, surprise = false) {
  const turns = (use.dueWhen ?? use.removal?.delay?.when ?? use.combat?.delay?.when)?.match(
    /^start of your turn after (\d+) turn/i,
  )
  return !!(turns && round && use.round && round < Math.max(use.round, surprise ? 1 : 2) + Number(turns[1]))
}
export function due(a: OrderActor, round: number, when: 'start' | 'end', last = false) {
  return skillsFor(a).filter((s) =>
    s.pending.some((u) => {
      const delay = (u.dueWhen ?? u.removal?.delay?.when ?? u.combat?.delay?.when)
        ?.trim()
        .toLowerCase()
        .replace(/^beginning /, 'start ')
      if (!delay) return false
      const turns = delay.match(/^start of your turn after (\d+) turn/)
      if (turns) return when === 'start' && !waitingForDelay(u, round, a.surprise)
      if (!delay.startsWith(when + ' of ')) return false
      if (delay.includes('round')) return last && round >= Number(delay.match(/round (\d+)/)?.[1] ?? u.round ?? 1)
      return delay.includes('turn') && round >= (u.round ?? 1) + Number(delay.includes('next'))
    }),
  )
}
function groups(a: OrderActor) {
  return entities(a).flatMap((owner) => {
    const state = entityPlay(a.play!, owner?.id)
    if (state.recoveryLocked) return []
    return conditionGroups(state.effects)
      .filter((g) => g.magnitude)
      .map((g) => ({
        ...g,
        owner,
        kind: conditionId(g.entries[0], conditionCatalogKey)?.split('.').pop(),
        task: JSON.stringify([owner?.id, g.key]),
        label: (owner ? owner.name + ' · ' : '') + g.name,
      }))
  })
}
export function endTasks(a: OrderActor) {
  const active = groups(a)
  const compel = active
    .filter((g) => g.kind === 'compel-x')
    .filter(
      (g) => !active.some((other) => other.owner === g.owner && other.kind === g.kind && other.magnitude > g.magnitude),
    )
  const disable = active
    .filter((g) => g.kind === 'disable-x')
    .flatMap((g) => {
      const effects = entityPlay(a.play!, g.owner?.id).effects
      const next = reduceSources(effects, g.key, 1, permanentSources(a.sheet!, coreReference, g.owner))
      const after = conditionGroups(next).find((x) => x.key === g.key)?.magnitude ?? 0
      return after === g.magnitude ? [] : [{ ...g, after }]
    })
  return { compel, disable }
}
export function finish(a: OrderActor, ap: number | undefined, fulfilled: string[]) {
  const { compel, disable } = endTasks(a)
  const owners = compel.filter((g) => fulfilled.includes(g.task)).map((g) => g.owner?.id)
  if (ap === undefined && !owners.length && !disable.length) return
  const reduce = groups(a).filter(
    (g) => g.kind === 'disable-x' || (g.kind === 'compel-x' && owners.includes(g.owner?.id)),
  )
  save(a, (p) =>
    reduce.reduce(
      (play, g) =>
        editEntity(play, g.owner?.id, (state) => ({
          ...state,
          effects: reduceSources(state.effects, g.key, 1, permanentSources(a.sheet!, coreReference, g.owner)),
        })),
      ap === undefined ? p : { ...p, root: { ...p.root, ap } },
    ),
  )
}
export function releaseControl(room: Pick<Order, 'actors'>, controller: OrderActor) {
  const notes: string[] = []
  for (const a of room.actors) {
    if (!a.play || !a.sheet) continue
    for (const g of groups(a)) {
      if (g.kind !== 'controlled-by-x') continue
      const source = g.entries[0]
      const match = source.target
        ? source.target.split('/')[0] === controller.id
        : source.variable?.toLowerCase() === controller.name.toLowerCase() &&
          room.actors.filter((b) => b.name.toLowerCase() === controller.name.toLowerCase()).length === 1
      if (!match) continue
      save(a, (p) =>
        editEntity(p, g.owner?.id, (s) => ({
          ...s,
          effects: reduceSources(
            s.effects,
            g.key,
            Number.MAX_SAFE_INTEGER,
            permanentSources(a.sheet!, coreReference, g.owner),
          ),
        })),
      )
      notes.push(a.name + ' · ' + g.name + ' ended')
    }
  }
  return notes
}
export function begin(room: Order) {
  const a = room.actors.find((b) => b.id === room.turn)
  if (!a?.sheet || !a.play || room.round < 2 || a.review?.round === room.round) return
  const automatic = releaseControl(room, a)
  save(
    a,
    (p) =>
      entities(a).reduce(
        (play, owner) =>
          editEntity(play, owner?.id, (state) => {
            const tag = owner && linked(owner).find((t) => t.id === 'independent.autonomous-n')?.tag
            const n = tag ? Number(tagVariableValue(tag, 'N')) : 0
            const refresh = n > 0 && Number.isSafeInteger(n) && !state.defeated && state.ap !== null
            if (refresh) automatic.push(owner!.name + ' · Autonomous ' + n + ' · ' + n + ' AP')
            const trackers = state.trackers.map((t) => {
              if (!t.automatic || t.resetTo === undefined || t.scope !== 'Turn' || t.count === t.resetTo) return t
              automatic.push(t.skillName + ' · ' + t.resetTo + ' Free refreshed')
              return { ...t, count: t.resetTo }
            })
            return { ...state, trackers, ap: refresh ? n : state.ap }
          }),
        p,
      ),
    { ...a.review, round: room.round, done: [], automatic, initial: undefined },
  )
  // Conditions applied during the turn wait for the next start boundary.
  const tasks = startTasks(a)
  a.review = { ...a.review, initial: [...tasks.effects.map((g) => g.task), ...tasks.rolls.map((r) => r.key)] }
}
export function startTasks(a: OrderActor) {
  const done = a.review?.done ?? []
  const rolls = entities(a).flatMap((owner) => {
    const state = entityPlay(a.play!, owner?.id)
    const recovery = state.defeated,
      stat = recovery ? ('Health' as const) : ('Stamina' as const)
    const key = JSON.stringify([owner?.id, stat])
    if (
      done.includes(key) ||
      (recovery && a.review?.initial && !a.review.initial.includes(key)) ||
      state.recoveryLocked ||
      (owner && !recovery) ||
      (recovery && !owner && isEnemy(a.sheet!.sheetType))
    )
      return []
    const id = recovery ? 'health' : 'stamina'
    const base = owner
      ? skillBase(owner, skillCost(coreReference, owner), a.sheet!).total
      : sheetUniversalTotal(a.sheet!, id)
    const total = modifiedTotal(
      base,
      { id, universal: true, tags: owner?.tags },
      state.effects,
      conditionCatalogKey,
    ).total
    return total === null ? [] : [{ key, stat, recovery, owner, total, state }]
  })
  const effects = groups(a).filter(
    (g) =>
      (!a.review?.initial || a.review.initial.includes(g.task)) &&
      !done.includes(g.task) &&
      (g.kind === 'recurring-x' || g.kind === 'regenerate'),
  )
  const delayed = entities(a).flatMap((owner) =>
    (entityPlay(a.play!, owner?.id).skillUses ?? []).flatMap((use) =>
      (use.combat?.scheduled ?? [])
        .filter((s) => s.round <= (a.review?.round ?? 0))
        .map((s) => ({ ...s, owner, uid: use.useId, skill: use.id })),
    ),
  )
  return { rolls, effects, delayed }
}
export function complete(room: Order, cmd: TaskCommand) {
  const a = room.actors.find((b) => b.id === cmd.id)
  const current = room.actors.find((b) => b.id === room.turn)
  if(cmd.action==='side'){
    if(!a?.sheet||!a.play||a.revision!==cmd.revision||!['Character','Enemy'].includes(cmd.side))throw new Error('Review the combatant.')
    return save(a,p=>p,{...a.review,side:cmd.side})
  }
  if (!current || !a?.sheet || !a.play || a.revision !== cmd.revision || cmd.round !== room.round)
    throw new Error('Review the current turn.')
  if (cmd.action === 'pass') {
    if (room.round !== 1 || !current.review?.closing || !skillsFor(a).some((s) => s.key === cmd.key && s.available))
      throw new Error('This Skill is no longer pending.')
    return save(a, (p) => p, { ...a.review, passed: [...(a.review?.passed ?? []), cmd.key] })
  }
  const arrival=arrivalFor(room)
  const expected = cmd.action === 'deploy' ? arrival ?? current : current
  if (a !== expected) throw new Error('Review the active combatant.')
  if(cmd.action==='move'||cmd.action==='summon'){
    if(room.round===1||a.play.root.recoveryLocked)throw new Error('Wait for the combatant’s turn.')
    const next=cmd.action==='move'?move(a,cmd.owner,cmd.to):summon(a,cmd.owner,cmd.to)
    if(cmd.action==='move')a.review={...a.review,lastMove:{round:room.round,owner:cmd.owner,revision:a.revision}}
    return save(a,()=>next)
  }
  if (cmd.action === 'deploy') {
    if ((room.round !== 1 && arrival!==a) || a.review?.children) throw new Error('Deployment is already complete.')
    const plan = planFor(room, a),
      children = checkPlacement(plan, cmd.placement)
    save(
      a,
      (p) => {
        let next = activationGroups(a.sheet!, p).length
          ? activate(a.sheet!, p, undefined, { ...cmd.choice, skill: undefined })
          : p
        for (const c of plan.children)
          if (c.revive && children[c.id]) next = editEntity(next, c.id, (s) => ({ ...s, damage: 0, defeated: false }))
        return next
      },
      { ...a.review,arriving:undefined,children },
    )
    a.position = cmd.placement.zone
    return
  }
  if (room.round < 2) throw new Error('Wait for a granted turn.')
  const { rolls, effects, delayed } = startTasks(a)
  const scheduled = delayed.find((s) => s.id === cmd.key)
  if (scheduled) {
    const [id, child] = scheduled.target.split('/')
    const target = room.actors.find((b) => b.id === id)
    if (target && availableTarget(target, child))
      save(target, (p) => editEntity(p, child, (s) => applyScheduled(s, scheduled.effect)))
    save(a, (p) =>
      editEntity(p, scheduled.owner?.id, (s) => ({
        ...s,
        skillUses: s.skillUses?.map((u) =>
          u.id === scheduled.skill && u.useId === scheduled.uid && u.combat
            ? { ...u, combat: { ...u.combat, scheduled: u.combat.scheduled?.filter((row) => row.id !== cmd.key) } }
            : u,
        ),
      })),
    )
    return
  }
  const r = rolls.find((x) => x.key === cmd.key),
    g = effects.find((x) => x.task === cmd.key)
  const done = [...(a.review?.done ?? []), cmd.key]
  save(
    a,
    (p) => {
      if (g)
        return editEntity(p, g.owner?.id, (s) =>
          turnDamage(
            s,
            g.kind === 'regenerate',
            g.entries[0].variable,
            g.magnitude,
            damageLimit({ sheet: a, name: a.name, key: a.id, owner: g.owner }, s),
          ),
        )
      const mod = cmd.difficulty ?? 0
      if (!r || !cmd.entry || cmd.entry.choice || !Number.isSafeInteger(mod))
        throw new Error('Review the current roll.')
      const roll = evaluateRoll(cmd.entry, Math.max(0, r.total + mod), r.state, r.stat)
      const bad = roll.crit && !roll.ok
      const recorded = recordRoll(p, a.sheet!, roll, r.stat, r.owner, !r.recovery && bad ? 'Disadvantage' : undefined)
      return editEntity(recorded.play, r.owner?.id, (s) => {
        if (!r.recovery) return { ...s, ap: (s.ap ?? 0) + apGain(roll) }
        const damage = roll.crit && roll.ok ? Math.max(0, s.damage - roll.deg) : s.damage
        const limit = damageLimit({ sheet: a, name: a.name, key: a.id, owner: r.owner }, s)
        return {
          ...s,
          damage,
          defeated: !(roll.crit && roll.ok && limit !== null && damage < limit),
          ...(bad && { recoveryLocked: true as const }),
        }
      })
    },
    { ...a.review, done },
  )
  if (a.play.root.defeated) releaseControl(room, a)
}
