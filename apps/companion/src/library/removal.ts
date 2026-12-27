import type { Effect, PaidSkillUse } from '@mutts/core/domain/play'
import type { Skill } from '@mutts/core/domain/sheet'
import { bareName, tagDisplayName } from '@mutts/core/domain/bound-name'
import { findLinkedTag, tagVariableValue } from '@mutts/core/library/reference'
import { isEffectActive } from '@mutts/core/library/skill-totals'
import { coreConditions, coreReference } from './core.ts'
import { conditionGroups, conditionKey } from './condition-groups.ts'
import { projected } from './environment.ts'

type Removal = NonNullable<PaidSkillUse['removal']>
export function removalRule(skill: Skill, targets: string[] = []): Removal | undefined {
  for (const tag of skill.tags) {
    const id = findLinkedTag(coreReference, tag)?.id
    if (
      !id ||
      !['effect.remove', 'effect.remove-bane', 'effect.remove-boon', 'effect.remove-specific'].includes(id)
    )
      continue
    const bound = bareName(tagVariableValue(tag, 'X')).trim()
    const exact = coreConditions.conditions.find(c => c.label.toLowerCase() === bound.toLowerCase())
    const kind =
      id === 'effect.remove-bane' ? 'Bane' : id === 'effect.remove-boon' ? 'Boon' : tag.nestedTag?.category
    return {
      label: tagDisplayName(tag),
      ...(kind === 'Bane' || kind === 'Boon' ? { kind } : {}),
      ...(id === 'effect.remove-specific' && { binding: exact?.label || bound.replace(/\s+(Bane|Boon)$/i, '') || tag.label }),
      targets: [...targets],
      history: [],
    }
  }
}
export function removableGroups(effects: Effect[], rule: Removal, protectedIds: Set<string>) {
  return conditionGroups(effects).filter(
    (g) => g.magnitude > 0 &&
      (!rule.kind || rule.kind === g.entries[0].kind) &&
      (!rule.binding || g.name.toLowerCase() === rule.binding.toLowerCase()) &&
      g.entries.some((e) => isEffectActive(e) && !projected(e) && !protectedIds.has(e.id)),
  )
}
export function reduceSources(effects: Effect[], key: string, amount: number, protectedIds: Set<string>) {
  if (!Number.isSafeInteger(amount) || amount < 0) throw new Error('Invalid Magnitude reduction.')
  return effects.flatMap((e) => {
    if (!amount || !isEffectActive(e) || conditionKey(e) !== key || projected(e) || protectedIds.has(e.id))
      return [e]
    const current = Math.max(0, e.current - amount)
    return current || e.static ? [{ ...e, current }] : []
  })
}

export function removalReceipt(use: PaidSkillUse, target: string, handled: boolean, detail: string, group?:string, fdos?:number, unavailable=false) {
  const rule = use.removal
  if (!rule || use.result) throw new Error('This Remove use has already been resolved.')
  if(rule.delay) throw new Error('Resolve the delay first.')
  const pending=rule.pending?.filter(s=>s.target!==target || s.group!==group)
  if(!handled && pending && pending.length===rule.pending?.length) throw new Error('That selection is not pending.')
  const rest = handled ? [] : pending ? [...new Set(pending.map(s=>s.target))] : rule.targets.filter((k) => k !== target)
  const history = [...rule.history, detail]
  const next = { ...use }
  // SRD 42 · If Success/Failure. A failed reduction and a successful
  // reduction of zero have identical magnitudes but different triggers.
  if (!handled && target && group && (unavailable||fdos !== undefined)) {
    const failed = unavailable || (fdos??0) < 0 || !!(use.roll?.choice && use.roll.degrees < 0)
    const keys = (use.eventTags ?? []).filter(k => k.startsWith('remove'))
    next.removalOutcomes = [...use.removalOutcomes ?? [], {target, group, failed, keys}]
  }
  delete next.removal
  if (rest.length) next.removal = { ...rule, targets: rest, history, ...(pending && {pending}) }
  else if (next.combat?.remaining.length)
    next.combat = { ...next.combat, history: [...next.combat.history, ...history] }
  else if (next.combat || !next.options.length)
    next.result = { title: 'Resolved', detail: history.join(' / ') }
  return next
}
