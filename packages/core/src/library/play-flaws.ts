import { availableSkills } from './shared-skills.ts'
import { matchesUse } from './flaw-events.ts'
import { playableFlawTags, temporaryMagnitude } from './summon-flaws.ts'
import type { Effect } from '../domain/play.ts'
import type { Skill } from '../domain/sheet.ts'
// Flaw Tags · use and incoming triggers capture eligibility immediately. Outcome
// triggers freeze the binding at use and check the condition at final resolution.
import { tagDisplayName } from '../domain/bound-name.ts'
import type { CharacterSheet } from '../domain/sheet.ts'
import type { EntityPlay, FlawEvent } from '../domain/play.ts'
import { canMatchWhen } from './flaw-events.ts'
import { findLinkedTag, tagVariableValue } from './reference.ts'
import { coreReference } from './official-rules.ts'

// A Summon's temporary bonus may already be present when the event is recorded.
// Only the accumulated increase belongs to a When Summon receipt.
export function summonReceipt(rule: string | undefined, amount: number) {
  if (rule === 'flaw.n-when-summon' || rule === 'flaw.n-when-summon-x') return 'Accumulated +' + amount
}

export function activeFlaw(bane: Effect) {
  return bane.active && bane.eligibility !== 'inactive' &&
    (bane.eligibility !== 'table' || !!bane.conditionConfirmed)
}

export const outcomeTrigger = (id: string) => /^flaw\.n-when-(x-)?(success|failure)$/.test(id)

// When X is interpreted where the Flaw was built. Inherited definitions
// keep the owner's choices even when a different Independent is acting.
export function flawScopes(sheet: CharacterSheet, owner?: string) {
  const scopes = sheet.flaws.map(flaw => ({flaw, skills:sheet.skills, stamina:true}))
  if (owner) {
    const child = sheet.skills.find(s => s.id === owner)
    if (child?.function === 'Independent' && child.entity?.flaws.length) {
      const skills = availableSkills(sheet.skills, child)
      for (const flaw of child.entity.flaws) scopes.push({flaw, skills, stamina:false})
    }
  }
  return scopes
}

export function flawOptions(sheet:CharacterSheet, state:EntityPlay, owner?:string, active=true, atUse=false) {
  return flawScopes(sheet,owner).flatMap(({flaw,skills,stamina})=>{
    const bane=state.effects.find(e=>e.automatic && e.id==='auto:'+flaw.id+'/'+flaw.bane?.id)
    if (!bane) return []
    return playableFlawTags(flaw,skills).flatMap(tag=>{
      const rule=findLinkedTag(coreReference,tag)?.id
      if(active && !activeFlaw(bane) && !(atUse && rule && outcomeTrigger(rule)))return []
      if(active && !canMatchWhen(tag,skills,stamina))return []
      const n=Number(tagVariableValue(tag,'N')), x=tagVariableValue(tag,'X')
      if (!rule || !/^flaw\.n-(on|when)-/.test(rule) || (owner && rule.startsWith('flaw.n-when-summon')) || !Number.isSafeInteger(n) || n<=0 || (rule.includes('-x') && !x.trim())) return []
      return [{flaw,bane,rule,n,x,tag,trigger:tagDisplayName(tag)}]
    })
  })
}

type Option = ReturnType<typeof flawOptions>[number]
// Keep pending signatures compatible with outstanding rolls. Committed events
// also retain the rule for unbound Tags, using the existing backup format.
function signature({flaw,tag,trigger,rule}: Option, mode: 'pending' | 'legacy' | 'receipt' = 'pending') {
  const bane = flaw.bane
  const binding = mode !== 'legacy' && tag.whenTarget?.id ? [rule, tagVariableValue(tag, 'N')]
    : mode === 'receipt' ? [rule, trigger] : trigger
  return JSON.stringify([flaw.id, tag.id, binding, tag.whenTarget?.kind, tag.whenTarget?.id,
    bane?.id, bane?.reference?.definitionId, bane && tagDisplayName(bane)])
}

