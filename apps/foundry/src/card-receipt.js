import { documentUpdate } from './cleanup.js'
import { el } from './controls.js'

export async function stableId(key){
  const bytes=await crypto.subtle.digest('SHA-256',new globalThis.TextEncoder().encode(key))
  return Array.from(new Uint8Array(bytes).slice(0,8),n=>n.toString(16).padStart(2,'0')).join('')
}

// Put the uniquely keyed receipt and the changes in one Foundry database transaction.
export async function commitReceipt(doc,key,label,prepare,identity=doc.uuid){
  const id=await stableId(identity+'/'+key)
  if(!doc.isOwner)throw new Error('An owner or GM must apply this change.')
  if(doc.getFlag('mutts','appliedCards')?.[key] || globalThis.game.messages.has(id))throw new Error('Already applied.')
  const {changes,operations=[],value=true}=prepare()
  const content=el('article');content.className='mutts-chat'
  content.append(el('small',doc.name),el('strong',label))
  const actor=doc.actor??doc
  const whisper=globalThis.game.users.filter(u=>u.isGM||actor.testUserPermission(u,'OWNER')).map(u=>u.id)
  await globalThis.foundry.documents.modifyBatch([
    {action:'create',documentName:'ChatMessage',keepId:true,data:[{_id:id,content:content.outerHTML,whisper,speaker:globalThis.ChatMessage.getSpeaker({actor})}]},
    documentUpdate(doc,{...changes,['flags.mutts.appliedCards.'+key]:value}),...operations])
}
