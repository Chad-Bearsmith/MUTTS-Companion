import { editEntity, entityPlay, type PlayState } from '@mutts/core/domain/play'
import type { Effect, PaidSkillUse } from '@mutts/core/domain/play'
import { disablePools } from '@mutts/core/library/skill-payment'
import type { IndependentSkill, Skill } from '@mutts/core/domain/sheet'
import { bareName, tagDisplayName } from '@mutts/core/domain/bound-name'
import { findLinkedTag, tagVariableValue } from '@mutts/core/library/reference'
import {reactionFinal} from '@mutts/core/library/reactions'
import {conditionCatalogKey} from './core.ts'
import { conditionId,isEffectActive } from '@mutts/core/library/skill-totals'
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

// Banes · Disable X. Debit and reduce together, including a shared parent pool.
export function spendDisable(play: PlayState, owner: IndependentSkill | undefined, key: string, protectedIds: Set<string>, choice?: string) {
  const state = entityPlay(play,owner?.id)
  const pools = disablePools(play,owner)
  const selected = choice ? pools.find(p=>p.id===choice) : pools.length===1 ? pools[0] : undefined
  if (!selected || !state.effects.some(e => conditionKey(e) === key && isEffectActive(e) &&
    conditionId(e,conditionCatalogKey) === 'condition.bane.disable-x' && !projected(e) && !protectedIds.has(e.id)))
    throw new Error('Review the current AP and Disable Magnitude.')
  const paid = editEntity(play,selected.id==='own'?owner?.id:undefined,s => ({...s,ap:selected.ap-1}))
  return editEntity(paid,owner?.id,s => ({...s,effects:reduceSources(s.effects,key,1,protectedIds)}))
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

// SRD 44 · Remove and Multiremoval. Evaluate each pick independently,
// ignoring its own penalties and applying critical limits and Minimal last.
export function removalFinal(use:PaidSkillUse,effects:Effect[],key:string,self:boolean,base:number){
  const groups=conditionGroups(effects)
  const pick=groups.find(g=>g.key===key)
  const kind=pick?.entries[0].kind.toLowerCase()
  const locked=use.combat?.unreducable || use.eventTags?.includes('x:unreducible') || use.eventTags?.includes('x:unreducable')
  let value=base
  for(const group of groups){
    if(!group.magnitude || !pick)continue
    const source=group.entries[0]
    const rule=conditionId(source,conditionCatalogKey)?.split('.').pop()
    if(!rule)continue
    const negative=rule==='hidden'||rule.startsWith('reduce-')
    if(negative && (locked||group===pick))continue
    const bound=bareName(source.variable??'').toLowerCase()
    const name=bareName(pick.name).toLowerCase()
    if((rule==='hidden' && !self) || rule===(negative?'reduce':'amplify')+'-remove-'+kind ||
      ((rule==='reduce-remove-x'||rule==='amplify-remove-x') &&
       (negative?(source.kind.toLowerCase()===kind):(source.kind.toLowerCase()!==kind)) &&
       (bound===name||bound===name+' '+kind)))
      value+=negative?-group.magnitude:group.magnitude
  }
  return reactionFinal(value,use.roll)
}
