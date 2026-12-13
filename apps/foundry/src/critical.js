// Basics & Dice Rules → Criticals. Specific roll tables provide their own consequences.
import {commitReceipt} from './card-receipt.js'
import {documentUpdate} from './cleanup.js'
import {currentScope,storedState} from './play.js'
import {button,choose,el} from './controls.js'

const success={double:'Double the Outcome',free:'No Effort',flair:'Flair · Advantage on Next Roll',unhindered:'Without Hindrance'}
const failure={double:'Double the Failure',effort:'Overextended Effort · Lose 1 AP',misery:'Fail Miserably · Disadvantage on Next Roll',complication:'Narrative Complication'}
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
    if(roll.criticalChoice==='double')section.append(el('small','Degrees after Critical choice · '+2*roll.degrees+'. If Degrees do not matter, double the narrative outcome.'))
    if(roll.criticalChoice==='unhindered')section.append(el('small','Ignore negative narrative consequences only.'))
    if(roll.criticalChoice==='complication')section.append(el('small','The GM determines the narrative complication.'))
    return section
  }
  section.dataset.resolutionPending=''
  const allowed=()=>doc?.isOwner && (roll.degrees<0?globalThis.game.user.isGM:Boolean(delegate) || message.isAuthor || (message.blind && globalThis.game.user.isGM))
  if(!allowed()){section.append(el('p',roll.degrees<0?'Awaiting GM Choice':'Awaiting Roller’s Choice'));return section}
  const select=choose(section,'Outcome',[['','Choose an Outcome'],...Object.entries(options)])
  section.append(button('Confirm Critical Choice',async()=>{
    const choice=select.value
    if(delegate)return delegate(choice)
    await commitCritical(message,roll,choice,allowed)
  }))
  return section
}

export function consumeRollModes(message){
  const roll=message.getFlag('mutts','rollCard')
  if(!message.isAuthor || !roll?.roller || (!roll.usedNextModes?.length && !(roll.apRecipient && roll.critical && roll.degrees<0)))return
  const doc=globalThis.fromUuidSync(roll.roller)
  if(!doc?.isOwner)return
  const ids=nextModes(doc).ids.filter(id=>roll.usedNextModes?.includes(id))
  const changes=Object.fromEntries(ids.map(id=>['flags.mutts.nextRollModes.-='+id,null]))
  if(roll.apRecipient && roll.critical && roll.degrees<0)changes['flags.mutts.nextRollModes.'+message.id]='disadvantage'
  if(Object.keys(changes).length)return doc.update(changes)
}

// Group cards are GM-authored. The active GM validates a roller's request
// before calling the same guarded receipt transaction as an ordinary Critical.
export async function commitCritical(message,roll,choice,allowed){
  const doc=globalThis.fromUuidSync(roll.roller)
  const options=roll.degrees<0?failure:success
  if(!Object.hasOwn(options,choice))throw new Error('Choose a Critical outcome.')
  await commitReceipt(doc,message.id+'_critical',options[choice],()=>{
    if(!allowed() || message.getFlag('mutts','rollCard')?.criticalChoice)throw new Error('This choice is already resolved.')
    const changes={}, operations=[documentUpdate(message,{'flags.mutts.rollCard.criticalChoice':choice})]
    if(choice==='misery'||choice==='flair')changes['flags.mutts.nextRollModes.'+message.id]=choice==='flair'?'advantage':'disadvantage'
    if(choice==='effort'){
      const payer=currentScope(doc).state.ap==null?doc.actor:doc
      if(payer && !payer.isOwner)throw new Error('An owner of the AP pool must resolve this choice.')
      if(payer){
        const stored=JSON.parse(payer.system.portable),state=storedState(payer,stored)
        state.ap=Math.max(0,(state.ap??0)-1)
        const update={'system.portable':JSON.stringify(stored)}
        if(payer===doc)Object.assign(changes,update)
        else operations.push(documentUpdate(payer,update))
      }
    }
    return {changes,operations}
  })
}
