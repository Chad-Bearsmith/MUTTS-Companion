import {registerCardContent} from './card-content.js'
// Group only confirmed occurrences. The message carries a pointer; Flaw names and receipts stay on the Actor or Independent.
import {pendingEffects} from './transfer-rules.js'
import {outstanding,rollExpired} from './roll-status.js'
import {assignee} from './turns.js'
import {postPrompt,promptData} from './prompt-message.js'
import {matchingFlawEvents,describeFlawEvent,applyFlawEntries} from './flaw-events.js'
import {effectIndex,flawCardEntries} from './flaw-triggers.js'
import {applicationHistory} from './resolution.js'
import {resolutionRecipients} from './recipient-request.js'
import {stableId} from './card-history.js'
import {receiptInfo,cardRow,receiptLine} from './card-row.js'
import {el} from './controls.js'
import {documentUpdate} from './cleanup.js'

const kind='flawEvents'

function canSeeOrigin(user,message){
  return user && (!message.whisper?.length || message.whisper.includes(user.id) || message.author?.id===user.id && (!message.blind || user.isGM))
}

function reviewingGM(message){
  const users=globalThis.game.users
  return canSeeOrigin(users.activeGM,message)?users.activeGM:users.find(u=>u.active && u.isGM && canSeeOrigin(u,message))
}

function assignment(doc,message){
  const owner=assignee(doc.actor??doc)
  return canSeeOrigin(owner,message)?owner:reviewingGM(message)
}

function legacyComplete(id,roll,history,publicHistory,requested){
  const previous=new Set(history.filter(r=>effectIndex(id,r.key,roll)!==undefined).map(r=>r.uuid).filter(Boolean))
  return (roll.effects??[]).every((_,index)=>{
    const matches=r=>effectIndex(id,r.key,roll)===index
    const records=history.filter(matches)
    if(!records.length || [...previous].some(uuid=>!records.some(r=>r.uuid===uuid)))return false
    return requested.every(token=>{
      const target=globalThis.fromUuidSync(token)
      const uuid=target?.getFlag('mutts','independentItem')??target?.actor?.uuid
      return records.some(row=>uuid && row.uuid===uuid) || publicHistory.filter(matches).some(r=>r.token===token || r.tokens?.includes(token))
    })
  })
}

export function flawResolutionComplete(message,roll,history){
  const selected=message.getFlag('mutts','selectedRecipients')??{}
  const requested=Object.values(message.getFlag('mutts','requestedTokens')??{})
  const publicHistory=Object.values(message.getFlag('mutts','history')??{})
  // Selected cards share the resolution rules for Zone applicability and every
  // locked Remove selection. Legacy cards may only have private or token receipts.
  return Object.values(selected).some(Boolean)
    ? !pendingEffects(message.id,roll,selected,publicHistory,message.getFlag('mutts','removals'))
    : legacyComplete(message.id,roll,history,publicHistory,requested)
}

async function occurrences(message,roll,affected){
  const recipients=resolutionRecipients(roll,message)
  if(affected?.isOwner && !recipients.some(r=>r.doc.uuid===affected.uuid))recipients.push({doc:affected,label:affected.name})
  const history=applicationHistory(message,recipients)
  const complete=flawResolutionComplete(message,roll,history)
  for(const row of history){
    if(!row.doc && row.info?.recipient)row.doc=globalThis.fromUuidSync(row.info.recipient)
  }
  return {history,rows:await matchingFlawEvents(message,roll,history,complete)}
}

