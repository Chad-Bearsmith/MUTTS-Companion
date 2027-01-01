import { deleteField } from './field-deletion.js'
import {refundWaiting,settleDebit,effortPayer,effortPools,paymentEncounter} from './skill-debit.js'
// Basics & Dice Rules → Criticals. Specific roll tables provide their own consequences.
import {gmChoosesCritical,rollExpired,rollEncounter} from './roll-status.js'
import {affectedCharacters} from './group-check.js'
import {commitReceipt} from './card-receipt.js'
import {documentUpdate} from './cleanup.js'
import {currentScope,storedState} from './play.js'
import {button,choose,el} from './controls.js'

const success={double:'Double the Outcome',free:'No Effort',flair:'Flair · Advantage on Next Roll',unhindered:'Without Hindrance'}
const failure={double:'Double the Failure',effort:'Overextended Effort · Lose 1 AP',misery:'Fail Miserably · Disadvantage on Next Roll',complication:'Narrative Complication'}
// Criticals · keep old receipts readable. New choices must have a real AP
// consequence, including when a chat card is reopened or a GM answers later.
export function criticalOptions(doc,roll,group,pools){
  const options={...(roll.degrees<0?failure:success)}
  const combat=!group && !roll.deploymentCombat && (rollEncounter(roll) || roll.payment)
  if(!combat || roll.payment?.innate || !roll.payment)delete options.free
  if(options.effort && (!combat || !(pools??effortPools(doc,roll)).length))delete options.effort
  return options
}

export function nextModes(doc){
  const modes=doc?.getFlag?.('mutts','nextRollModes')??{}
  return {ids:Object.keys(modes),nextAdvantage:Object.values(modes).includes('advantage'),nextDisadvantage:Object.values(modes).includes('disadvantage')}
}
// Older cards can have an applied Actor receipt but lack the corresponding message flag.
const repairing=new WeakSet()
export function reviewedCritical(message,roll){
  if(!roll.criticalChoiceRequired || roll.criticalChoice)return roll
  const doc=globalThis.fromUuidSync(roll.roller)
  const key=message.id+'_critical'
  const receipt=doc?.getFlag('mutts','cardReceipts')?.[key]
  if(!receipt?.label || receipt.recipient!==roll.roller || !doc.getFlag('mutts','appliedCards')?.[key] ||
     message.getFlag('mutts','history')?.[receipt.transaction]?.key!==key)return roll
  const options=roll.degrees<0?failure:success
  const choice=Object.keys(options).find(key=>options[key]===receipt.label)
  if(!choice)return roll
  if(!repairing.has(message) && (globalThis.game.user.isActiveGM || (!globalThis.game.users.activeGM && message.isAuthor))){
    repairing.add(message)
    message.update({'flags.mutts.rollCard.criticalChoice':choice},{muttsRecoveredCritical:true}).catch(error=>globalThis.console.warn('MUTTS Critical choice recovery:',error)).finally(()=>repairing.delete(message))
  }
  return {...roll,criticalChoice:choice}
}

export function criticalControl(message,roll,delegate){
  const doc=globalThis.fromUuidSync(roll.roller)
  const options=roll.degrees<0?failure:success
  const section=el('section')
  section.className='mc-action-body'
  section.append(el('strong','Critical Choice'))
  if(roll.criticalChoice){
    section.append(el('div',options[roll.criticalChoice]))
    if(roll.criticalRecipients?.length)section.append(el('small','Affected · '+roll.criticalRecipients.join(', ')))
    if(roll.criticalChoice==='double')section.append(el('small','Degrees after Critical choice · '+2*roll.degrees+'. If Degrees do not matter, double the narrative outcome.'))
    if(roll.criticalChoice==='unhindered')section.append(el('small','Ignore negative narrative consequences only.'))
    if(roll.criticalChoice==='complication')section.append(el('small','The GM determines the narrative complication.'))
    return section
  }
  const group=message.author?.isGM && message.getFlag('mutts','groupRoll')
  const {user,users}=globalThis.game
  const gm=user.isGM
  const pending=group?.initiator && roll.pendingCritical
  const roller=group && users.get(group.rows.find(row=>row.actor===group.chosen)?.user)
  if(pending)section.append(el('div',options[pending]))
  section.dataset.resolutionPending=''
  function allowed(){
    if(!doc?.isOwner)return false
    if(pending || gmChoosesCritical(roll))return gm
    if(group)return Boolean(delegate) || (gm && (roller===user || !roller?.active))
    return message.isAuthor || (message.blind && gm)
  }
  if(!allowed()){section.append(el('p',pending?'Awaiting GM Selection':gmChoosesCritical(roll)?'Awaiting GM Choice':'Awaiting Roller’s Choice'));return section}
  const select=!pending && choose(section,'Outcome',[])
  const refundNote=el('small','No Effort requires the original AP payer to return to the same combat.')
  refundNote.hidden=true
  section.append(refundNote)
  let pools=[],pool
  function refresh(){
    const previous=select.value, payer=pool?.value
    pools=!group && roll.degrees<0 && !roll.deploymentCombat ? effortPools(doc,roll) : []
    const choices=criticalOptions(doc,roll,group,pools)
    refundNote.hidden=!choices.free || !refundWaiting(doc,roll,message.id)
    if(!refundNote.hidden)delete choices.free
    select.replaceChildren(new Option('Choose an Outcome',''),...Object.entries(choices).map(([key,label])=>new Option(label,key)))
    if(Object.hasOwn(choices,previous))select.value=previous
    pool?.parentElement.remove()
    pool=undefined
    if(pools.length>1){
      const combat=paymentEncounter(doc,roll)
      pool=choose(section,'Lose 1 AP from',[['','Choose a pool'],...pools.map(p=>[p.uuid,p.name+' · '+currentScope(p,undefined,combat).state.ap+' AP'])])
      select.parentElement.after(pool.parentElement)
      if(pools.some(p=>p.uuid===payer))pool.value=payer
      pool.parentElement.hidden=select.value!=='effort'
    }
    if(previous==='effort' && payer && !pools.some(p=>p.uuid===payer))select.value=''
  }
  if(select){
    select.onchange=()=>{if(pool)pool.parentElement.hidden=select.value!=='effort'}
    refresh()
    if(!group && (roll.degrees<0 || roll.payment) && !roll.deploymentCombat){
      section.dataset.paymentReview=''
      section.addEventListener('mutts-turn-refresh',refresh)
    }
  }
  const boxes=[]
  if(group?.initiator && gm){
    section.append(el('strong','Affected Characters'))
    for(const row of group.rows){
      const label=el('label'),box=el('input')
      label.className='mc-critical-member'
      box.type='checkbox'
      box.value=row.actor
      box.checked=row.actor===group.initiator
      label.append(box,el('span',row.name))
      section.append(label)
      boxes.push(box)
    }
  }else if(group)section.append(el('small',group.initiator?'The GM chooses affected Characters.':'Applies to all participating Characters.'))
  section.append(button('Confirm Critical Choice',async()=>{
    const choice=pending || select.value
    if(delegate)return delegate(choice)
    await commitCritical(message,roll,choice,allowed,boxes.filter(b=>b.checked).map(b=>b.value),pool?pool.value:pools[0]?.uuid)
  }))
  return section
}

