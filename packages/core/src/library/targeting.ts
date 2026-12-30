// SRD · Targeting, Range Tags, Multiple Targets (or Selections).
// Unknown facts stay with the table. Never infer a private condition from a token.
import type { Skill } from '../domain/sheet.ts'
import type { EntityPlay } from '../domain/play.ts'
import { bareName, effectDisplayName } from '../domain/bound-name.ts'
import { isEffectActive } from './skill-totals.ts'
import { linked } from './skill-payment.ts'
import { combatZones } from './combat-zones.ts'
import { tagVariableValue } from './reference.ts'
export interface TargetFacts {
  key: string
  zone?: number
  coverage?: number[]
  side?: string
  state?: Pick<EntityPlay, 'effects'> & Partial<Pick<EntityPlay, 'damage' | 'defeated'>>
  removed?: boolean
  conditionOnly?: boolean
}
export type ReactionRole = 'Initiator' | 'Recipient'
export type Trigger = { source: string; recipients: string[]
  eventTags?: string[]
  targetlessFailure?: true
  initial?: number
  outcomes?: { success: string[]; failure: string[] }
  innateChain?: string[]
  effects?: {target:string;keys:string[];failed:boolean}[]
 }
const norm = (s: string) => bareName(s).toLowerCase()
export function targeting(
  skill: Skill,
  source: TargetFacts,
  rows: TargetFacts[],
  deployment = false,
  trigger?: Trigger,
  tracked = false,
  ignoreDistance = false,
) {
  const tags = linked(skill)
  const has = (id: string) => tags.some((t) => t.id === id)
  const count = (id: string) =>
    Math.max(1, ...tags.filter((t) => t.id === id).map((t) => Number(tagVariableValue(t.tag, 'N')) || 1))
  // SRD 42 · If Recipient X / If Initiator X. Unknown private conditions
  // remain for the controller or GM to verify at the table.
  function conditions(key:string,rule:string,only?:typeof tags[number]){
    const row=rows.find(r=>r.key===key)
    return tags.filter(t=>t.id===rule && (!only || only===t)).every(({tag})=>{
      if(!row || row.removed)return false
      const {state}=row
      if(!state)return true
      const x=norm(String(tagVariableValue(tag,'X')??''))
      return state.effects.some(e=>isEffectActive(e)&&[norm(effectDisplayName(e)),norm(effectDisplayName(e)+' '+e.kind)].includes(x))
    })
  }
  const qualified=(key:string)=>conditions(key,'restriction.if-recipient-x')&&
    (!has('restriction.if-success')||trigger?.outcomes?.success.includes(key))&&
    (!has('restriction.if-failure')||trigger?.outcomes?.failure.includes(key))
  const autoTag = has('restriction.automatic')
  // An unrecorded event has no known participant set. The table declares
  // its participants explicitly, even for an Automatic Reaction.
  const manualTrigger = autoTag && skill.function === 'Reaction' && !trigger && !has('unique.dynamic')
  const automatic = autoTag && !manualTrigger
  const explosive = has('unique.explosive-n')
  const area = explosive || has('unique.multitarget-n')
  const mandatory = has('restriction.self-destructive')
  const limit = autoTag
    ? Infinity
    : count(area ? (explosive ? 'unique.explosive-n' : 'unique.multitarget-n') : 'unique.n-targets')
  const ranges = tags.filter((t) => t.id?.startsWith('range.'))
  function inRange(self: boolean, zone?: number) {
    const distance = self ? 0 : source.zone && zone ? Math.abs(source.zone - zone) : undefined
    return !ranges.length || ranges.some(({ id }) =>
      id === 'range.any' ||
      (id === 'range.self' || id === 'range.self-only'
        ? self
        : ignoreDistance || (distance === undefined ? !tracked : id === (distance ? 'range.distance-' + distance : 'range.same-zone'))))
  }
  // Interacting with Environmental Zones · a source occupies every covered
  // Combat Zone. Only its in-range positions can satisfy an area declaration.
  const positions = new Map(rows.map(t => [
    t.key, ignoreDistance ? [] : (t.coverage ?? (t.zone ? [t.zone] : [])).filter(z => inRange(t.key === source.key, z)),
  ]))
  // A failed release has a source but no recipient. Source and Dynamic
  // responses still have to satisfy their own restrictions.
  const targetless = trigger?.targetlessFailure && !trigger.recipients.length
  // Edition 45 · Different recipients can satisfy separate event requirements.
  // Only targeting a specific recipient requires all tests on that recipient.
  const meetsEvent = !trigger || (
    (!has('restriction.if-success') || !!trigger.outcomes?.success.length) &&
    (!has('restriction.if-failure') || !!trigger.outcomes?.failure.length) &&
    tags.filter(t=>t.id==='restriction.if-recipient-x').every(t=>
      trigger.recipients.some(key=>conditions(key,t.id!,t))))
  const recipientOnly=has('restriction.recipient-only')
  const initiatorOnly=has('restriction.source-only')
  function roles(key:string):ReactionRole[] {
    if(!trigger)return []
    const source=key===trigger.source
    const recipient=trigger.recipients.includes(key) && qualified(key)
    const result:ReactionRole[]=[]
    if(source && (!recipientOnly || (initiatorOnly && recipient)))result.push('Initiator')
    if(recipient && (!initiatorOnly || (recipientOnly && source)))result.push('Recipient')
    return result
  }
  // Only one entity per event can have both roles. Keep a single target ID.
  function roleFor(ids:string[], choice?:ReactionRole):ReactionRole|undefined {
    if(!trigger || !ids.includes(trigger.source) || !trigger.recipients.includes(trigger.source))return
    const options=roles(trigger.source)
    if(automatic)return options[0]
    if(choice!==undefined && !options.includes(choice))throw new Error('Review the Reaction role.')
    return choice ?? options[0]
  }
  const triggerProblem = trigger && (!conditions(trigger.source,'restriction.if-source-x') ||
    (targetless ? has('restriction.if-recipient-x') || has('restriction.recipient-only') || has('restriction.if-success')
      : !meetsEvent)) ? 'Trigger Condition Required' : ''
  function reason(t: TargetFacts) {
    const self = source.key === t.key
    if (triggerProblem) return triggerProblem
    if (t.removed || t.conditionOnly) return 'Unavailable'
    if (tracked && area && !t.zone && !t.coverage?.length) return 'Combat Zone Required'
    if (tracked && t.coverage && !t.coverage.length) return 'Combat Zone Required'
    if (self && has('restriction.others')) return 'Others Only'
    if (!self && has('range.self-only')) return 'Self Only'
    if (!ignoreDistance && t.coverage?.length ? !positions.get(t.key)?.length : !inRange(self, t.zone))
      return 'Out of Range'
    if (
      (deployment || has('restriction.if-target-defeated') || has('restriction.if-target-not-defeated')) &&
      !self &&
      source.side &&
      t.side &&
      source.side !== t.side
    )
      return 'Allies Only'
    if (
      trigger &&
      skill.function === 'Reaction' &&
      !has('unique.dynamic') &&
      !(self && has('unique.target-self'))
    ) {
      if (!roles(t.key).length)
        return 'Outside Trigger'
    }
    // A Zone has no Damage or Defeated state, even if its effects are private.
    if (t.coverage && has('restriction.if-target-wounded')) return 'Not Wounded'
    if (t.coverage && has('restriction.if-target-defeated')) return 'Not Defeated'
    if (!t.state) return ''
    if (has('restriction.if-target-wounded') && !t.state.damage) return 'Not Wounded'
    if (has('restriction.if-target-not-wounded') && t.state.damage) return 'Wounded'
    if (has('restriction.if-target-defeated') && !t.state.defeated) return 'Not Defeated'
    if (has('restriction.if-target-not-defeated') && t.state.defeated) return 'Defeated'
    for (const { id, tag } of tags)
      if (id === 'restriction.if-target-x') {
        const x = norm(String(tagVariableValue(tag, 'X') ?? ''))
        if (
          x &&
          !t.state.effects.some(
            (e) =>
              isEffectActive(e) &&
              [norm(effectDisplayName(e)), norm(effectDisplayName(e) + ' ' + e.kind)].includes(x),
          )
        )
          return 'Condition Required'
      }
    return ''
  }
  const reasons = new Map(rows.map((t) => [t.key, reason(t)]))
  const eligible = rows.filter((t) => !reasons.get(t.key))
  // Multiple Targets · at most five Combat Zones. Try every legal set so
  // overlapping areas share a slot regardless of the order they were picked.
  const sets: number[][] = [[]]
  if (area) {
    const zones = new Set(eligible.flatMap(t => positions.get(t.key)!))
    for (const z of combatZones) {
      if (zones.has(z)) sets.push(...sets.filter(set => set.length < limit).map(set => [...set, z]))
    }
    sets.sort((a, b) => a.length - b.length)
  }
  const covers = (set: number[], key: string) => positions.get(key)?.some(z => set.includes(z))
  function fits(set: number[], ids: string[]) {
    return ids.every(id => !positions.get(id)?.length || covers(set, id))
  }
  function occupants(set: number[]) {
    return eligible.filter(t => (mandatory || t.key !== source.key) && covers(set, t.key)).map(t => t.key)
  }
  function completeSet(ids: string[]) {
    return sets.find(set => fits(set, ids) && occupants(set).every(key => ids.includes(key)))
  }
  function expand(ids: string[]) {
    if (automatic) return eligible.map(t => t.key)
    if (!explosive || completeSet(ids)) return ids
    const matching = sets.filter(set => fits(set, ids))
    if (!matching.length) return ids
    // Native selections can identify an area without identifying a unique
    // blast. Do not silently pick additional recipients in another Zone.
    const smallest = matching.filter(set => set.length === matching[0].length)
    const common = occupants(smallest[0]).filter(key => smallest.every(set => covers(set, key)))
    return [...new Set([...ids, ...common])]
  }
  function blastChoices(ids: string[], key: string) {
    if (!explosive || automatic || ids.includes(key) || reasons.get(key)) return []
    const options = positions.get(key) ?? []
    if (options.length < 2) return []
    const current = completeSet(ids)
    if (!current) return []
    return options.flatMap(zone => {
      const set = [...new Set([...current, zone])]
      if (set.length > limit) return []
      return [{ zone, targets: [...new Set([...ids, key, ...occupants(set)])] }]
    })
  }
  function toggle(ids: string[], key: string) {
    if (automatic) return expand(ids)
    if (ids.includes(key)) {
      if (explosive && (mandatory || key !== source.key)) {
        const current = completeSet(ids)
        if (current) {
          const keep = current.filter(z => !covers([z], key))
          return ids.filter(id => id !== key && (!positions.get(id)?.length || covers(keep, id)))
        }
      }
      return ids.filter(id => id !== key)
    }
    return expand([...(limit === 1 && !area ? [] : ids), key])
  }
  function choices(ids: string[], key: string): { zone?: number; targets: string[] }[] {
    const options = blastChoices(ids, key)
    // A choice of position matters only when it changes the recipients.
    if (options.some(o => o.targets.length !== options[0].targets.length ||
        o.targets.some(id => !options[0].targets.includes(id)))) return options
    return [{ targets: options[0]?.targets ?? toggle(ids, key) }]
  }
  function problem(ids: string[], required = false) {
    if (required && !ids.length) return 'Choose an eligible target.'
    if (ids.some(id=>!reasons.has(id))) return 'Target unavailable.'
    for (const key of ids) if (reasons.get(key)) return reasons.get(key)
    if (area && !sets.some(set => fits(set, ids))) return 'Too many Combat Zones.'
    if (!area && ids.length > limit) return 'Too many targets.'
    if (explosive && !automatic && !completeSet(ids)) return 'Include every eligible target.'
    if (automatic && eligible.some(t => !ids.includes(t.key))) return 'Include every eligible target.'
    return ''
  }
  const opposition=has('opposition.defend') || has('opposition.oppose')
  const adjustment=opposition || has('effect.support')
  const canInterpose=opposition && has('unique.interpose')
  return { adjustment, canInterpose, roles, roleFor, hasEligible: eligible.length > 0, automatic, manualTrigger, area, explosive, limit, expand, toggle, choices, problem, reasons, triggerProblem }
}

// SRD · Reaction Skills and [Interpose]. Only an opposed, still-pending
// Skill can change recipients. A Reaction may also have unrelated targets.
export function redirectTargets(source:string, pending:string[], opposed:string[], guard:string, role?:ReactionRole) {
  const all=role!=='Recipient' && opposed.includes(source)
  const from=pending.filter(key=>key!==guard && (all||opposed.includes(key)))
  return {all,from,replace:(key:string)=>from.includes(key)?guard:key}
}
