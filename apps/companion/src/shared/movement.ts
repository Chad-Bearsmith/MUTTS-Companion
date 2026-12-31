import { withSummons } from '@mutts/core/library/summon-flaws'
import {useFlaws} from '../library/flaw-events.ts'
import { combatZones, independentRules, movementPlan, paySummon } from '@mutts/core/library/combat-zones'
import { editEntity, entityPlay, type PlayState } from '@mutts/core/domain/play'
import type { Character } from '@mutts/core/domain/character'
import { paymentPools } from '@mutts/core/library/skill-payment'
import { isEnemy } from '@mutts/core/domain/sheet-type'
import { conditionId } from '@mutts/core/library/skill-totals'
import { permanentSources } from '@mutts/core/library/automatic-play'
import { conditionGroups } from '../library/condition-groups.ts'
import { conditionCatalogKey, coreReference } from '../library/core.ts'
import { reduceSources } from '../library/removal.ts'
import { availableTarget } from '../library/combat-targets.ts'
import type { OrderActor } from './model.ts'

export type Positioned = Character & Pick<OrderActor, 'position' | 'review'>
export function side(a: Positioned) {
  return a.review?.side ?? (isEnemy(a.sheet?.sheetType) ? 'Enemy' : 'Character')
}
export function position(a: Positioned, id?: string) {
  return id
    ? a.review?.children?.[id] === null
      ? undefined
      : (a.review?.children?.[id] ?? a.position)
    : a.position
}
export function child(a: Character, id?: string) {
  return a.sheet?.skills.find((s) => s.id === id && s.function === 'Independent') as
    import('@mutts/core/domain/sheet').IndependentSkill | undefined
}
export function immobile(a: Character, id?: string) {
  return (
    a.play &&
    conditionGroups(entityPlay(a.play, id).effects).find(
      (g) => g.magnitude > 0 && conditionId(g.entries[0], conditionCatalogKey) === 'condition.bane.immobile',
    )
  )
}

export function preview(a: Positioned, id: string | undefined, to: number, fdos?: number, paid = false) {
  const from = position(a, id),
    owner = child(a, id)
  if (!a.play || !from || !availableTarget(a, id) || (id && !owner)) throw new Error('Combatant unavailable.')
  if (owner && independentRules(owner).fixed) throw new Error('This Independent cannot be moved.')
  const bane = immobile(a, id)
  const plan = movementPlan(from, to, fdos === undefined ? 'step' : 'skill', bane?.magnitude, fdos)
  const pools = paymentPools(owner)
  const pool = pools.includes('own') && (entityPlay(a.play, id).ap ?? 0) > 0 ? 'own' : 'parent'
  const payer = entityPlay(a.play, pool === 'own' ? id : undefined)
  if (plan.ap && entityPlay(a.play, id).defeated) throw new Error('The mover is Defeated.')
  if (plan.ap && !paid && (!pools.includes(pool) || payer.defeated || !payer.ap))
    throw new Error('Movement requires 1 available AP.')
  return { ...plan, bane, from, pool, points: payer.ap ?? 0 }
}
export function place(a: Positioned, id: string | undefined, to: number | null) {
  const children = { ...a.review?.children }
  if (id) children[id] = to
  else if (to) {
    a.position = to
    for (const s of a.sheet!.skills)
      if (s.function === 'Independent' && independentRules(s).anchored && children[s.id] !== null)
        children[s.id] = to
  }
  a.review = { ...a.review, children }
}
export function move(a: Positioned, id: string | undefined, to: number, fdos?: number, paid = false) {
  const plan = preview(a, id, to, fdos, paid)
  let play = a.play!
  if (plan.ap && !paid)
    play = editEntity(play, plan.pool === 'own' ? id : undefined, (s) => ({ ...s, ap: plan.points - plan.ap }))
  const bane = plan.bane
  if (plan.prevented && bane)
    play = editEntity(play, id, (s) => ({
      ...s,
      effects: reduceSources(
        s.effects,
        bane.key,
        plan.prevented,
        permanentSources(a.sheet!, coreReference, child(a, id)),
      ),
    }))
  place(a, id, plan.end)
  return play
}
// Independent Tags · Revive resets the removal from a failed recovery, too.
export function reviveSummon(state: PlayState['root']) {
  const next = { ...state, damage: 0, defeated: false }
  delete next.recoveryLocked
  return next
}

export function summon(a: Positioned, id: string, to: number | null, redeploy = false): PlayState {
  const owner = child(a, id)
  if (!owner || !a.position || !a.play || !independentRules(owner).summon) throw new Error('Summon unavailable.')
  const rules = independentRules(owner)
  const locked = entityPlay(a.play,id).recoveryLocked
  if (locked && !rules.revive) throw new Error('This Independent cannot recover until combat ends.')
  const removed = a.review?.children?.[id] === null || locked === true
  if (redeploy && (!rules.detached || removed || to === null || to === position(a, id) || !availableTarget(a, id)))
    throw new Error('Choose a different Zone for a deployed Detached Summon.')
  if (
    (!redeploy && (to !== null) !== removed) ||
    (to !== null && (!combatZones.includes(to) || (to !== a.position && !independentRules(owner).detached)))
  )
    throw new Error('Review deployment.')
  let play = a.play
  if (to !== null) {
    play = paySummon(owner, play)
    play = editEntity(play,undefined,s=>useFlaws(a.sheet!,s,undefined,owner,'summon'))
    if (rules.revive) play = editEntity(play, id, reviveSummon)
  }
  if(to===null || redeploy)play=editEntity(play,id,state=>state.ap ? {...state,ap:0} : state)
  place(a, id, to)
  return withSummons(play,a.sheet!,a.review?.children)
}
