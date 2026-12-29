// SRD · Flaw Tags. Record eligible events with the roll, then let the owner confirm.
import { effectDisplayName, tagDisplayName } from '@mutts/core/domain/bound-name'
import type { CharacterSheet, Skill } from '@mutts/core/domain/sheet'
import type { Effect, EntityPlay, FlawEvent, PaidSkillUse } from '@mutts/core/domain/play'
import { matchesIncoming, matchesUse, whenCategories, canMatchWhen } from '@mutts/core/library/flaw-events'
import { findLinkedTag, tagVariableValue } from '@mutts/core/library/reference'
import { referencedTags } from '@mutts/core/library/skill-totals'
import { coreReference } from './core.ts'

export function flawOptions(sheet:CharacterSheet, state:EntityPlay, owner?:string, active=true) {
  const child = sheet.skills.find(s=>s.function==='Independent' && s.id===owner)
  const flaws = [...sheet.flaws,...(child?.function==='Independent' ? child.entity?.flaws??[] : [])]
  return flaws.flatMap(flaw=>{
    const bane=state.effects.find(e=>e.automatic && e.id==='auto:'+flaw.id+'/'+flaw.bane?.id)
    if (!bane || (active && (!bane.active || bane.eligibility==='inactive' ||
        (bane.eligibility==='table' && !bane.conditionConfirmed)))) return []
    return flaw.tags.flatMap(tag=>{
      if(active && !canMatchWhen(tag,sheet.skills))return []
      const rule=findLinkedTag(coreReference,tag)?.id
      const n=Number(tagVariableValue(tag,'N')), x=tagVariableValue(tag,'X')
      if (!rule?.startsWith('flaw.n-') || !Number.isSafeInteger(n) || n<=0 || (rule.includes('-x') && !x.trim())) return []
      return [{flaw,bane,rule,n,x,tag,trigger:tagDisplayName(tag)}]
    })
  })
}

type Option = ReturnType<typeof flawOptions>[number]
function signature({flaw,tag,trigger}:Option,legacy=false) {
  const bane=flaw.bane
  return JSON.stringify([flaw.id,tag.id,!legacy && tag.whenTarget?.id?[tag.reference?.definitionId,tagVariableValue(tag,'N')]:trigger,tag.whenTarget?.kind,tag.whenTarget?.id,
    bane?.id,bane?.reference?.definitionId,bane && tagDisplayName(bane)])
}
export function currentEvent(row:Option,event:FlawEvent) {
  return event.tag===row.tag.id && (event.signature===signature(row) ||
    // Older events include the printed trigger even when the Skill ID is known.
    (event.trigger===row.trigger && event.signature===signature(row,true)))
}
function queue(state:EntityPlay, row:Option, source:string, waitFor?:string):EntityPlay {
  const event:FlawEvent={id:crypto.randomUUID(),tag:row.tag.id,signature:signature(row),trigger:row.trigger,source,...(waitFor && {waitFor,outcome:row.rule.endsWith('-failure')?'failure' as const:'success' as const})}
  return {...state,flawEvents:[...state.flawEvents??[],event]}
}

export function useFlaws(sheet:CharacterSheet, state:EntityPlay, owner:string|undefined,
  skill:Skill|'Health'|'Stamina', outcome:'success'|'failure'|'summon', waitFor?:string) {
  const skillName=typeof skill==='string'?skill:skill.name
  const flawTags=typeof skill==='string'?[]:referencedTags(skill.tags)
    .filter(t=>whenCategories.includes(t.category??'')).map(t=>({kind:t.category!,name:tagDisplayName(t)}))
  const roll={skillName,skillId:typeof skill==='string'?skill.toLowerCase():skill.id,flawTags,summoned:outcome==='summon'}
  for(const row of flawOptions(sheet,state,owner)){
    const matches=(result?:string)=>matchesUse(row.rule,row.x,roll,result,row.tag.whenTarget)
    if(matches())state=queue(state,row,skillName)
    else if(waitFor ? matches('success') || matches('failure')
      : matches(outcome))state=queue(state,row,skillName,waitFor)
  }
  return state
}

// Final outcomes can change under opposition. A mixed result needs a table ruling.
export function finishFlaws(state:EntityPlay, use:PaidSkillUse, ruling?:'Success'|'Failure'|'Mixed'):EntityPlay {
  if(!use.result || !use.useId || !state.flawEvents?.some(e=>e.waitFor===use.useId))return state
  const outcomes=new Set([
    ...(use.removalOutcomes??[]).map(r=>r.failed),
    ...(use.combat?.resolved??[]).flatMap(r=>r.effects?.length ? r.effects.map(e=>e.failed) : r.failure ? [true] : []),
  ])
  const known=outcomes.size===1 && !use.combat?.resolved?.some(r=>r.mode!=='apply')
  return settleRollFlaws(state,use.useId,ruling ? ruling.toLowerCase() : known ? (outcomes.has(true)?'failure':'success') : 'mixed')
}

export function settleRollFlaws(state:EntityPlay,id:string,outcome:string):EntityPlay {
  if(!state.flawEvents?.some(e=>e.waitFor===id))return state
  const flawEvents=state.flawEvents.flatMap(e=>{
    if(e.waitFor!==id)return [e]
    if(outcome!==e.outcome)return []
    const event={...e}
    delete event.waitFor
    delete event.outcome
    return [event]
  })
  return {...state,flawEvents}
}

export function incomingFlaws(sheet:CharacterSheet,state:EntityPlay,owner:string|undefined,
  effect:Effect|{kind:'Damage';name:string}) {
  const name=effect.kind==='Damage'?effect.name:effectDisplayName(effect)
  const input=effect.kind==='Damage'?{action:'damage',tagName:name}:
    {action:'condition.'+effect.kind.toLowerCase()+'.incoming',conditionName:name}
  for(const row of flawOptions(sheet,state,owner)){
    if(matchesIncoming(row.rule,row.x,input,true,row.tag.nestedTag?.category))state=queue(state,row,name)
  }
  return state
}

export type FlawDecision = {event:string;apply:boolean}|{manual:string}

export function decideFlaw(sheet:CharacterSheet,state:EntityPlay,owner:string|undefined,
  decision:FlawDecision):EntityPlay {
  if(!decision || typeof decision!=='object' || ('event' in decision && typeof decision.apply!=='boolean'))throw new Error('Review the Flaw event.')
  const event='event' in decision && state.flawEvents?.find(e=>e.id===decision.event && !e.waitFor)
  if('event' in decision && !event)throw new Error('This Flaw event is no longer pending.')
  if(event)state={...state,flawEvents:state.flawEvents?.filter(e=>e.id!==event.id)}
  if('apply' in decision && !decision.apply)return state
  const row=flawOptions(sheet,state,owner,!event).find(r=>event ? currentEvent(r,event) :
    'manual' in decision && r.tag.id===decision.manual)
  if(!row)throw new Error('Review the current Flaw and Bane.')
  const {flaw,bane,n}=row
  const prior=state.trackers.find(t=>t.id===flaw.id && t.skillId===flaw.id)
  const count=(prior?.count??0)+n, baseline=(bane.baseline??0)+n, current=bane.current+n
  if(![count,baseline,current].every(Number.isSafeInteger))throw new Error('Magnitude out of range.')
  return {...state,effects:state.effects.map(e=>e===bane?{...e,current,baseline}:e),
    trackers:[...state.trackers.filter(t=>t!==prior),{id:flaw.id,skillId:flaw.id,skillName:flaw.name,
      name:flaw.name+' Magnitude Increase',scope:'Combat or scene',resetTo:0,count}]}
}
