// Combat Rules → Action Points, Independent Tags, and Basics & Dice Rules → Criticals.
import {splitAPRange,independentPools} from '@mutts/core/library/skill-trackers'
import {cardRow,receiptLine,recordedOnCard} from './card-row.js'
import {button, choose, el} from './controls.js'
import {commitReceipt, stableId} from './card-receipt.js'
import {documentUpdate} from './cleanup.js'
import {currentScope, storedState} from './play.js'
import {readItem, reference} from './exchange.ts'
import {casterEncounter} from './turns.js'
import {phaseAt} from './combat-phases.js'

export function actionPointTerms(roll){
  if(!['Action','Reaction','Expertise','Untrained'].includes(roll.fn))return null
  const ap=roll.costs?.find(c=>c.kind==='ap')
  return {amount:ap?.manual?null:ap?.amount??1,...(roll.fn==='Reaction' && roll.innate && {innate:true})}
}

// Earlier cards could offer a Deployment payment after adding the Tag as a Stunt.
function hasPrintedDeployment(roll){
  return roll.fn==='Action' && roll.deployment && !roll.stuntTags?.includes('Deployment')
}

// A contribution is made outside combat. Charges, Uses, Damage and Boon
// costs still apply to the actual roller, even with no AP to fund.
export function nonAPCosts(costs=[]) {
  return costs.filter(c=>c.kind!=='ap' && !c.freeUse)
}

export async function preparePayment(roll,combats){
  const costs=roll.costs??[]
  const payment=actionPointTerms(roll)
  const free=costs.find(c=>c.freeUse)
  roll.costs=nonAPCosts(costs)
  if(!combats.length || !payment)return
  if(free)payment.counter=free.counter
  if(roll.stuntFreeLimit){
    const combat=casterEncounter(combats)
    const source=globalThis.fromUuidSync(roll.roller)
    const caster=combat.combatants.find(c=>c.actor?.uuid===(source?.actor??source)?.uuid && !c.token?.getFlag('mutts','independentItem'))
    if(caster){
      const turn=combat.getFlag('mutts','effectClock')?.[caster.id]?.count??0
      payment.stuntPool=await stableId([combat.id,caster.id,turn,roll.roller,roll.skillId].join('/'))
      payment.stuntLimit=roll.stuntFreeLimit
    }
  }else if(roll.stuntFreeUse)payment.stuntFreeUse=true
  if(hasPrintedDeployment(roll)){
    payment.deployments=[]
    for(const combat of combats.filter(c=>phaseAt(c,c.round).mode==='deployment')){
      payment.deployments.push({combat:combat.id,claim:await stableId([combat.id,roll.roller,roll.skillId].join('/'))})
    }
  }
  roll.payment=payment
}

export function paymentPools(user){
  if(user.documentName!=='Item')return [user]
  const pools=independentPools(reference,readItem(user).entry)
  return [...(pools.own?[user]:[]),...(pools.parent?[user.actor]:[])]
}

export function canUseDeployment(combat,root,claim){
  return Boolean(combat?.started && phaseAt(combat,combat.round).mode==='deployment' &&
    combat.getFlag('mutts','deploymentReview')==='open' &&
    !root.getFlag('mutts','deploymentPassed')?.[combat.id] && !root.getFlag('mutts','deploymentUses')?.[claim])
}

