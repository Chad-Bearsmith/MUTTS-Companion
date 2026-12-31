// Wealth & Rewards → Transferable / Attached To X. Only mutate isolated copies.
import { transferAutonomous } from '../shared/autonomous.ts'
import type { Review } from '../shared/turn-review.ts'
import type { Character } from '@mutts/core/domain/character'
import { emptyPlay, entityPlay } from '@mutts/core/domain/play'
import { isPlayState } from '@mutts/core/domain/play-validation'
import { emptyIndependentBuild, sheetPackLocks } from '@mutts/core/domain/sheet'
import { isCharacterSheet } from '@mutts/core/domain/sheet-validation'
import {
  lostRewards,
  transferPlan,
  prepareDestination,
  transferCounters,
  type AttachmentChoices,
} from '@mutts/core/library/rewards'
import { independentPools } from '@mutts/core/library/skill-trackers'
import { coreReference, resolveCorePlay } from './core.ts'

import { combatZones, independentRules } from '@mutts/core/library/combat-zones'
import { withSummons } from '@mutts/core/library/summon-flaws'
import { availableTarget } from './combat-targets.ts'

export type Holder = Character & { position?: number; sourceId?: string; review?: Review }

// Transferable · use the actual participant's placement, including Detached Skills.
export function transferZone(actor: Holder, id?: string) {
  if (!availableTarget(actor, id)) return
  const child = id && actor.sheet?.skills.find(s => s.id === id)
  const placed = id ? actor.review?.children?.[id] : undefined
  if (child && child.function === 'Independent' && placed === undefined) {
    const rules = independentRules(child)
    if (rules.summon || rules.detached) return
  }
  const zone = placed ?? actor.position
  return zone !== undefined && combatZones.includes(zone) ? zone : undefined
}
export type Options = { owner?: string; target?: string; parent?: boolean; links?: AttachmentChoices; keep?: boolean }
export type Offer = Options & { id: string; to: string; skill: string; recipientPays: boolean }
export type Transfer = {
  roster: Holder[]
  owned?: string[]
  saved?: (id: string) => boolean
  submit: (offer: Offer) => Promise<void>
}
export function holderCopy(row: Holder) {
  if (!row.sheet) throw new Error('Choose a valid sheet.')
  const sheet = structuredClone(row.sheet)
  return { ...row, sheet, play: resolveCorePlay(structuredClone(row.play ?? emptyPlay()), sheet) }
}
type Copy = ReturnType<typeof holderCopy>
export function scope(row: Copy, id?: string) {
  const child = row.sheet.skills.find((s) => s.id === id)
  if (id !== undefined && child?.function !== 'Independent') throw new Error('Independent is unavailable.')
  const owner = child?.function === 'Independent' ? child : undefined
  const build = owner ? (owner.entity ??= emptyIndependentBuild()) : row.sheet
  const state = entityPlay(row.play, id)
  if (owner && !row.play.independent.some((i) => i.id === owner.id)) row.play.independent.push({ id: owner.id, state })
  const pools = owner ? independentPools(coreReference, owner) : { parent: false, own: true }
  const payments = [
    ...(pools.own ? [{ name: owner?.name ?? row.name, state, parent: false }] : []),
    ...(pools.parent ? [{ name: row.name, state: row.play.root, parent: true }] : []),
  ]
  return { name: owner?.name ?? row.name, state, build, payments, owner }
}
export function finishTransfer(row: Copy) {
  row.play = resolveCorePlay(row.play, row.sheet)
  if (!isCharacterSheet(row.sheet) || !isPlayState(row.play, row.sheet))
    throw new Error('Transfer would invalidate a sheet. Check its bindings and counters.')
  row.packLocks = sheetPackLocks(row.sheet)
  row.revision++
  row.updatedAt = new Date().toISOString()
  return row
}

