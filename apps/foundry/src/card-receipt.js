import { documentUpdate } from './cleanup.js'
import { el } from './controls.js'

export async function stableId(key){
  const bytes=await crypto.subtle.digest('SHA-256',new globalThis.TextEncoder().encode(key))
  return Array.from(new Uint8Array(bytes).slice(0,8),n=>n.toString(16).padStart(2,'0')).join('')
}

// Put the uniquely keyed receipt and the changes in one Foundry database transaction.
export async function commitReceipt(doc,key,label,prepare,identity=doc.uuid,orderEffects=false){
  const id=await stableId(identity+'/'+key)
  if(!doc.isOwner)throw new Error('An owner or GM must apply this change.')
  if(doc.getFlag('mutts','appliedCards')?.[key] || globalThis.game.messages.has(id))throw new Error('Already applied.')
  // Different turn effects can touch the same Damage or Magnitude. Competing confirmations
  // claim the same next receipt ID in Foundry’s transaction; only one write can succeed.
  const prior=doc.getFlag('mutts','effectSequence')??0
  const nextId=orderEffects?await stableId(doc.uuid+'/effect-sequence/'+prior):id
  if(orderEffects && (prior!==(doc.getFlag('mutts','effectSequence')??0)||globalThis.game.messages.has(nextId)))
    throw new Error('Another effect was resolved. Review the current values.')
  const {changes,operations=[],value=true,task}=prepare()
  if(orderEffects)changes['flags.mutts.effectSequence']=prior+1
  const content=el('article');content.className='mutts-chat'
  content.append(el('small',doc.name),el('strong',label))
  const actor=doc.actor??doc
  const whisper=globalThis.game.users.filter(u=>u.isGM||actor.testUserPermission(u,'OWNER')).map(u=>u.id)
  await globalThis.foundry.documents.modifyBatch([
    {action:'create',documentName:'ChatMessage',keepId:true,data:[{_id:nextId,content:content.outerHTML,...(task && {flags:{mutts:{effectTask:task}}}),whisper,speaker:globalThis.ChatMessage.getSpeaker({actor})}]},
    documentUpdate(doc,{...changes,['flags.mutts.appliedCards.'+key]:value}),...operations])
}
