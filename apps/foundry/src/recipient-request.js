import {selectionId} from './card-history.js'
import {openCardPrompt} from './card-prompt.js'
import {rollRecipients,targetsSelf,resolutionRoll} from './scene-recipients.js'

import {rollExpired,outstanding} from './roll-status.js'

const query='mutts.requestResolution'

export function resolutionRecipients(roll,message,prefer){
  roll=resolutionRoll(roll,message)
  const rows=rollRecipients(roll,undefined,undefined,undefined,prefer)
  if(!globalThis.game.user.isGM || !message)return rows
  const included=new Set()
  // A GM may be viewing a different scene from the requester.
  for(const uuid of Object.values(message.getFlag('mutts','requestedTokens')??{})){
    const token=globalThis.fromUuidSync(uuid)
    if(token?.documentName!=='Token' || !token.parent?.tokens.has(token.id))continue
    const row=rollRecipients(roll,{scene:{tokens:[token]}},true).find(r=>r.token===uuid)
    if(!row || included.has(row.doc.uuid))continue
    const index=rows.findIndex(r=>r.doc.uuid===row.doc.uuid)
    if(index<0)rows.push(row)
    else rows[index]=row
    included.add(row.doc.uuid)
  }
  return rows
}

// A linked Actor can have several tokens. If the selected one goes away,
// leave the effect pending until the table resolves the missing recipient.
export function resolutionRecipient(roll,message,uuid,tokenId){
  return resolutionRecipients(roll,message,id=>id===tokenId)
    .find(r=>r.doc.uuid===uuid && (!tokenId || r.token===tokenId))
}

export function declarationLocked(roll,gm,correction){
  return !!roll.declaredTargets?.length && !(gm && correction)
}

export async function requestResolution(message,row){
  const gm=globalThis.game.users.activeGM
  if(!gm)throw new Error('A GM must be online to receive this request.')
  if(!row.token || !rollRecipients(resolutionRoll(message.getFlag('mutts','rollCard'),message),undefined,undefined,undefined,id=>id===row.token).some(r=>r.token===row.token))
    throw new Error('Select a visible token in the current scene.')
  await gm.query(query,{message:message.id,token:row.token})
}

export function registerRecipientRequests(){
  globalThis.CONFIG.queries[query]=async(data,{user})=>{
    const {game}=globalThis
    const message=game.messages.get(data?.message)
    const roll=resolutionRoll(message?.getFlag('mutts','rollCard'),message)
    const token=typeof data?.token==='string' && globalThis.fromUuidSync(data.token)
    if(!game.user.isActiveGM || !user?.active || !roll || rollExpired(roll) || outstanding(message,roll) || message.author?.id!==user.id ||
       message.blind || !message.visible || !message.isContentVisible || token?.documentName!=='Token' ||
       token.hidden || user.viewedScene!==token.parent.id || !token.parent.tokens.has(token.id))
      throw new Error('This resolution request is unavailable.')
    const row=rollRecipients(roll,{scene:{tokens:[token]}},true).find(r=>r.token===token.uuid)
    if(!row || (targetsSelf(roll) && row.doc.uuid!==roll.roller))throw new Error('Invalid recipient.')
    if(roll.declaredTargets?.length && !targetsSelf(roll) &&
      !message.getFlag('mutts','selectedRecipients')?.[await selectionId(message,token.uuid)])
      throw new Error('Choose a selected recipient.')
    if(roll.reachable && roll.declaredZones && !roll.declaredZones[await selectionId(message,targetsSelf(roll)?roll.roller:token.uuid)])throw new Error('Choose a declared target.')
    const key=token.parent.id+'_'+token.id
    if(!message.getFlag('mutts','requestedTokens')?.[key])await message.setFlag('mutts','requestedTokens.'+key,token.uuid)
    await openCardPrompt(message)
    return true
  }
}
