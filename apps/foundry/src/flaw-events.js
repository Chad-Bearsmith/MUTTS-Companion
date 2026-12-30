import {activeFlaw,outcomeTrigger,summonFlawChanges,summonReceipt} from '@mutts/core/library/play-flaws'
import {playableFlawTags} from '@mutts/core/library/summon-flaws'
// Flaw Tags → N On / N When. Capture eligibility before changes to resources or effects.
import {canMatchWhen} from '@mutts/core/library/flaw-events'
import {tagVariableValue} from '@mutts/core/library/reference'
import {tagDisplayName} from '@mutts/core/domain/bound-name'
import {matchesIncoming,matchesUse,effectIndex,skillOutcome} from './flaw-triggers.js'
import {receiptInfo} from './card-row.js'
import {button,choose,el} from './controls.js'
import {tagId} from './declarations.js'
import {currentScope,storedState} from './play.js'
import {readItem} from './exchange.ts'
import {commitReceipt,stableId} from './card-receipt.js'
import {effectOperations} from './cleanup.js'
import {portableSources} from './conditions.js'

function options(doc,activeOnly=true,atUse=false){
  if(doc?.type==='environment')return []
  const {state,record}=currentScope(doc)
  const flaws=[...record.sheet.flaws,...(doc.documentName==='Item'?readItem(doc).entry.entity?.flaws??[]:[])]
  return flaws.flatMap(flaw=>{
    const source=state.effects.find(e=>e.id==='auto:'+flaw.id+'/'+flaw.bane?.id)
    if(!source)return []
    return playableFlawTags(flaw,record.sheet.skills).filter(t=>/^flaw\.n-(on|when)-/.test(tagId(t))).flatMap(tag=>{
      if(doc.documentName==='Item' && tagId(tag).startsWith('flaw.n-when-summon'))return []
      if(activeOnly && !activeFlaw(source) && !(atUse && outcomeTrigger(tagId(tag))))return []
      if(activeOnly && !canMatchWhen(tag,record.sheet.skills))return []
      const n=Number(tagVariableValue(tag,'N'))
      return Number.isSafeInteger(n)&&n>0?[{flaw,tag,n,source}]:[]
    })
  })
}

function signature({flaw,tag,n}){
  return JSON.stringify([flaw.id,tag.id,tagId(tag),tag.whenTarget?.id??tagVariableValue(tag,'X'),tag.nestedTag?.category,n,
    flaw.bane?.id,flaw.bane?.reference?.definitionId,flaw.bane && tagDisplayName(flaw.bane),
    ...(tag.whenTarget?[tag.whenTarget.kind,tag.whenTarget.id]:[])])
}

export function summonFlaws(doc,entry){
  const {record,state}=currentScope(doc)
  return summonFlawChanges(record.sheet,state,entry).map(row=>row.name+' · '+row.before+' → '+row.after)
}

export async function snapshotUses(doc,roll){
  if(!doc?.isOwner || !doc.system?.portable)return []
  const rules=options(doc,true,true).filter(({tag})=>{
    const id=tagId(tag),x=tagVariableValue(tag,'X')
    return matchesUse(id,x,roll,'success',tag.whenTarget) || matchesUse(id,x,roll,'failure',tag.whenTarget)
  })
  return Promise.all(rules.map(option=>stableId(signature(option))))
}

// SRD · When Summon. Record a Flaw occurrence independently of Reaction events.
export async function recordSummon(operations,owner,entry,declaration){
  const summon={roller:owner.uuid,skillId:entry.id,sceneRevision:owner.getFlag('mutts','cleanupRevision')??'initial',skillName:entry.name,name:entry.name,summoned:true,effects:[]}
  summon.flawUses=await snapshotUses(owner,summon)
  if(!summon.flawUses.length)return
  if(declaration){
    declaration.data[0].flags.mutts.groupFlaws=true
    declaration.data[0].flags.mutts.summon=summon
    return
  }
  const data=globalThis.ChatMessage.applyMode({
    speaker:globalThis.ChatMessage.getSpeaker({actor:owner}),
    content:el('p','Summon · '+entry.name).outerHTML,flags:{mutts:{summon,groupFlaws:true}},
  },owner.token?.hidden?'gm':undefined)
  operations.push({action:'create',documentName:'ChatMessage',data:[data]})
}

export function effectReview(doc,effect,outcome,notes){
  const success=outcome!=='Failed'
  const allowed=options(doc).filter(({tag})=>matchesIncoming(tagId(tag),tagVariableValue(tag,'X'),effect,success,tag.nestedTag?.category))
  return {review:notes,effectOutcome:success?'success':'failure',incomingFlaws:allowed.map(signature)}
}