export function consumeRollModes(message){
  const roll=message.getFlag('mutts','rollCard')
  if(!message.isAuthor || !roll?.roller || (!roll.usedNextModes?.length && !(roll.apRecipient && roll.critical && roll.degrees<0)))return
  const doc=globalThis.fromUuidSync(roll.roller)
  if(!doc?.isOwner)return
  const ids=nextModes(doc).ids.filter(id=>roll.usedNextModes?.includes(id))
  const changes=Object.fromEntries(ids.map(id=>['flags.mutts.nextRollModes.'+id,deleteField()]))
  if(roll.apRecipient && roll.critical && roll.degrees<0)changes['flags.mutts.nextRollModes.'+message.id]='disadvantage'
  if(Object.keys(changes).length)return doc.update(changes)
}

// Group cards are GM-authored. The active GM validates a roller's request
// before calling the same guarded receipt transaction as an ordinary Critical.
export async function commitCritical(message,roll,choice,allowed,selected,selectedPool){
  const doc=globalThis.fromUuidSync(roll.roller)
  const options=roll.degrees<0?failure:success
  if(!Object.hasOwn(options,choice))throw new Error('Choose a Critical outcome.')
  const group=message.author?.isGM && message.getFlag('mutts','groupRoll')
  function check(){
    const live=message.getFlag('mutts','rollCard')
    if(rollExpired(live??roll))throw new Error('This roll has expired.')
    if(!Object.hasOwn(criticalOptions(doc,live??roll,group),choice) && !live?.pendingCritical)
      throw new Error('Review the available Critical outcomes.')
    if(live && gmChoosesCritical(live) && !globalThis.game.user.isGM)throw new Error('Awaiting GM Choice.')
    if(!allowed() || live?.criticalChoice || live?.pendingCritical!==roll.pendingCritical ||
      (live?.pendingCritical && live.pendingCritical!==choice))throw new Error('Review the latest Critical choice.')
    if(group && (!globalThis.game.user.isGM || group.phase!=='result'))throw new Error('The GM must resolve this roll.')
  }
  // A delegated success fixes the player's choice before the GM selects participants.
  if(group?.initiator && selected===undefined){
    check()
    if(roll.pendingCritical)throw new Error('Awaiting GM selection.')
    return message.setFlag('mutts','rollCard.pendingCritical',choice)
  }
  await commitReceipt(doc,message.id+'_critical',options[choice],()=>{
    check()
    const targets=group?affectedCharacters(group,selected).map(row=>globalThis.game.actors.get(row.actor)):[doc]
    if(targets.some(target=>!target?.isOwner))throw new Error('An affected Character is unavailable.')
    const result={'flags.mutts.rollCard.criticalChoice':choice}
    const debit=roll.funding?settleDebit(doc,roll,message.id,choice,selectedPool):null
    if(debit)result['flags.mutts.rollCard.costReceipt']=debit.details
    if(group)result['flags.mutts.rollCard.criticalRecipients']=targets.map(target=>target.name)
    if(roll.pendingCritical)result['flags.mutts.rollCard.pendingCritical']=deleteField()
    const changes=debit?.changes??{},operations=[documentUpdate(message,result),...(debit?.operations??[])]
    function update(target,data){
      if(target===doc)Object.assign(changes,data)
      else operations.push(documentUpdate(target,data))
    }
    for(const target of targets){
      if(choice==='misery'||choice==='flair')
        update(target,{['flags.mutts.nextRollModes.'+message.id]:choice==='flair'?'advantage':'disadvantage'})
      if(choice!=='effort'||debit)continue
      const payer=effortPayer(target,selectedPool,roll)
      if(payer){
        const stored=JSON.parse(payer.system.portable),state=storedState(payer,stored)
        if(!(state.ap>0))throw new Error('No Action Points available to lose.')
        state.ap--
        update(payer,{'system.portable':JSON.stringify(stored)})
      }
    }
    return {changes,operations,review:()=>({criticalChoice:choice})}
  })
}
