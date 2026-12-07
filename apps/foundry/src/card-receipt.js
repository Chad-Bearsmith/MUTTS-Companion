import {historyOwner,historyUpdate} from './card-history.js'
import { documentUpdate } from './cleanup.js'

export async function stableId(key){
  const bytes=await crypto.subtle.digest('SHA-256',new globalThis.TextEncoder().encode(key))
  return Array.from(new Uint8Array(bytes).slice(0,8),n=>n.toString(16).padStart(2,'0')).join('')
}

export function appliedReceipt(doc,key){
  const recipient=doc?.getFlag('mutts','cardReceipts')?.[key]?.recipient
  if(recipient && recipient!==doc.uuid)return
  return doc?.getFlag('mutts','appliedCards')?.[key]
}

// Build 370 rejects an entire batch on a duplicate embedded ID or a missing delete ID.
// The permanent first ID guards initialization; each subsequent write must consume the
// previous cursor. At most two inert ActiveEffects per document are needed for any number of cards.
async function receiptGuard(doc){
  const previous=doc.getFlag('mutts','receiptCursor')
  const next=globalThis.foundry.utils.randomID()
  const marker=_id=>({_id,name:'MUTTS Bookkeeping',disabled:true,transfer:false,flags:{mutts:{receiptGuard:true}}})
  const create={action:'create',documentName:'ActiveEffect',parent:doc,keepId:true,data:[marker(next)]}
  if(previous?.uuid===doc.uuid && doc.effects.has(previous.id))
    return {operations:[{action:'delete',documentName:'ActiveEffect',parent:doc,ids:[previous.id]},create],cursor:{id:next,uuid:doc.uuid}}
  create.data.push(marker(await stableId(doc.uuid+'/receipt-guard/'+(previous?.id??'first'))))
  return {operations:[create],cursor:{id:next,uuid:doc.uuid}}
}

export async function commitReceipt(doc,key,label,prepare,identity=doc.uuid,orderEffects=false){
  if(!doc.isOwner)throw new Error('An owner or GM must apply this change.')
  const guard=await receiptGuard(doc)
  const sequence=doc.getFlag('mutts','effectSequence')??0
  const legacy=await stableId(orderEffects?doc.uuid+'/effect-sequence/'+sequence:identity+'/'+key)
  if(appliedReceipt(doc,key) || globalThis.game.messages.has(legacy) || (orderEffects && globalThis.game.messages.has(await stableId(identity+'/'+key))))throw new Error('Already applied.')
  const {changes,operations=[],value=true,task,details,review}=prepare()
  if(orderEffects)changes['flags.mutts.effectSequence']=sequence+1
  // An Independent may spend a different document's AP or Free Uses. Guard both pools.
  const secondary=new Set()
  if(identity!==doc.uuid)secondary.add(globalThis.fromUuidSync(identity))
  for(const op of operations){
    if(op.action!=='update')continue
    for(const change of op.updates.filter(value=>Object.hasOwn(value,'system.portable'))){
      const pool=op.documentName==='ActorDelta'?op.parent.actor:
        op.documentName==='Item'?op.parent?.items.get(change._id):globalThis.game.actors.get(change._id)
      secondary.add(pool)
    }
  }
  secondary.delete(doc)
  for(const pool of secondary){
    if(!pool?.isOwner)throw new Error('Ownership of both resource pools is required.')
    const other=await receiptGuard(pool)
    guard.operations.push(...other.operations)
    operations.push(documentUpdate(pool,{'flags.mutts.receiptCursor':other.cursor}))
  }
  const transaction=crypto.randomUUID()
  const record={transaction,recipient:doc.uuid,name:doc.name,label,...(details && {details}),...(review && {review}),...(task && {task})}
  const update={...changes,['flags.mutts.appliedCards.'+key]:value,['flags.mutts.cardReceipts.'+key]:record,'flags.mutts.receiptCursor':guard.cursor}
  const message=globalThis.game.messages.get(key.split('_')[0])
  const owner=message && historyOwner(doc)
  if(owner)operations.push(documentUpdate(owner,{['flags.mutts.tokenHistory.'+transaction]:{key,...record}}))
  if(message){
    const history=historyUpdate(doc,key,record,message)
    if(message.canUserModify(globalThis.game.user,'update',history)){
      const existing=operations.filter(op=>op.documentName==='ChatMessage' && op.action==='update').flatMap(op=>op.updates).find(u=>u._id===message.id)
      if(existing)existing['flags.mutts.history.'+transaction]=history.flags.mutts.history[transaction]
      else operations.push(documentUpdate(message,history))
    }
  }
  await globalThis.foundry.documents.modifyBatch([...guard.operations,documentUpdate(doc,update),...operations])
  if(doc.getFlag('mutts','cardReceipts')?.[key]?.transaction!==transaction)throw new Error('The application was not committed. Review the current values.')
}