export function take(row: Copy, id: string, options: Options) {
  const { build, state } = scope(row, options.owner)
  const plan = transferPlan(coreReference, build.skills, id, options.links)
  if (plan.pending) throw new Error('Choose the parent for each attached Skill.')
  if (plan.problem) throw new Error(plan.problem)
  if (lostRewards(coreReference, build.skills, state).has(id)) throw new Error('This Skill is expended.')
  const { entries } = plan,
    ids = new Set(entries.map((s) => s.id))
  const counters = transferCounters(state, entries)
  const children = row.play.independent.filter((i) => ids.has(i.id))
  if (
    counters.skillUses.some((u) => !u.result) ||
    children.some((i) => i.state.skillUses?.some((u) => !u.result)) ||
    (!options.owner && row.play.independent.some((i) => i.state.skillUses?.some((u) => ids.has(u.id) && !u.result)))
  )
    throw new Error('Finish the pending Skill use before transferring it.')
  build.skills = plan.remaining
  state.trackers = state.trackers.filter((t) => !counters.trackers.includes(t))
  state.improvement = state.improvement.filter((m) => !counters.improvement.includes(m))
  state.effects = state.effects.filter((e) => !counters.effects.includes(e))
  if (state.skillUses) state.skillUses = state.skillUses.filter((u) => !ids.has(u.id))
  row.play.independent = row.play.independent.filter((i) => !ids.has(i.id))
  return { entries, counters, children }
}
export type Parcel = ReturnType<typeof take>
export function give(row: Copy, parcel: Parcel, target?: string) {
  const { build, state } = scope(row, target)
  const { entries, counters, children } = structuredClone(parcel)
  if (target && entries.some((s) => s.function === 'Independent'))
    throw new Error('An Independent cannot own another Independent.')
  build.skills = [...prepareDestination(coreReference, build.skills, entries), ...entries]
  row.play.independent.push(...children)
  state.trackers.push(...counters.trackers)
  state.effects.push(...counters.effects)
  state.improvement.push(...counters.improvement)
  if (counters.skillUses.length) (state.skillUses ??= []).push(...counters.skillUses)
}
export function exchange(
  from: Holder,
  to: Holder,
  id: string,
  combat: boolean,
  recipientPays: boolean,
  options: Options = {},
) {
  if (from.id === to.id && options.owner === options.target) throw new Error('Choose another entity.')
  const zone = combat && transferZone(from, options.owner)
  if (combat && (!zone || zone !== transferZone(to, options.target)))
    throw new Error('Both participants must be in the same Combat Zone.')
  const left = holderCopy(from),
    right = from.id === to.id ? left : holderCopy(to)
  const payer = scope(recipientPays ? right : left, recipientPays ? options.target : options.owner)
  if (combat) {
    const pool = payer.payments.find((p) => p.parent === (options.parent ?? payer.payments[0]?.parent))
    if (!pool?.state.ap || pool.state.defeated || payer.state.defeated)
      throw new Error('The selected payer needs 1 AP.')
    pool.state.ap--
  }
  const parcel = take(left, id, options)
  give(right, parcel, options.target)
  // Combat placement belongs to the encounter, never to the saved library parcel.
  const independents = parcel.entries.filter(s => s.function === 'Independent')
  if (combat && independents.length) {
    // A transfer preview must not change either owner's live grant receipts.
    left.review = structuredClone(left.review ?? {})
    right.review = structuredClone(right.review ?? {})
    const before = { ...left.review?.children }
    const after = { ...right.review?.children }
    for (const skill of independents) {
      const locked = entityPlay(right.play, skill.id).recoveryLocked
      const zone = before[skill.id]
      after[skill.id] = locked || zone === null ? null : zone ?? (independentRules(skill).summon ? null : left.position!)
      transferAutonomous(left.review,right.review,skill,after[skill.id]===null || entityPlay(right.play,skill.id).defeated)
      delete before[skill.id]
    }
    left.review = { ...left.review, children: before }
    right.review = { ...right.review, children: after }
    left.play = withSummons(left.play, left.sheet, before)
    right.play = withSummons(right.play, right.sheet, after)
  }
  finishTransfer(left)
  if (right !== left) finishTransfer(right)
  return { left, right, parcel }
}
export function transferReward(
  from: Holder,
  to: Holder,
  id: string,
  combat: boolean,
  recipientPays: boolean,
  options: Options = {},
) {
  const { left, right } = exchange(from, to, id, combat, recipientPays, options)
  return [left, right]
}
