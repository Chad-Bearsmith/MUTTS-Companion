// SRD 42 · Paying Skill Costs. Build one batch for the roll and all pools.
// Store the choice before the die, then settle after Critical effects.
import {isEffectActive} from '@mutts/core/library/skill-totals'
import {button,choose,field,promptActions,sheetDialog,showDialog} from './controls.js'
import {paymentChoices,defaultPayment} from './payment.js'
import {commitReceipt} from './card-receipt.js'
import {documentUpdate,effectOperations} from './cleanup.js'
import {checkCosts,currentScope,storedState,conditionGroups,withDamage} from './play.js'
import {matchesBinding,portableSources} from './conditions.js'

export async function fundingChoice(user,roll,automatic){
  if(!roll.payment || roll.payment.innate)return {}
  const choices=paymentChoices(user,roll).filter(c=>!c.disabled && c.id!=='paid' && c.id!=='critical' &&
    (roll.deploymentCombat ? c.claim===roll.payment.deployments?.find(d=>d.combat===roll.deploymentCombat)?.claim && c.claim : !c.claim))
  const preferred=defaultPayment(choices)??choices[0]
  if(!preferred)throw new Error('No payment available.')
  if(automatic || (choices.length===1 && !preferred.range))
    return {id:preferred.id,own:preferred.range?.min}
  const dialog=sheetDialog('Payment',user.name)
  const select=choose(dialog,'Payment',choices.map(c=>[c.id,c.label]))
  select.value=preferred.id
  const own=field(dialog,'Autonomous AP',0,'number')
  function refresh(){
    const range=choices.find(c=>c.id===select.value)?.range
    own.parentElement.hidden=!range
    if(range)Object.assign(own,{min:range.min,max:range.max,value:range.min,required:true})
  }
  select.onchange=refresh
  refresh()
  let result
  dialog.append(promptActions(dialog,button('Roll D100',()=>{
    const range=choices.find(c=>c.id===select.value)?.range
    if(range && !own.reportValidity())return
    result={id:select.value,...(range&&{own:own.valueAsNumber})}
    dialog.close()
  })))
  const closed=new Promise(resolve=>dialog.addEventListener('close',()=>resolve(result),{once:true}))
  showDialog(dialog)
  return closed
}

export function prepareDebit(user,roll){
  checkCosts(user,roll.costs,roll.skillId)
  const records=new Map(),updates=new Map(),operations=[],receipt=[]
  function edits(doc){
    if(!doc.isOwner)throw new Error('Ownership of the payment pool is required.')
    if(!updates.has(doc))updates.set(doc,{})
    return updates.get(doc)
  }
  function state(doc){
    if(!records.has(doc)){
      const stored=JSON.parse(doc.system.portable)
      const target=storedState(doc,stored)
      const live=currentScope(doc).state
      target.trackers=globalThis.structuredClone(live.trackers)
      target.ap=live.ap
      records.set(doc,{stored,target})
    }
    return records.get(doc).target
  }
  function spend(doc,amount){
    const target=state(doc)
    if(!Number.isSafeInteger(amount)||amount<0||target.ap==null||target.ap<amount)throw new Error('Review available AP.')
    target.ap-=amount
    receipt.push(amount+' AP · '+doc.name)
  }
  function count(id){
    const tracker=state(user).trackers.find(t=>t.id===id)
    if(!tracker?.count)throw new Error('No uses remaining.')
    receipt.push(tracker.name+' '+tracker.count+' → '+(--tracker.count))
  }
  const root=user.actor??user
  const p=roll.payment
  if(p?.innate)receipt.push('Innate · 0 AP')
  else if(p){
    const id=roll.criticalChoice==='free' && !roll.deploymentCombat?'critical':roll.funding.id
    const choice=paymentChoices(user,roll.deploymentCombat?{...roll,criticalChoice:undefined}:roll).find(c=>c.id===id&&!c.disabled)
    if(!choice||id==='paid')throw new Error('The selected payment is unavailable.')
    if(choice.doc)spend(choice.doc,p.amount)
    else if(choice.range){
      const n=roll.funding.own
      if(!Number.isSafeInteger(n)||n<choice.range.min||n>choice.range.max)throw new Error('Review the AP split.')
      spend(user,n)
      spend(root,p.amount-n)
    }else if(id==='free')count(p.counter)
    else {
      if(choice.claim)edits(root)['flags.mutts.deploymentUses.'+choice.claim]=true
      if(id==='stuntFree'&&p.stuntPool)edits(root)['flags.mutts.stuntedFreeUses.'+p.stuntPool]=choice.spent+1
      receipt.push(choice.receipt)
    }
  }
  if(roll.criticalChoice==='effort'){
    const payer=currentScope(user).state.ap==null?user.actor:user
    if(payer && state(payer).ap>0)spend(payer,1)
  }
  let effects
  for(const cost of roll.costs??[]){
    if(cost.kind==='counter')count(cost.counter)
    else if(cost.kind==='damage'){
      const target=state(user)
      const damage=target.damage+cost.amount
      if(!Number.isSafeInteger(damage))throw new Error('Damage out of range.')
      const next=withDamage(user,damage)
      if(next.defeated)target.ap=next.ap
      receipt.push('Damage '+target.damage+' → '+next.damage)
      Object.assign(target,{damage:next.damage,defeated:next.defeated})
    }else if(cost.kind==='boon'){
      effects??=globalThis.structuredClone(currentScope(user).state.effects)
      const sources=effects.filter(e=>!e.environment&&matchesBinding(e,cost.binding)&&isEffectActive(e))
      const [group]=conditionGroups(sources)
      if(!group || group.current<cost.amount)throw new Error('Insufficient Boon Magnitude.')
      receipt.push(cost.binding.name+' '+group.current+' → '+(group.current-cost.amount))
      for(const source of sources)source.current=Math.max(0,source.current-cost.amount)
    }else throw new Error('Unknown Skill cost.')
  }
  if(effects){
    operations.push(...effectOperations(user,portableSources(effects.filter(e=>e.static||e.current))))
    state(user).effects=[]
  }
  for(const [doc,{stored}] of records)edits(doc)['system.portable']=JSON.stringify(stored)
  for(const [doc,changes] of updates)if(doc!==user)operations.push(documentUpdate(doc,changes))
  return {changes:updates.get(user)??{},operations,details:receipt.join(' · ')}
}

export async function postPaidRoll(user,roll,id,data){
  if(roll.criticalChoiceRequired || !roll.funding)
    return globalThis.ChatMessage.create({...data,_id:id},{keepId:true})
  await commitReceipt(user,id+'_payment','Skill Cost',()=>{
    const debit=prepareDebit(user,roll)
    data.flags.mutts.rollCard.costReceipt=debit.details
    debit.operations.push({action:'create',documentName:'ChatMessage',keepId:true,data:[{...data,_id:id}]})
    return debit
  })
  return globalThis.game.messages.get(id)
}
