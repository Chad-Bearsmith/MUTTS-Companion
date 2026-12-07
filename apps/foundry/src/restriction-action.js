import {boundRestriction} from '@mutts/core/library/build-cost'
import {tagDisplayName} from '@mutts/core/domain/bound-name'
import {findLinkedTag,tagVariableValue} from '@mutts/core/library/reference'
import {reference} from './exchange.ts'
import {rollProfile} from './chat-card.js'
import {button,el,field,promptActions,sheetDialog,showDialog} from './controls.js'

// X Activation and X Summon apply the bound Restriction to the enabling action.
export async function restrictionAction(entry,id,payer,title,otherBoons=[]){
  const wrappers=entry.tags.filter(t=>findLinkedTag(reference,t)?.id===id)
  if(!wrappers.length)return []
  const printed=wrappers.map(t=>t.nestedTag?tagDisplayName(t.nestedTag):tagVariableValue(t,'X'))
  const dialog=sheetDialog(title,entry.name)
  dialog.append(el('p',printed.join(' · ')))
  const choices=otherBoons.map(source=>[source,field(dialog,'Also Enable '+source.name,false,'checkbox')])
  const done=new Promise(resolve=>dialog.addEventListener('close',()=>resolve(dialog.returnValue==='confirmed'),{once:true}))
  dialog.append(promptActions(dialog,button('Confirm Restrictions',()=>dialog.close('confirmed'))))
  showDialog(dialog)
  if(!await done)return null
  for(const [source,input] of choices)if(input.checked){
    source.active=true
    if(source.eligibility==='table')source.conditionConfirmed=true
  }
  const profile=rollProfile({id:entry.id,function:'Action',tags:wrappers.flatMap(t=>boundRestriction(reference,t)??[])},{improvement:[]})
  const payload={name:entry.name,title,printed,costs:profile.costs,costRecipient:payer.uuid}
  const data=globalThis.ChatMessage.applyMode({speaker:globalThis.ChatMessage.getSpeaker({actor:payer.actor??payer}),
    content:'',flags:{mutts:{restrictionAction:payload}}},(payer.actor??payer).token?.hidden?'gm':undefined)
  return [{action:'create',documentName:'ChatMessage',data:[data]}]
}