export function paymentChoices(user,roll,combat){
  const p=roll.payment,root=user.actor??user
  const options=[]
  if(Number.isSafeInteger(p.amount) && p.amount>0){
    const permitted=paymentPools(user)
    for(const doc of permitted){
      const ap=currentScope(doc,undefined,combat).state.ap
      options.push({id:'ap/'+doc.uuid,label:doc.name+' · '+(ap??0)+' AP',receipt:'Spent '+p.amount+' AP · '+doc.name,
        doc,disabled:ap==null || ap<p.amount})
    }
    if(permitted.length===2){
      const range=splitAPRange(p.amount,currentScope(user,undefined,combat).state.ap??0,currentScope(root,undefined,combat).state.ap??0)
      if(range)options.push({id:'split',label:'Split Between Both',receipt:'Paid '+p.amount+' AP',range})
    }
  }
  if(p.stuntPool){
    const spent=root.getFlag('mutts','stuntedFreeUses')?.[p.stuntPool]??0
    const left=Math.max(0,p.stuntLimit-spent)
    options.push({id:'stuntFree',disabled:!left,label:'Stunted Free Use · '+left+' Remaining',receipt:'Used Stunted Free Use · 0 AP',spent})
  }else if(p.stuntFreeUse)options.push({id:'stuntFree',label:'Free Use · This Roll Only',receipt:'Used Stunted Free Use · 0 AP'})
  if(p.counter){
    const left=currentScope(user,undefined,combat).state.trackers.find(t=>t.id===p.counter)?.count??0
    options.push({id:'free',label:'Free Use · '+left+' Remaining',receipt:'Spent 1 Free Use',disabled:left<1})
  }
  for(const {combat,claim} of (hasPrintedDeployment(roll)?p.deployments:undefined)??[]){
    const encounter=globalThis.game.combats.get(combat)
    if(!canUseDeployment(encounter,root,claim))continue
    options.push({id:'deploy/'+claim,claim,label:'Deployment · End of Round'+(p.deployments.length>1?' · '+encounter.name:''),
      receipt:'Used Deployment · 0 AP'})
  }
  if(roll.critical && roll.degrees>=0 && (!roll.criticalChoiceRequired || roll.criticalChoice==='free'))options.push({id:'critical',label:'No Effort · Critical Success',receipt:'No Effort · 0 AP'})
  options.push({id:'paid',label:'Already Paid',receipt:'Already Paid'})
  return roll.criticalChoice==='free'?options.filter(o=>o.id==='critical'):options
}

// Skill Rules → Paying costs. A future Critical or an Already Paid receipt
// cannot finance a roll. Deployment and free uses still have their ordinary limits.
export function canFund(user,roll){
  return !roll.payment || roll.payment.innate || paymentChoices(user,roll).some(c=>
    c.id!=='paid' && c.id!=='critical' && !c.disabled)
}

async function settle(user,roll,key,choice,extraOperations=[]){
  const root=user.actor??user
  await commitReceipt(root,key,choice.receipt,()=>{
    if(!user.isOwner)throw new Error('Only an owner or GM can settle this cost.')
    const live=paymentChoices(user,roll).find(c=>c.id===choice.id)
    if(!live || live.disabled)throw new Error('This payment is unavailable. Review the current balance.')
    let details=live.receipt
    const changes={},operations=[...extraOperations]
    if(live.id==='stuntFree' && roll.payment.stuntPool){
      changes['flags.mutts.stuntedFreeUses.'+roll.payment.stuntPool]=live.spent+1
      details='Stunted Free Uses · '+(roll.payment.stuntLimit-live.spent)+' → '+(roll.payment.stuntLimit-live.spent-1)
    }
    if(live.claim)changes['flags.mutts.deploymentUses.'+live.claim]=true
    if(live.range){
      const own=choice.own
      if(!Number.isSafeInteger(own) || own<live.range.min || own>live.range.max)throw new Error('Review the AP split and current balances.')
      const lines=[]
      for(const [doc,cost] of [[user,own],[root,roll.payment.amount-own]]){
        const stored=JSON.parse(doc.system.portable), state=storedState(doc,stored)
        const before=currentScope(doc).state.ap
        state.ap=before-cost
        lines.push(doc.name+' · Action Points '+before+' → '+state.ap)
        const update={'system.portable':JSON.stringify(stored)}
        if(doc===root)Object.assign(changes,update)
        else operations.push(documentUpdate(doc,update))
      }
      details=lines.join(' · ')
    }
    if(live.doc || live.id==='free'){
      const doc=live.doc??user
      if(!doc.isOwner)throw new Error('You need ownership of the selected AP pool.')
      const stored=JSON.parse(doc.system.portable),state=storedState(doc,stored)
      if(live.doc){
        const before=currentScope(doc).state.ap
        state.ap=before-roll.payment.amount
        details=doc.name+' · Action Points '+before+' → '+state.ap
      }
      else{
        state.trackers=currentScope(doc).state.trackers
        const tracker=state.trackers.find(t=>t.id===roll.payment.counter)
        details=tracker.name+' · Free Uses '+tracker.count+' → '+(tracker.count-1)
        tracker.count--
      }
      const update={'system.portable':JSON.stringify(stored)}
      if(doc===root)Object.assign(changes,update)
      else operations.push(documentUpdate(doc,update))
    }
    return {changes,operations,value:live.receipt,details}
  },root.uuid,true)
}

