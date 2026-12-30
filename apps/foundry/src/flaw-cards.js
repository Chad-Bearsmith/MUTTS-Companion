// Group only confirmed occurrences. The message carries a pointer; Flaw names and receipts stay on the Actor or Independent.
import {outstanding,rollExpired} from './roll-status.js'
import {assignee} from './turns.js'
import {postPrompt,promptData} from './prompt-message.js'
import {addResolutionButton,openCardPrompt} from './card-prompt.js'
import {recurringFlaws,matchingFlawEvents,describeFlawEvent,liveFlaw,confirmFlaw} from './flaw-events.js'
import {effectIndex,flawCardEntries} from './flaw-triggers.js'
import {applicationHistory} from './resolution.js'
import {resolutionRecipients} from './recipient-request.js'
import {stableId} from './card-history.js'
import {receiptInfo,cardRow,receiptLine} from './card-row.js'
import {button,el} from './controls.js'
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

async function occurrences(message,roll,affected){
  const recipients=resolutionRecipients(roll,message)
  if(affected?.isOwner && !recipients.some(r=>r.doc.uuid===affected.uuid))recipients.push({doc:affected,label:affected.name})
  const history=applicationHistory(message,recipients)
  const selected=Object.entries(message.getFlag('mutts','selectedRecipients')??{}).filter(([,on])=>on).map(([id])=>id)
  const requested=Object.values(message.getFlag('mutts','requestedTokens')??{})
  const publicHistory=Object.values(message.getFlag('mutts','history')??{})
  const previouslyAffected=new Set(history.filter(r=>effectIndex(message.id,r.key,roll)!==undefined).map(r=>r.uuid).filter(Boolean))
  const complete=(roll.effects??[]).every((_,index)=>{
    const matches=r=>effectIndex(message.id,r.key,roll)===index
    const records=history.filter(matches)
    if(!records.length || [...previouslyAffected].some(uuid=>!records.some(r=>r.uuid===uuid)))return false
    const covered=new Set(publicHistory.filter(matches).flatMap(r=>r.selectionIds??[]))
    return selected.every(id=>covered.has(id)) && requested.every(token=>{
      const target=globalThis.fromUuidSync(token)
      const uuid=target?.getFlag('mutts','independentItem')??target?.actor?.uuid
      return records.some(row=>uuid && row.uuid===uuid) || publicHistory.filter(matches).some(r=>r.token===token || r.tokens?.includes(token))
    })
  })
  for(const row of history){
    if(!row.doc && row.info?.recipient)row.doc=globalThis.fromUuidSync(row.info.recipient)
  }
  return {history,rows:await matchingFlawEvents(message,roll,history,complete)}
}

async function sync(message,affected){
  const {game}=globalThis
  const gm=reviewingGM(message)
  if(!message.isContentVisible || (gm && gm.id!==game.user.id))return
  const roll=message.getFlag('mutts','rollCard')??message.getFlag('mutts','summon')
  if(!roll || rollExpired(roll) || outstanding(message,roll) || roll.criticalChoiceRequired && !roll.criticalChoice || roll.delay && !roll.delay.released)return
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
    const entries=flawCardEntries(previous?.entries,matching,key=>receiptInfo(doc,key))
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
    const additions=entries.some(e=>!previous?.entries.some(old=>old.key===e.key) && !receiptInfo(doc,e.key))
    const updates=[documentUpdate(doc,{['flags.mutts.cardPrompts.'+id]:payload})]
    if(card.canUserModify(game.user,'update')){
      updates.push(documentUpdate(card,{'flags.mutts.promptSource.assignee':user.id,
        ...((additions || source.assignee!==user.id) && {'flags.mutts.flawRevision':globalThis.foundry.utils.randomID()})}))
    }
    await globalThis.foundry.documents.modifyBatch(updates)
    if(updates.length===1 && additions && user.id===game.user.id)await openCardPrompt(card,true)
  }
}

const queued=new Map()
function schedule(message,affected){
  if(!message?.getFlag('mutts','groupFlaws'))return
  const previous=queued.get(message)??Promise.resolve()
  const next=previous.then(()=>sync(message,affected)).catch(error=>globalThis.console.error('MUTTS | Flaw Events',error))
  queued.set(message,next)
  void next.then(()=>{if(queued.get(message)===next)queued.delete(message)})
}

