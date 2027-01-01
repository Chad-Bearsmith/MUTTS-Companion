import {rollEncounter} from './roll-status.js'
import {combatFor} from './encounter.js'
import {canHoldAP} from './combat-phases.js'
// SRD 42 · Paying Skill Costs. Build one batch for the roll and all pools.
// Reserve payment with the die. Keep the funding component separate so a
// Critical can waive it without rolling back Damage, Charges or Boon costs.
import {button,choose,field,promptActions,sheetDialog,showDialog} from './controls.js'
import {paymentChoices,defaultPayment,paymentPools} from './payment.js'
import {commitReceipt} from './card-receipt.js'
import {rollBasis} from './roll-basis.js'
import {documentUpdate,effectOperations} from './cleanup.js'
import {checkCosts,currentScope,storedState,debitBoon,withDamage} from './play.js'
import {portableSources} from './conditions.js'

// A reserved use already includes the payment. For an older card, read
// the tentative balances in prepareDebit after applying its original cost.
// The GM can answer on a different Scene. Never borrow a pool from
// another encounter just because the same linked Actor appears there.
export function paymentEncounter(user,roll){
  const id=rollEncounter(roll)
  if(!id)return combatFor(user)
  const {combats,combat}=globalThis.game
  const recorded=combats?.get?.(id)??combats?.find?.(c=>c.id===id)??(combat?.id===id?combat:null)
  return recorded?.started && recorded.active!==false ? recorded : null
}

export function effortPools(user,roll,state){
  const combat=paymentEncounter(user,roll)
  if(!user || !canHoldAP(user,combat))return []
  return paymentPools(user).filter(doc=>{
    if(!doc?.isOwner || !canHoldAP(doc,combat))return false
    const balance=state?state(doc):currentScope(doc,undefined,combat).state
    return !balance.defeated && balance.ap>0
  })
}
export function effortPayer(user,selected,roll,state){
  const eligible=effortPools(user,roll,state)
  const payer=selected ? eligible.find(d=>d.uuid===selected) : eligible.length===1 && eligible[0]
  if(!eligible.length)throw new Error('No Action Points available to lose.')
  if(!payer)throw new Error('Choose an available AP pool.')
  if(!payer.isOwner)throw new Error('An owner of the AP pool must resolve this choice.')
  return payer
}

export async function fundingChoice(user,roll,automatic){
  if(!roll.payment || roll.payment.innate)return {}
  const choices=paymentChoices(user,roll).filter(c=>!c.disabled && c.id!=='paid' && c.id!=='critical' &&
    (roll.deploymentCombat ? c.claim===roll.payment.deployments?.find(d=>d.combat===roll.deploymentCombat)?.claim && c.claim : !c.claim))
  const preferred=defaultPayment(choices)??choices[0]
  if(!preferred)throw new Error('No payment available.')
  const fixed=!preferred.range||preferred.range.min===preferred.range.max
  if(automatic || (choices.length===1 && fixed))
    return {id:preferred.id,own:preferred.range?.min}
  const dialog=sheetDialog('Payment',user.name)
  const select=choose(dialog,'Payment',choices.map(c=>[c.id,c.label]))
  select.value=preferred.id
  const own=field(dialog,'Autonomous AP',0,'number')
  function refresh(){
    const range=choices.find(c=>c.id===select.value)?.range
    own.parentElement.hidden=!range||range.min===range.max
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
      const live=currentScope(doc,undefined,paymentEncounter(user,roll)).state
      target.trackers=globalThis.structuredClone(live.trackers)
      target.ap=live.ap
      records.set(doc,{stored,target})
    }
    return records.get(doc).target
  }
  const funding=[]
  function spend(doc,amount){
    const target=state(doc)
    if(!Number.isSafeInteger(amount)||amount<0||target.ap==null||target.ap<amount)throw new Error('Review available AP.')
    target.ap-=amount
    if(amount)funding.push({parent:doc!==user,amount})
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
    spend(effortPayer(user,roll.effortPayer,roll,state),1)
  }
  const costsAt=receipt.length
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
      const {before,after}=debitBoon(effects,cost)
      receipt.push(cost.binding.name+' '+before+' → '+after)
    }else throw new Error('Unknown Skill cost.')
  }
  if(effects){
    operations.push(...effectOperations(user,portableSources(effects.filter(e=>e.static||e.current))))
    state(user).effects=[]
  }
  for(const [doc,{stored}] of records)edits(doc)['system.portable']=JSON.stringify(stored)
  for(const [doc,changes] of updates)if(doc!==user)operations.push(documentUpdate(doc,changes))
  const value=roll.criticalChoiceRequired && !roll.criticalChoice ? {
    funding, costs:receipt.slice(costsAt), details:receipt.join(' · '),
    ...(roll.funding?.id==='free' && {counter:p.counter}),
    ...(roll.funding?.id==='stuntFree' && p.stuntPool && {stunt:p.stuntPool})
  } : true
  return {changes:updates.get(user)??{},operations,details:receipt.join(' · '),value}
}

