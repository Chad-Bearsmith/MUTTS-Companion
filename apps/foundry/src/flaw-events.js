// Flaw Tags → N On / N When. The table declares the triggering event.
import {tagVariableValue} from '@mutts/core/library/reference'
import {tagDisplayName} from '@mutts/core/domain/bound-name'
import {button,choose,el} from './controls.js'
import {tagId} from './declarations.js'
import {currentScope,storedState} from './play.js'
import {readItem} from './exchange.ts'
import {commitReceipt,stableId} from './card-receipt.js'
import {effectOperations} from './cleanup.js'
import {portableSources} from './conditions.js'

function options(doc){
  const {state,record}=currentScope(doc)
  const flaws=[...record.sheet.flaws,...(doc.documentName==='Item'?readItem(doc).entry.entity?.flaws??[]:[])]
  return flaws.flatMap(flaw=>{
    const source=state.effects.find(e=>e.id==='auto:'+flaw.id+'/'+flaw.bane?.id)
    if(!source?.active || source.eligibility==='inactive' || source.eligibility==='table' && !source.conditionConfirmed)return []
    return flaw.tags.filter(t=>/^flaw\.n-(on|when)-/.test(tagId(t))).flatMap(tag=>{
      const n=Number(tagVariableValue(tag,'N'))
      return Number.isSafeInteger(n)&&n>0?[{flaw,tag,n,source}]:[]
    })
  })
}

export function flawEvents(doc,eventId){
  if(!doc?.isOwner)return
  const rows=options(doc)
  if(!rows.length)return
  const section=el('details');section.className='mc-action'
  section.append(el('summary','Record Flaw Event'))
  const select=choose(section,'Qualifying Event',rows.map(({tag,flaw,n})=>[tag.id,flaw.name+' · '+tagDisplayName(tag)+' (+'+n+')']))
  section.append(button('Confirm Event',async()=>{
    const selected=rows.find(r=>r.tag.id===select.value)
    const key=eventId?eventId+'_flaw_'+await stableId(selected.tag.id):crypto.randomUUID()
    await commitReceipt(doc,key,selected.flaw.name,()=>{
      const live=options(doc).find(r=>r.tag.id===selected.tag.id && r.n===selected.n)
      if(!live)throw new Error('The Flaw changed. Review its trigger again.')
      const {state}=currentScope(doc),stored=JSON.parse(doc.system.portable),target=storedState(doc,stored)
      const id=live.flaw.id
      const tracker=target.trackers.find(t=>t.id===id)
      if(tracker)tracker.count+=live.n
      else target.trackers.push({id,name:live.flaw.name+' Magnitude Increase',skillName:live.flaw.name,skillId:live.flaw.id,count:live.n,scope:'Combat or scene',resetTo:0})
      const effect=state.effects.find(e=>e.id===live.source.id)
      effect.current+=live.n;effect.baseline+=live.n
      if(!Number.isSafeInteger(effect.baseline)||!Number.isSafeInteger(effect.current))throw new Error('Magnitude out of range.')
      target.effects=[]
      return {changes:{'system.portable':JSON.stringify(stored)},operations:effectOperations(doc,portableSources(state.effects)),details:tagDisplayName(live.tag)+' · Static Magnitude '+effect.baseline}
    })
    globalThis.ui.notifications.info('Recorded '+selected.flaw.name+' · +'+selected.n+' Magnitude.')
  }))
  return section
}