// Commit the roll, the zero-AP payment, and its once-per-combat claim together.
export async function postDeploymentRoll(user,roll,id,data,combatId){
  const deployment=roll.payment?.deployments?.find(d=>d.combat===combatId)
  const choice=deployment && paymentChoices(user,roll).find(c=>c.claim===deployment.claim)
  if(!choice)throw new Error('This Deployment use is unavailable.')
  await settle(user,roll,id+'_payment',choice,[{action:'create',documentName:'ChatMessage',keepId:true,data:[{...data,_id:id}]}])
  return globalThis.game.messages.get(id)
}

export function defaultPayment(choices,criticalChoice){
  if(criticalChoice==='free')return choices.find(choice=>choice.id==='critical' && !choice.disabled)
  const free=choices.find(choice=>choice.id==='stuntFree' && !choice.disabled)??choices.find(choice=>choice.id==='free' && !choice.disabled)
  return free ?? choices.find(choice=>(choice.doc || choice.range) && !choice.disabled)
}

export function paymentView(message,roll){
  const user=globalThis.fromUuidSync(roll.roller),root=user?.actor??user
  const key=message.id+'_payment'
  const {node,body:area,update}=cardRow(key,'Action Point Cost',root?.getFlag('mutts','appliedCards')?.[key]||roll.payment.innate)
  node.dataset.paymentReview=''
  let preferred,previous
  function refresh(){
    const settled=root?.getFlag('mutts','appliedCards')?.[key] || recordedOnCard(message,key)
    const choices=roll.payment.innate || settled || !user?.isOwner || !root?.isOwner?[]:paymentChoices(user,roll)
    const signature=JSON.stringify([settled,choices.map(c=>[c.id,c.label,c.disabled,c.range])])
    if(signature===previous)return
    previous=signature
    area.replaceChildren()
    update(settled||roll.payment.innate,settled?'Applied':roll.payment.innate?'Innate · 0 AP':roll.payment.amount==null?'Review Cost':roll.payment.amount+' AP')
    if(roll.payment.innate || settled){
      if(settled && root?.isOwner)area.append(receiptLine(root,key,settled))
      else area.append(el('span',roll.payment.innate?'Innate Reaction · 0 AP':'Applied'))
      return
    }
    if(roll.payment.amount==null)area.append(el('span','Review Exhausting Cost'))
    if(!choices.length)return
    const select=choose(area,'Payment',[['','Choose Payment'],...choices.map(c=>[c.id,c.label])])
    select.options[0].disabled=true
    for(const [i,c] of choices.entries())select.options[i+1].disabled=!!c.disabled
    const selected=preferred===undefined ? defaultPayment(choices,roll.criticalChoice) : choices.find(c=>c.id===preferred && !c.disabled)
    select.value=selected?.id??''
    const split=choices.find(c=>c.range)
    const allocation=el('label','AP from '+user.name), own=el('input')
    if(split){
      own.type='number';own.min=split.range.min;own.max=split.range.max;own.value=split.range.min
      allocation.append(own);area.append(allocation)
      own.oninput=showChoice
    }
    const confirm=button('Confirm Payment',async()=>{
      const choice=choices.find(c=>c.id===select.value)
      if(!choice || choice.disabled)return
      await settle(user,roll,key,choice.range?{...choice,own:own.valueAsNumber}:choice)
      refresh()
    })
    const preview=el('div');preview.className='mc-live-values'
    function showChoice(){
      const choice=choices.find(c=>c.id===select.value)
      confirm.disabled=!choice
      allocation.hidden=!choice?.range
      let text=''
      if(choice?.range){
        confirm.disabled=!Number.isInteger(own.valueAsNumber)||!own.checkValidity()
        if(!confirm.disabled)text=root.name+' · '+(roll.payment.amount-own.valueAsNumber)+' AP'
      }
      if(choice?.doc){
        const before=currentScope(choice.doc).state.ap
        text='Action Points '+before+' → '+(before-roll.payment.amount)
      }else if(choice?.id==='free'){
        const before=currentScope(user).state.trackers.find(t=>t.id===roll.payment.counter)?.count??0
        text='Free Uses '+before+' → '+(before-1)
      }
      preview.hidden=!text;preview.textContent=text
    }
    select.onchange=()=>{preferred=select.value;showChoice()}
    area.append(preview,confirm);showChoice()
  }
  node.addEventListener('mutts-turn-refresh',refresh)
  refresh()
  return node
}
