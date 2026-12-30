// Flaw Tags → N On / N When. The table declares the triggering event.
import {canMatchWhen} from '@mutts/core/library/flaw-events'
import {tagVariableValue} from '@mutts/core/library/reference'
import {tagDisplayName} from '@mutts/core/domain/bound-name'
import {matchesIncoming,matchesUse,effectIndex,skillOutcome} from './flaw-triggers.js'
import {addResolutionButton} from './card-prompt.js'
import {receiptLine} from './card-row.js'
import {button,choose,el} from './controls.js'
import {tagId} from './declarations.js'
import {currentScope,storedState} from './play.js'
import {readItem} from './exchange.ts'
import {commitReceipt,stableId} from './card-receipt.js'
import {effectOperations} from './cleanup.js'
import {portableSources} from './conditions.js'

function options(doc,activeOnly=true){
  if(doc?.type==='environment')return []
  const {state,record}=currentScope(doc)
  const flaws=[...record.sheet.flaws,...(doc.documentName==='Item'?readItem(doc).entry.entity?.flaws??[]:[])]
  return flaws.flatMap(flaw=>{
    const source=state.effects.find(e=>e.id==='auto:'+flaw.id+'/'+flaw.bane?.id)
    if(!source || (activeOnly && (!source.active || source.eligibility==='inactive' || source.eligibility==='table' && !source.conditionConfirmed)))return []
    return flaw.tags.filter(t=>/^flaw\.n-(on|when)-/.test(tagId(t))).flatMap(tag=>{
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
  return options(doc).filter(({tag})=>matchesUse(tagId(tag),tagVariableValue(tag,'X'),
    {summoned:true,skillName:entry.name})).map(({flaw,n})=>flaw.name+' (+'+n+')')
}

export async function snapshotUses(doc,roll){
  if(!doc?.isOwner || !doc.system?.portable)return []
  const rules=options(doc).filter(({tag})=>{
    const id=tagId(tag),x=tagVariableValue(tag,'X')
    return matchesUse(id,x,roll,'success',tag.whenTarget) || matchesUse(id,x,roll,'failure',tag.whenTarget)
  })
  return Promise.all(rules.map(option=>stableId(signature(option))))
}

// SRD · When Summon. Record a Flaw occurrence independently of Reaction events.
export async function recordSummon(operations,owner,entry,declaration){
  const summon={roller:owner.uuid,skillName:entry.name,name:entry.name,summoned:true,effects:[]}
  summon.flawUses=await snapshotUses(owner,summon)
  if(!summon.flawUses.length)return
  if(declaration){
    declaration.data[0].flags.mutts.summon=summon
    return
  }
  const data=globalThis.ChatMessage.applyMode({
    speaker:globalThis.ChatMessage.getSpeaker({actor:owner}),
    content:el('p','Summon · '+entry.name).outerHTML,flags:{mutts:{summon}},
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
    return {flawEvent:true,changes:{'system.portable':JSON.stringify(stored)},operations:effectOperations(doc,portableSources(state.effects)),details:live.flaw.name+' · '+tagDisplayName(live.tag)+' · '+eventLabel+' · Static Magnitude '+(effect.baseline-live.n)+' → '+effect.baseline}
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
  const outcome=skillOutcome(roll,results,complete)
  const roller=globalThis.fromUuidSync(roll.roller)
  if(roller?.isOwner && roll.flawUses?.length){
    for(const option of options(roller,false)){
      if(!matchesUse(tagId(option.tag),tagVariableValue(option.tag,'X'),roll,outcome,option.tag.whenTarget))continue
      if(roll.flawUses.includes(await stableId(signature(option))))rows.push({doc:roller,option,event:message.id,label:roll.skillName??roll.name})
    }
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

export function liveFlaw(doc,entry){
  return options(doc,false).find(option=>signature(option)===entry.signature)
}

export function confirmFlaw(doc,option,entry,validate){
  return record(doc,option,entry.key,entry.label,validate,false)
}

const confirming=new Set()

export function cardFlawEvents(message,roll,getHistory,complete){
  const host=el('div')
  host.hidden=true
  if(!roll.effects?.length && !roll.flawUses?.length && !Object.values(message.getFlag('mutts','history')??{}).some(r=>r.key.includes('_flaw_')))return host
  host.dataset.flawEvents=''
  host.dataset.sceneRecipients=''
  let revision=0,displayed
  async function candidates(){
    const history=getHistory()
    const rows=await matchingFlawEvents(message,roll,history,complete())
    return {rows:rows.filter(r=>!r.doc.getFlag('mutts','appliedCards')?.[r.key]),history}
  }
  async function render(){
    const current=++revision
    const {rows,history}=await candidates()
    if(current!==revision)return
    const saved=history.filter(r=>r.info?.flawEvent || /_flaw_[a-f0-9]{16}$/.test(r.key))
    const view=JSON.stringify([rows.map(r=>[r.doc.uuid,r.key,r.doc.name,r.option.flaw.name,signature(r.option),r.label]),
      saved.map(r=>[r.key,r.uuid,r.name,r.info?.transaction,r.info?.details])])
    if(view===displayed)return
    displayed=view
    const previous=host.firstElementChild,selection=host.querySelector('select')?.value
    const expanded=previous?.open && (rows.length || !host.querySelector('select'))
    host.replaceChildren();host.hidden=!rows.length && !saved.length
    if(host.hidden)return
    const section=el('details');section.className='mc-action'
    section.open=Boolean(expanded)
    section.classList.toggle('mc-applied',!rows.length && saved.length>0)
    const heading=el('summary');heading.append(el('strong',rows.length?'Record Flaw Event':'Flaw Events'))
    if(saved.length)heading.append(el('small','✓ Applied · '+saved.length))
    section.append(heading)
    const body=el('div');body.className='mc-action-body';section.append(body)
    for(const receipt of saved){
      if(receipt.doc)body.append(receiptLine(receipt.doc,receipt.key))
      else body.append(el('small',receipt.info?.details??'Flaw Event Applied'))
    }
    if(rows.length){
      const choices=rows.map(r=>[r.doc.uuid+'/'+r.key,r.doc.name+' · '+r.option.flaw.name+' · '+tagDisplayName(r.option.tag)+' · '+r.label])
      const select=choose(body,'Qualifying Event',choices)
      if(choices.some(([id])=>id===selection))select.value=selection
      body.append(button('Confirm Event',async()=>{
        const chosen=rows[select.selectedIndex]
        const identity=chosen.doc.uuid+'/'+chosen.key
        if(confirming.has(identity))return
        confirming.add(identity)
        try{
          const live=await candidates()
          if(!live.rows.some(r=>r.doc.uuid===chosen.doc.uuid && r.key===chosen.key && signature(r.option)===signature(chosen.option)))throw new Error('This Flaw event is no longer available.')
          await record(chosen.doc,chosen.option,chosen.key,chosen.label,()=>completeFor(chosen),false)
        }finally{
          confirming.delete(identity)
          await render()
        }
      }))
    }
    host.append(section)
    const card=host.closest('.message-content .mutts-chat')
    if(rows.length && card)addResolutionButton(message,card)
  }
  function completeFor(row){
    if(!host.isConnected || !message.isContentVisible || !row.doc.isOwner)return false
    if(row.event!==message.id)return Boolean(row.doc.getFlag('mutts','cardReceipts')?.[row.event]?.incomingFlaws?.includes(signature(row.option)))
    const results=getHistory().filter(r=>effectIndex(message.id,r.key,roll)!==undefined)
    return matchesUse(tagId(row.option.tag),tagVariableValue(row.option.tag,'X'),roll,skillOutcome(roll,results,complete()))
  }
  host.addEventListener('mutts-recipients-changed',render)
  void render()
  return host
}