const confirming=new Set()
function renderCard(message,element){
  const data=promptData(message,kind)
  if(!data || !message.isContentVisible)return
  const source=message.getFlag('mutts','promptSource'),doc=globalThis.fromUuidSync(source.uuid)
  const card=el('article');card.className='mutts-chat mc-flaws'
  card.append(el('strong',doc.name),el('h3','Flaw Events'))
  const list=el('div')
  list.dataset.sceneRecipients=''
  let displayed
  function refresh(){
    const payload=promptData(message,kind)
    const state=payload?.entries.map(entry=>[entry,receiptInfo(doc,entry.key)?.transaction,receiptInfo(doc,entry.key)?null:liveFlaw(doc,entry)?.source.baseline])
    const next=JSON.stringify(state)
    if(next===displayed)return
    displayed=next
    list.replaceChildren()
    if(!payload)return
    for(const entry of payload.entries){
      const receipt=receiptInfo(doc,entry.key)
      const option=receipt?null:liveFlaw(doc,entry)
      if(!receipt && !option){
        list.append(el('small',entry.name+' · This Flaw event is no longer available.'))
        continue
      }
      const row=cardRow(message.id+'/'+entry.key,entry.name,Boolean(receipt),receipt?'Applied':'')
      row.body.append(el('small',entry.trigger+' · '+entry.label))
      if(receipt)row.body.append(receiptLine(doc,entry.key))
      else{
        const before=option.source.baseline
        const preview=el('div');preview.className='mc-line'
        preview.append(el('span','Static Magnitude'),el('b',before+' → '+(before+option.n)))
        row.body.append(preview,button('Confirm Event',async()=>{
          const identity=doc.uuid+'/'+entry.key
          if(confirming.has(identity))return
          confirming.add(identity)
          try{
            if(payload.recurring){
              const receipt=receiptInfo(doc,payload.recurring)
              const entries=await recurringFlaws(doc,payload.recurring,receipt)
              if(receipt?.transaction!==payload.transaction||!entries.some(e=>e.key===entry.key&&e.signature===entry.signature))
                throw new Error('The Damage receipt changed. Review this event.')
            }else{
              const origin=globalThis.game.messages.get(payload.origin)
              const roll=origin?.getFlag('mutts','rollCard')??origin?.getFlag('mutts','summon')
              if(!origin?.isContentVisible || !roll)throw new Error('The originating roll is unavailable.')
              const {rows}=await occurrences(origin,roll,doc)
              if(!rows.some(r=>r.doc.uuid===doc.uuid && r.key===entry.key && describeFlawEvent(r).signature===entry.signature))
                throw new Error('This Flaw event is no longer available.')
            }
            await confirmFlaw(doc,option,entry,()=>doc.isOwner && promptData(message,kind)?.entries.some(r=>r.key===entry.key && r.signature===entry.signature) && liveFlaw(doc,entry)?.source.baseline===before)
          }finally{confirming.delete(identity);refresh()}
        }))
      }
      list.append(row.node)
    }
  }
  refresh()
  list.addEventListener('mutts-recipients-changed',refresh)
  card.append(list)
  addResolutionButton(message,card)
  element.querySelector('.message-content')?.replaceChildren(card)
}

export function registerFlawCards(){
  const {Hooks,game}=globalThis
  Hooks.on('preCreateChatMessage',message=>{
    if(message.getFlag('mutts','rollCard') || message.getFlag('mutts','summon'))message.updateSource({'flags.mutts.groupFlaws':true})
  })
  Hooks.on('createChatMessage',message=>schedule(message))
  Hooks.on('updateChatMessage',(message,changes)=>{
    schedule(message)
    const source=message.getFlag('mutts','promptSource')
    if(changes.flags?.mutts?.flawRevision && source?.kind===kind && source.assignee===game.user.id)
      void openCardPrompt(message,true)
  })
  function actorReceipts(doc,change){
    const keys=Object.keys(change.flags?.mutts?.cardReceipts??{})
    for(const id of new Set(keys.map(key=>key.split('_')[0])))schedule(game.messages.get(id),doc)
  }
  Hooks.on('updateActor',actorReceipts)
  Hooks.on('updateItem',actorReceipts)
  Hooks.on('renderChatMessageHTML',renderCard)
}
