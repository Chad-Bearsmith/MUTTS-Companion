import {useFlaws} from './flaw-events.ts'
import { modeReason, resolveRoll, staminaActionPoints, initiativeScore as score } from '@mutts/core/library/dice'
// SRD · Advantage & Disadvantage, Criticals, Skill Improvement, Start of Turn and Resting.
import { editEntity, entityPlay, type EntityPlay, type PlayState } from '@mutts/core/domain/play'
import { isEnemy } from '@mutts/core/domain/sheet-type'
import { tagDisplayName } from '@mutts/core/domain/bound-name'
import type { CharacterSheet, IndependentSkill, Skill } from '@mutts/core/domain/sheet'
import { conditionId, alternateTagTargets, effectTagTarget, referencedTags } from '@mutts/core/library/skill-totals'
import { permanentSources } from '@mutts/core/library/automatic-play'
import { markUniversals, universalStatus } from '@mutts/core/library/universal-improvement'
import { conditionGroups } from './condition-groups.ts'
import { reduceSources } from './removal.ts'
import { conditionCatalogKey, coreReference } from './core.ts'

export const modes = ['Ordinary', 'Advantage', 'Disadvantage']
export const successes = ['Double the Outcome', 'No Effort', 'Flair', 'Without Hindrance']
export const failures = ['Double the Failure', 'Overextended Effort', 'Fail Miserably', 'Narrative Complication']
export type RollEntry = { raw: number; mode: string; choice?: string }
export type RollTarget = Skill | 'Health' | 'Stamina'
export function validD100(raw: number) {
  return Number.isInteger(raw) && raw >= 1 && raw <= 100
}
export function evaluateRoll(
  entry: RollEntry,
  base: number | null,
  state: EntityPlay,
  target: RollTarget,
  ignored: string[] = [],
  cost?: {canWaive:boolean; canLose:boolean; lossPools?:string[]},
) {
  const { raw, mode: selected, choice = '' } = entry
  const universal = typeof target === 'string'
  const tags = universal ? [] : referencedTags(target.tags)
  const names = universal ? [target, 'Universal'] : [target.name, target.function, ...tags.map(tagDisplayName)]
  const ids = universal
    ? ['skill:' + target.toLowerCase(), 'function:Universal']
    : ['skill:' + target.id, 'function:' + target.function, ...tags.map(effectTagTarget), ...tags.flatMap(alternateTagTargets)]
  const has = (id: string, name: string) =>
    tags.some((t) => (t.reference ? t.reference.definitionId === id : tagDisplayName(t) === name))
  const lucky = has('unique.lucky', 'Lucky'),
    unlucky = has('restriction.unlucky', 'Unlucky'),
    unerring = has('unique.unerring', 'Unerring')
  const groups = conditionGroups(state.effects).filter((g) => {
    const e = g.entries[0],
      id = conditionId(e, conditionCatalogKey)
    if (e.needsTarget || !g.magnitude || ignored.includes(g.key) || (e.kind === 'Bane' && unerring)) return false
    if (id === 'condition.boon.fortune' || id === 'condition.bane.misfortune') return true
    if (id !== 'condition.boon.fortune-x' && id !== 'condition.bane.misfortune-x') return false
    return e.target ? ids.includes(e.target) : names.some((n) => n.toLowerCase() === e.variable?.toLowerCase())
  })
  const pos = groups.some((g) => g.entries[0].kind === 'Boon'),
    neg = groups.some((g) => g.entries[0].kind === 'Bane')
  const positive = pos || lucky || state.nextMode === 'Advantage'
  const negative = neg || unlucky || state.nextMode === 'Disadvantage'
  const automatic = positive === negative ? 'Ordinary' : positive ? 'Advantage' : 'Disadvantage'
  const up = positive || selected === 'Advantage', down = negative || selected === 'Disadvantage'
  const mode = up === down ? 'Ordinary' : up ? 'Advantage' : 'Disadvantage'
  const { used: die, critical, degrees: deg } = resolveRoll(raw, base ?? 0, mode.toLowerCase())
  const valid =
    validD100(raw) && Number.isSafeInteger(base) && modes.includes(selected) && Number.isSafeInteger((base ?? 0) - die)
  const crit = valid && critical,
    ok = deg >= 0
  const effort='Overextended Effort'
  const pools=cost?.lossPools??[]
  const effortChoices=pools.length>1 ? pools.map(id=>effort+' · '+(id==='own'?'Independent':'Owner')) : [effort]
  const options = (ok ? successes : failures).flatMap(option => {
    if(option===effort)return cost && !cost.canLose ? [] : effortChoices
    return option==='No Effort' && cost && !cost.canWaive ? [] : [option]
  })
  const accepted = crit && options.includes(choice) ? choice : ''
  const lossPool=pools[effortChoices.indexOf(accepted)]
  const degrees = deg * (accepted.startsWith('Double') ? 2 : 1)
  const sources = [
    ...groups.map((g) => g.name + ' ' + g.magnitude),
    lucky && 'Lucky',
    unlucky && 'Unlucky',
    state.nextMode && 'Next Roll ' + state.nextMode,
  ].filter((s): s is string => !!s)
  const message = [
    ...sources,
    up && down ? 'Cancel Out' : !state.nextMode && mode !== 'Ordinary' && mode,
  ]
    .filter(Boolean)
    .join(' · ')
  const used = groups.filter((g) => (pos && neg) || mode === (g.entries[0].kind === 'Boon' ? 'Advantage' : 'Disadvantage'))
  return {
    raw,
    base,
    die,
    mode,
    selected,
    valid,
    crit,
    deg,
    ok,
    options,
    choice: accepted, lossPool,
    degrees,
    used,
    message,
    reason: modeReason(sources, automatic, selected),
    tag: valid ? (crit ? 'Critical ' : '') + (ok ? 'Success' : 'Failure') : '',
  }
}
export type Roll = ReturnType<typeof evaluateRoll>
export function marks(sheet: CharacterSheet, state: EntityPlay, target: RollTarget) {
  if (isEnemy(sheet.sheetType)) return ''
  if (typeof target === 'string') return universalStatus(state.improvement) ? '' : 'Universal Skills'
  return target.function === 'Passive' ||
    target.tags.some((t) => tagDisplayName(t) === 'No Improvement') ||
    state.improvement.some((m) => m.skillId === target.id)
    ? ''
    : target.name
}
export function recordRoll(
  play: PlayState,
  sheet: CharacterSheet,
  r: Roll,
  target: RollTarget,
  owner?: IndependentSkill,
  next?: EntityPlay['nextMode'],
  waitFor?: string,
) {
  if (!r.valid || !Number.isSafeInteger(r.degrees)) throw new Error('Enter a D100 roll from 1 to 100 with a valid Skill Total.')
  const protectedIds = permanentSources(sheet, coreReference, owner)
  const notes: string[] = []
  let updated = editEntity(play, owner?.id, (state) => {
    let effects = state.effects
    for (const group of r.used) {
      const reduced = reduceSources(effects, group.key, 1, protectedIds)
      const after = conditionGroups(reduced).find((g) => g.key === group.key)?.magnitude ?? 0
      if (after !== group.magnitude) notes.push(group.name + ' ' + group.magnitude + ' → ' + after)
      effects = reduced
    }
    if (state.nextMode) notes.push(state.nextMode + ' used')
    const copy = { ...state, effects }
    delete copy.nextMode
    if (next) copy.nextMode = next
    return useFlaws(sheet,copy,owner?.id,target,r.ok?'success':'failure',waitFor)
  })
  const marked = target === 'Health' && owner ? owner : target
  const parent =
    typeof marked !== 'string' && (marked.function === 'Independent' || sheet.skills.some((s) => s.id === marked.id))
  const id = parent ? undefined : owner?.id
  if (r.crit && marks(sheet, entityPlay(updated, id), marked)) {
    updated = editEntity(updated, id, (state) => ({
      ...state,
      improvement:
        typeof marked === 'string'
          ? markUniversals(state.improvement, true)
          : [...state.improvement, { skillId: marked.id, name: marked.name, status: 'pending' }],
    }))
  }
  return { play: updated, receipt: notes.join(' · ') }
}
export const apGain = (r: Pick<Roll,'ok'|'crit'|'deg'>) => staminaActionPoints(r.ok, r.crit, r.deg)
export const restDamage = (r: Roll, damage: number) =>
  r.crit && r.ok ? 0 : r.ok || r.crit ? Math.max(0, damage - r.deg) : damage
export const initiativeScore = (r: Roll) =>
  r.valid && Number.isSafeInteger(r.deg * (r.crit ? 2 : 1)) ? score({ critical: r.crit, degrees: r.deg, used: r.die }) : NaN
