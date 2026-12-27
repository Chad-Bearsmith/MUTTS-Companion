import {checkRoll} from './roll-status.js'
import {historyOwner,historyUpdate,stableId} from './card-history.js'
import { documentUpdate } from './cleanup.js'

export {stableId} from './card-history.js'

export function appliedReceipt(doc,key){
  const recipient=doc?.getFlag('mutts','cardReceipts')?.[key]?.recipient
  if(recipient && recipient!==doc.uuid)return
  return doc?.getFlag('mutts','appliedCards')?.[key]
}

// Build 370 rejects an entire batch on a duplicate embedded ID or a missing delete ID.
// The permanent first ID guards initialization; each subsequent write must consume the
// previous cursor. At most two inert ActiveEffects per document are needed for any number of cards.
export async function receiptGuard(doc){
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
  const primaryPool=identity!==doc.uuid && globalThis.fromUuidSync(identity)
  const poolGuard=primaryPool?.isOwner?await receiptGuard(primaryPool):null
  const sequence=doc.getFlag('mutts','effectSequence')??0
  const legacy=await stableId(orderEffects?doc.uuid+'/effect-sequence/'+sequence:identity+'/'+key)
  if(appliedReceipt(doc,key) || globalThis.game.messages.has(legacy))throw new Error('Already applied.')
  if(orderEffects){
    // 0.15.219 used the old receipt ID as the pending Reaction message ID.
    // Only that still-open occurrence is safe to finish. Keep duplicate guards.
    const id=await stableId(identity+'/'+key)
    const prior=globalThis.game.messages.get(id)
    const event=prior?.flags?.mutts?.movement
    if(prior && !(event?.pending && event.effect && event.eventKey===id))throw new Error('Already applied.')
  }
  const {changes,operations=[],value=true,task,details,review,flawEvent,relatedKeys=[]}=prepare()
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
    const other=pool===primaryPool && poolGuard?poolGuard:await receiptGuard(pool)
    guard.operations.push(...other.operations)
    operations.push(documentUpdate(pool,{'flags.mutts.receiptCursor':other.cursor}))
  }
  const transaction=crypto.randomUUID()
  const evidence=typeof review==='function'?review():null
  const record={transaction,recipient:doc.uuid,name:doc.name,label,...(details && {details}),...(evidence??(review && {review})),...(flawEvent && {flawEvent:true}),...(task && {task})}
  const update={...changes,'flags.mutts.receiptCursor':guard.cursor}
  const message=globalThis.game.messages.get(key.split('_')[0])
  const owner=message && historyOwner(doc),archive={}
  for(const occurrence of [key,...relatedKeys]){
    if(appliedReceipt(doc,occurrence))throw new Error('Already applied.')
    const entry=occurrence===key?record:{...record,transaction:crypto.randomUUID()}
    update['flags.mutts.appliedCards.'+occurrence]=value
    update['flags.mutts.cardReceipts.'+occurrence]=entry
    if(owner)archive['flags.mutts.tokenHistory.'+entry.transaction]={key:occurrence,...entry}
    if(!message)continue
    const history=await historyUpdate(doc,occurrence,entry,message)
    if(message.canUserModify(globalThis.game.user,'update',history)){
      const existing=operations.filter(op=>op.documentName==='ChatMessage' && op.action==='update').flatMap(op=>op.updates).find(u=>u._id===message.id)
      if(existing?.flags?.mutts?.history)Object.assign(existing.flags.mutts.history,history.flags.mutts.history)
      else if(existing)existing['flags.mutts.history.'+entry.transaction]=history.flags.mutts.history[entry.transaction]
      else operations.push(documentUpdate(message,history))
    }
  }
  if(owner)operations.push(documentUpdate(owner,archive))
  checkRoll(message,key)
  await globalThis.foundry.documents.modifyBatch([...guard.operations,documentUpdate(doc,update),...operations])
  if(doc.getFlag('mutts','cardReceipts')?.[key]?.transaction!==transaction)throw new Error('The application was not committed. Review the current values.')
}