async function record(doc,selected,key,eventLabel,validate,activeOnly=true){
  await commitReceipt(doc,key,selected.flaw.name,()=>{
    const live=options(doc,activeOnly).find(row=>signature(row)===signature(selected))
    if(!live || !validate())throw new Error('This Flaw event is no longer available.')
    const {state}=currentScope(doc),stored=JSON.parse(doc.system.portable),target=storedState(doc,stored)
    const id=live.flaw.id
    const tracker=target.trackers.find(t=>t.id===id)
    if(tracker)tracker.count+=live.n
    else target.trackers.push({id,name:live.flaw.name+' Magnitude Increase',skillName:live.flaw.name,skillId:live.flaw.id,count:live.n,scope:'Combat or scene',resetTo:0})
    const effect=state.effects.find(e=>e.id===live.source.id)
    effect.current+=live.n;effect.baseline+=live.n
    if(!Number.isSafeInteger(effect.baseline)||!Number.isSafeInteger(effect.current))throw new Error('Magnitude out of range.')
    target.effects=[]
    const increase=summonReceipt(tagId(live.tag),live.n)??'Static Magnitude '+(effect.baseline-live.n)+' → '+effect.baseline
    return {flawEvent:true,changes:{'system.portable':JSON.stringify(stored)},operations:effectOperations(doc,portableSources(state.effects)),details:live.flaw.name+' · '+tagDisplayName(live.tag)+' · '+eventLabel+' · '+increase}
  })
}

// The sheet lets the table declare events that did not originate on a roll card.
export function flawEvents(doc){
  if(!doc?.isOwner)return
  const rows=options(doc)
  if(!rows.length)return
  const section=el('details');section.className='mc-action'
  section.append(el('summary','Declare a Flaw Event'))
  const select=choose(section,'Qualifying Event',rows.map(({tag,flaw,n})=>[tag.id,flaw.name+' · '+tagDisplayName(tag)+' (+'+n+')']))
  section.append(button('Confirm Event',async()=>{
    const selected=rows.find(r=>r.tag.id===select.value)
    await record(doc,selected,crypto.randomUUID(),'Declared Event',()=>true)
    globalThis.ui.notifications.info('Recorded '+selected.flaw.name+' · +'+selected.n+' Magnitude.')
  }))
  return section
}

export async function matchingFlawEvents(message,roll,history,complete){
  const rows=[]
  const results=history.filter(r=>effectIndex(message.id,r.key,roll)!==undefined)
  const waiting=roll.criticalChoiceRequired && !roll.criticalChoice || roll.delay && !roll.delay.released
  const outcome=waiting ? undefined : skillOutcome(roll,results,complete)
  const roller=globalThis.fromUuidSync(roll.roller)
  if(roller?.isOwner && roll.flawUses?.length){
    // An inactive outcome is final too. Remember it privately so a later chat
    // update cannot turn an old failure or success into a new Flaw event.
    const actor=roller.actor??roller
    const excluded=actor.getFlag('mutts','flawExclusions')?.[message.id]
    const skipped=[]
    for(const option of options(roller,false)){
      const rule=tagId(option.tag)
      if(!matchesUse(rule,tagVariableValue(option.tag,'X'),roll,outcome,option.tag.whenTarget))continue
      const id=await stableId(signature(option))
      if(!roll.flawUses.includes(id) || excluded?.includes(id))continue
      if(outcomeTrigger(rule) && !activeFlaw(option.source)){
        if(!receiptInfo(roller,message.id+'_flaw_'+await stableId(option.tag.id)))skipped.push(id)
        continue
      }
      rows.push({doc:roller,option,event:message.id,label:roll.skillName??roll.name})
    }
    if(skipped.length)await actor.setFlag('mutts','flawExclusions.'+message.id,[...excluded??[],...skipped])
  }
  for(const {doc,info,key} of results){
    if(!doc?.isOwner || !info?.incomingFlaws?.length)continue
    for(const option of options(doc,false)){
      if(info.incomingFlaws.includes(signature(option)))rows.push({doc,option,event:key,label:roll.effects[effectIndex(message.id,key,roll)].label})
    }
  }
  for(const row of rows)row.key=row.event+'_flaw_'+await stableId(row.option.tag.id)
  return rows
}

// SRD 44 · recurring Damage is its own occurrence, including success at 0.
// Reuse the owner's existing private Flaw card and duplicate guards.
export async function recurringFlaws(doc,key,receipt){
  const entries=[]
  if(!receipt?.incomingFlaws?.length)return entries
  for(const option of options(doc,false)){
    if(!receipt.incomingFlaws.includes(signature(option)))continue
    entries.push(describeFlawEvent({option,label:receipt.label,key:key+'_flaw_'+await stableId(option.tag.id)}))
  }
  return entries
}

export function describeFlawEvent(row){
  return {key:row.key,signature:signature(row.option),name:row.option.flaw.name,trigger:tagDisplayName(row.option.tag),label:row.label}
}

// Receipt keys identify the occurrence and the individual Tag. Recheck the
// snapshot inside the guarded write, including after another Tag has applied.
export async function applyFlawEntries(doc,entries,validate){
  for(const entry of entries){
    if(!doc.isOwner || receiptInfo(doc,entry.key))continue
    const option=options(doc,false).find(row=>signature(row)===entry.signature)
    if(option && validate())await record(doc,option,entry.key,entry.label,validate,false)
  }
  return entries.filter(entry=>receiptInfo(doc,entry.key))
}