async function sync(message,affected){
  const {game}=globalThis
  const gm=reviewingGM(message)
  if(!game.messages.has(message.id) || !message.isContentVisible || (gm && gm.id!==game.user.id))return
  const roll=message.getFlag('mutts','rollCard')??message.getFlag('mutts','summon')
  if(!roll || rollExpired(roll) || outstanding(message,roll))return
  const {history,rows}=await occurrences(message,roll,affected)
  const docs=new Set(rows.map(row=>row.doc))
  const roller=globalThis.fromUuidSync(roll.roller)
  if(roller?.isOwner && roll.flawUses?.length)docs.add(roller)
  for(const row of history)if(row.doc?.isOwner && row.info?.flawEvent)docs.add(row.doc)
  for(const doc of docs){
    const user=assignment(doc,message)
    if(!user || !gm && user.id!==game.user.id)continue
    const id=await stableId(message.id+'/flaw-events/'+doc.uuid)
    const previous=doc.getFlag('mutts','cardPrompts')?.[id]
    const matching=rows.filter(row=>row.doc.uuid===doc.uuid).map(describeFlawEvent)
    const applied=await applyFlawEntries(doc,matching,()=>game.messages.has(message.id) && !rollExpired(roll) && !outstanding(message,roll))
    const entries=flawCardEntries(previous?.entries,applied,key=>receiptInfo(doc,key))
    if(!previous && !entries.length)continue
    const payload={origin:message.id,entries}
    const card=game.messages.get(id)
    if(!card){
      if(entries.length){
        const whisper=message.whisper?.length?game.users.filter(u=>(u.isGM || u.id===user.id) && canSeeOrigin(u,message)).map(u=>u.id):[]
        await postPrompt(doc,id,kind,payload,user.id,whisper)
      }
      continue
    }
    const source=card.getFlag('mutts','promptSource')
    if(source?.kind!==kind || source.uuid!==doc.uuid)continue
    const changed=JSON.stringify(previous)!==JSON.stringify(payload)
    if(!changed && source.assignee===user.id)continue
    const updates=[documentUpdate(doc,{['flags.mutts.cardPrompts.'+id]:payload})]
    if(card.canUserModify(game.user,'update')){
      updates.push(documentUpdate(card,{'flags.mutts.promptSource.assignee':user.id,
        'flags.mutts.flawRevision':globalThis.foundry.utils.randomID()}))
    }
    await globalThis.foundry.documents.modifyBatch(updates)
  }
}

// Several chat messages can affect the same Actor in one deployment batch.
// Serialize writes and let the originating batch finish before reading its costs.
let pending=Promise.resolve()
function schedule(message,affected){
  if(!message?.getFlag('mutts','groupFlaws'))return
  pending=pending.then(()=>new Promise(resolve=>globalThis.setTimeout(resolve,0)))
    .then(()=>sync(message,affected)).catch(error=>globalThis.console.error('MUTTS | Flaw Events',error))
}

function renderCard(message,element){
  const data=promptData(message,kind)
  if(!data || !message.isContentVisible)return
  const source=message.getFlag('mutts','promptSource'),doc=globalThis.fromUuidSync(source?.uuid)
  if(!doc?.isOwner)return
  const card=el('article');card.className='mutts-chat mc-flaws'
  card.append(el('strong',doc.name),el('h3','Flaw Events'))
  for(const entry of data.entries){
    if(!receiptInfo(doc,entry.key))continue
    const row=cardRow(message.id+'/'+entry.key,entry.name,true,'Applied')
    row.body.append(receiptLine(doc,entry.key))
    card.append(row.node)
  }
  element.querySelector('.message-content')?.replaceChildren(card)
}

export function registerFlawCards(){
  const {Hooks,game}=globalThis
  Hooks.on('preCreateChatMessage',message=>{
    if(message.getFlag('mutts','rollCard') || message.getFlag('mutts','summon'))message.updateSource({'flags.mutts.groupFlaws':true})
  })
  Hooks.on('createChatMessage',message=>schedule(message))
  Hooks.on('updateChatMessage',message=>schedule(message))
  function actorReceipts(doc,change){
    const keys=Object.keys(change.flags?.mutts?.cardReceipts??{}).filter(key=>!key.includes('_flaw_'))
    for(const id of new Set(keys.map(key=>key.split('_')[0])))schedule(game.messages.get(id),doc)
  }
  Hooks.on('updateActor',actorReceipts)
  Hooks.on('updateItem',actorReceipts)
  registerCardContent(Hooks,renderCard)
}
