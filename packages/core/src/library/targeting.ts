// SRD · Targeting, Range Tags, Multiple Targets (or Selections).
// Unknown facts stay with the table. Never infer a private condition from a token.
import type { Skill } from '../domain/sheet.ts'
import type { EntityPlay } from '../domain/play.ts'
import { bareName, effectDisplayName } from '../domain/bound-name.ts'
import { isEffectActive } from './skill-totals.ts'
import { linked } from './skill-payment.ts'
import { tagVariableValue } from './reference.ts'
export interface TargetFacts {
  key: string
  zone?: number
  coverage?: number[]
  side?: string
  state?: EntityPlay
  removed?: boolean
}
export type Trigger = { source: string; recipients: string[]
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
) {
  const tags = linked(skill)
  const has = (id: string) => tags.some((t) => t.id === id)
  const count = (id: string) =>
    Math.max(1, ...tags.filter((t) => t.id === id).map((t) => Number(tagVariableValue(t.tag, 'N')) || 1))
  // SRD 42 · If Recipient X / If Source X. Unknown private conditions
  // remain for the controller or GM to verify at the table.
  function conditions(key:string,rule:string){
    const state=rows.find(r=>r.key===key)?.state
    return !state||tags.filter(t=>t.id===rule).every(({tag})=>{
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
  function reason(t: TargetFacts) {
    const self = source.key === t.key
    if(trigger && (!conditions(trigger.source,'restriction.if-source-x')||
        !trigger.recipients.some(qualified)))return 'Trigger Condition Required'
    if (t.removed) return 'Unavailable'
    if (tracked && area && !t.zone && !t.coverage?.length) return 'Combat Zone Required'
    if (self && has('restriction.others')) return 'Others Only'
    if (!self && has('range.self-only')) return 'Self Only'
    const origin = source.zone
    const positions = t.coverage ?? (t.zone ? [t.zone] : undefined)
    const distances = self ? [0] : origin && positions ? positions.map(n => Math.abs(origin - n)) : undefined
    if (
      ranges.length &&
      !ranges.some(
        ({ id }) =>
          id === 'range.any' ||
          (id === 'range.self' || id === 'range.self-only'
            ? self
            : !distances || distances.some(distance => id === (distance ? 'range.distance-' + distance : 'range.same-zone'))),
      )
    )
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
      if (!(
        (trigger.source === t.key && (!has('restriction.recipient-only') || trigger.recipients.includes(t.key)&&qualified(t.key))) ||
        (!has('restriction.source-only') && trigger.recipients.includes(t.key) && qualified(t.key))
      ))
        return 'Outside Trigger'
    }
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
  const zones = (ids: string[]) =>
    new Set(eligible.flatMap((t) => (ids.includes(t.key) && t.zone ? [t.zone] : [])))
  function expand(ids: string[]) {
    if (automatic) return eligible.map((t) => t.key)
    if (!explosive) return ids
    const selected = zones(ids)
    return [
      ...new Set([
        ...ids,
        ...eligible
          .filter((t) => t.zone && selected.has(t.zone) && (mandatory || t.key !== source.key))
          .map((t) => t.key),
      ]),
    ]
  }
  function toggle(ids: string[], key: string) {
    if (automatic) return expand(ids)
    const zone = eligible.find((t) => t.key === key)?.zone
    if (ids.includes(key)) {
      const group = explosive && zone && (mandatory || key !== source.key)
      return ids.filter((k) => k !== key && !(group && eligible.some((t) => t.key === k && t.zone === zone)))
    }
    return expand([...(limit === 1 && !area ? [] : ids), key])
  }
  function problem(ids: string[], required = false) {
    if (required && !ids.length) return 'Choose an eligible target.'
    if (ids.some(id=>!reasons.has(id))) return 'Target unavailable.'
    for (const key of ids) if (reasons.get(key)) return reasons.get(key)
    if ((area ? zones(ids).size : ids.length) > limit) return area ? 'Too many Combat Zones.' : 'Too many targets.'
    if (expand(ids).some((k) => !ids.includes(k))) return 'Include every eligible target.'
    return ''
  }
  return { automatic, manualTrigger, area, explosive, limit, expand, toggle, problem, reasons }
}

// SRD · Reaction Skills and [Interpose]. Only an opposed, still-pending
// Skill can change recipients. A Reaction may also have unrelated targets.
export function redirectTargets(source:string, pending:string[], opposed:string[], guard:string) {
  const all=opposed.includes(source)
  const from=pending.filter(key=>key!==guard && (all||opposed.includes(key)))
  return {all,from,replace:(key:string)=>from.includes(key)?guard:key}
}