export async function postPaidRoll(user,roll,id,data){
  // An out-of-combat Skill may have effects but no cost. Pin the declaration
  // in the same batch as its die, without creating a payment or spending AP.
  const basis=roll.effects?.length && ['Action','Reaction'].includes(roll.fn)?await rollBasis(roll):undefined
  if(!roll.funding && !basis)return globalThis.ChatMessage.create({...data,_id:id},{keepId:true})
  const key=roll.funding?'_payment':'_declaration'
  await commitReceipt(user,id+key,roll.funding?'Skill Cost':'Skill Declaration',()=>{
    const debit=roll.funding?prepareDebit(user,roll):{changes:{},operations:[]}
    if(basis)debit.review=()=>({rollBasis:basis})
    if(roll.funding && !roll.criticalChoiceRequired)data.flags.mutts.rollCard.costReceipt=debit.details
    debit.operations.push({action:'create',documentName:'ChatMessage',keepId:true,data:[{...data,_id:id}]})
    return debit
  })
  return globalThis.game.messages.get(id)
}

// Older worlds can have an unresolved refund for an absent Summon.
// Do not offer to apply it until the recorded payer has returned.
export function refundWaiting(user,roll,id){
  const paid=user?.getFlag?.('mutts','appliedCards')?.[id+'_payment']
  if(!paid?.funding?.length)return false
  const combat=paymentEncounter(user,roll)
  return paid.funding.some(({parent,amount})=>amount && !canHoldAP(parent?user.actor:user,combat))
}

// Settle against the document receipt, never against mutable chat amounts.
// A pre-reservation card from an older world still needs its original debit.
export function settleDebit(user,roll,id,choice,selectedPool){
  const paid=user.getFlag('mutts','appliedCards')?.[id+'_payment']
  if(!paid)return prepareDebit(user,{...roll,criticalChoice:choice,effortPayer:selectedPool})
  if(!Array.isArray(paid.funding))throw new Error('Review the original Skill payment.')
  const changes={},operations=[]
  const waived=choice==='free'&&!roll.deploymentCombat&&!roll.payment?.innate
  const details=waived?['No Effort · 0 AP',...paid.costs]:[paid.details]
  function update(doc,patch){
    if(doc===user)Object.assign(changes,patch)
    else operations.push(documentUpdate(doc,patch))
  }
  const pools=waived?[...paid.funding]:[]
  if(waived && paid.counter)pools.push({parent:false,amount:0})
  if(choice==='effort')pools.push({parent:effortPayer(user,selectedPool,roll)!==user,amount:-1})
  const combat=paymentEncounter(user,roll)
  for(const {parent,amount} of pools){
    const doc=parent?user.actor:user
    if(!doc?.isOwner)throw new Error('Ownership of the payment pool is required.')
    if(amount && (!combat || !canHoldAP(doc,combat)))
      throw new Error('Review participation in the original combat before settling AP.')
    const stored=JSON.parse(doc.system.portable)
    const target=storedState(doc,stored),live=currentScope(doc,undefined,combat).state
    if(waived && paid.counter){
      target.trackers=globalThis.structuredClone(live.trackers)
      const tracker=target.trackers.find(t=>t.id===paid.counter)
      if(tracker)tracker.count=Math.min(tracker.resetTo??Number.MAX_SAFE_INTEGER,tracker.count+1)
    }
    if(amount<0 && (live.defeated || !(live.ap>0)))throw new Error('No Action Points available to lose.')
    if(live.ap!=null && !live.defeated && amount){
      target.ap=Math.max(0,live.ap+amount)
      if(!Number.isSafeInteger(target.ap))throw new Error('Action Points out of range.')
      if(amount<0 && live.ap>0)details.push('Overextended Effort −1 AP'+(user.actor?' · '+doc.name:''))
    }
    update(doc,{'system.portable':JSON.stringify(stored)})
  }
  if(waived && paid.stunt){
    const root=user.actor??user
    const n=root.getFlag('mutts','stuntedFreeUses')?.[paid.stunt]??0
    update(root,{['flags.mutts.stuntedFreeUses.'+paid.stunt]:Math.max(0,n-1)})
  }
  return {changes,operations,details:details.filter(Boolean).join(' · ')}
}
