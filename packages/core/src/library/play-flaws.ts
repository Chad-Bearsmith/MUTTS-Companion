// Eligibility is captured on occurrence. Delayed final outcomes still require the
// same Flaw, Bane and trigger binding before any Magnitude can be credited.
import { tagDisplayName } from '../domain/bound-name.ts'
import type { CharacterSheet } from '../domain/sheet.ts'
import type { EntityPlay, FlawEvent } from '../domain/play.ts'
import { canMatchWhen } from './flaw-events.ts'
import { findLinkedTag, tagVariableValue } from './reference.ts'
import { coreReference } from './official-rules.ts'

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
      if (!rule || !/^flaw\.n-(on|when)-/.test(rule) || (owner && rule.startsWith('flaw.n-when-summon')) || !Number.isSafeInteger(n) || n<=0 || (rule.includes('-x') && !x.trim())) return []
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
function currentEvent(row:Option,event:FlawEvent) {
  return event.tag===row.tag.id && (event.signature===signature(row) ||
    // Older events include the printed trigger even when the Skill ID is known.
    (event.trigger===row.trigger && event.signature===signature(row,true)))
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
  const recorded={...event,receipt:{name:flaw.name,before,after:baseline}}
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
    if(row)state=applyGrowth(state,row,event)
  }
  return state
}