export function summonIncrease(event: FlawEvent, sheet?: CharacterSheet) {
  if (!event.receipt) return
  const amount = event.receipt.after - event.receipt.before
  if (event.signature) {
    try {
      const snapshot: unknown = JSON.parse(event.signature)
      if (Array.isArray(snapshot) && snapshot[1] === event.tag && Array.isArray(snapshot[2]))
        return summonReceipt(snapshot[2][0], amount)
    } catch { /* Older imports may only carry a readable trigger. */ }
  }
  for (const flaw of sheet?.flaws ?? []) {
    const tag = flaw.tags.find(t => t.id === event.tag)
    if (tag) return summonReceipt(tag.reference?.definitionId, amount)
  }
  // A legacy receipt can outlive its Tag. Avoid confusing an ordinary
  // [N When X] for a Skill named "Summon ..." with a Summon event.
  const trigger = event.trigger.trim()
  if (trigger === amount + ' When Summon' && event.source !== 'Summon')
    return summonReceipt('flaw.n-when-summon', amount)
  if (trigger === amount + ' When Summon ' + event.source)
    return summonReceipt('flaw.n-when-summon-x', amount)
}

function currentEvent(row:Option,event:FlawEvent) {
  return event.tag===row.tag.id && (event.signature===signature(row) ||
    // Older events include the printed trigger even when the Skill ID is known.
    (event.trigger===row.trigger && event.signature===signature(row,'legacy')))
}
export function queue(state:EntityPlay, row:Option, source:string, id:string, waitFor?:string):EntityPlay {
  const event:FlawEvent={id,tag:row.tag.id,signature:signature(row),trigger:row.trigger,source,...(waitFor && {waitFor,outcome:row.rule.endsWith('-failure')?'failure' as const:'success' as const})}
  return waitFor ? {...state,flawEvents:[...state.flawEvents??[],event]} : applyGrowth(state,row,event)

}

function applyGrowth(state: EntityPlay, row: Option, event: FlawEvent): EntityPlay {
  const {flaw,n}=row
  // A second matching Tag can increase the same Bane during this occurrence.
  const bane=state.effects.find(e=>e.id===row.bane.id)!
  const prior=state.trackers.find(t=>t.id===flaw.id && t.skillId===flaw.id)
  const before=bane.baseline??0
  const count=(prior?.count??0)+n, baseline=before+n, current=bane.current+n
  if(![count,baseline,current].every(Number.isSafeInteger))throw new Error('Magnitude out of range.')
  const recorded={...event,signature:signature(row,'receipt'),receipt:{name:flaw.name,before,after:baseline}}
  return {...state,effects:state.effects.map(e=>e===bane?{...e,current,baseline}:e),
    flawEvents:[...state.flawEvents??[],recorded],
    trackers:[...state.trackers.filter(t=>t!==prior),{id:flaw.id,skillId:flaw.id,skillName:flaw.name,
      name:flaw.name+' Magnitude Increase',scope:'Combat or scene',resetTo:0,count}]}
}

// Also reconcile verified events saved by older clients. Receipts are inert.
export function applyResolvedFlaws(sheet: CharacterSheet,state: EntityPlay,owner?: string) {
  if(!state.flawEvents?.some(e=>!e.waitFor && !e.receipt))return state
  const rows=flawOptions(sheet,state,owner,false)
  const events=state.flawEvents
  state={...state,flawEvents:events.filter(e=>e.waitFor || e.receipt)}
  for(const event of events){
    if(event.waitFor || event.receipt)continue
    const row=rows.find(r=>currentEvent(r,event))
    if(row && (!outcomeTrigger(row.rule) || activeFlaw(row.bane)))state=applyGrowth(state,row,event)
  }
  return state
}

// Previews include the deployment delta once. Only When Summon generates a receipt.
export function summonFlawChanges(sheet: CharacterSheet, state: EntityPlay, skill: Skill) {
  const deployed = [...state.summons ?? [], skill.id]
  const use = {summoned:true, skillId:skill.id, skillName:skill.name}
  const gains = new Map<string,number>()
  for (const {rule,x,tag,flaw,n} of flawOptions(sheet,state)) {
    if (matchesUse(rule,x,use,undefined,tag.whenTarget))
      gains.set(flaw.id,(gains.get(flaw.id) ?? 0) + n)
  }
  return sheet.flaws.flatMap(flaw => {
    const source = state.effects.find(e=>e.automatic && e.id==='auto:'+flaw.id+'/'+flaw.bane?.id)
    if (!source || source.baseline == null) return []
    const delta = temporaryMagnitude(flaw,sheet.skills,deployed) - (source.summonBonus ?? 0) + (gains.get(flaw.id) ?? 0)
    return delta ? [{id:flaw.id, name:flaw.name, before:source.baseline, after:source.baseline+delta}] : []
  })
}
