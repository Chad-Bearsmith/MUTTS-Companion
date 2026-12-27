// Write a durable index on the originating card. Private values stay on the recipient.
// The active GM can index changes when a player applies another user's roll.
export async function stableId(key){
  const bytes=await crypto.subtle.digest('SHA-256',new globalThis.TextEncoder().encode(key))
  return Array.from(new Uint8Array(bytes).slice(0,8),n=>n.toString(16).padStart(2,'0')).join('')
}

export function selectionId(message,tokenUuid){
  return stableId(message.id+'/recipient/'+tokenUuid)
}

export function historyEntry(doc,key,record){
  const actor=doc.actor??doc
  const publicValues=!actor.isToken && (actor.ownership?.default??0)>=globalThis.CONST.DOCUMENT_OWNERSHIP_LEVELS.OWNER &&
    globalThis.game.users.every(user=>user.isGM || actor.testUserPermission(user,'OWNER'))
  return {key,...(Number.isSafeInteger(record.reactionValue)&&{reactionValue:record.reactionValue}),...(record.effectOutcome && {effectOutcome:record.effectOutcome}),...(record.flawEvent && {flawEvent:true}),...(publicValues && {name:record.name,label:record.label,details:record.details,review:record.review})}
}

export async function historyUpdate(doc,key,record,message){
  const entry=historyEntry(doc,key,record)
  for(const tokenId of Object.values(message?.getFlag('mutts','requestedTokens')??{})){
    const token=globalThis.fromUuidSync(tokenId)
    if(token && (token.getFlag('mutts','independentItem')??token.actor?.uuid)===doc.uuid){
      entry.token??=tokenId
      entry.tokens??=[]
      entry.tokens.push(tokenId)
      entry.label=record.label==='Failed'?'Failed':'Resolved'
    }
  }
  const selected=message?.getFlag('mutts','selectedRecipients')
  if(selected && /^\d+(?:_|$)/.test(key.slice(message.id.length+1))){
    const tokens=new Set(entry.tokens??[])
    for(const token of globalThis.canvas?.scene?.tokens??[]){
      if((token.getFlag('mutts','independentItem')??token.actor?.uuid)===doc.uuid)tokens.add(token.uuid)
    }
    const ids=await Promise.all([...tokens].map(uuid=>selectionId(message,uuid)))
    if(message.getFlag('mutts','rollCard')?.roller===doc.uuid)ids.push(await selectionId(message,doc.uuid))
    entry.selectionIds=ids.filter(id=>selected[id])
  }
  return {flags:{mutts:{history:{[record.transaction]:entry}}}}
}

// A scene token can disappear while its chat card remains. Keep a copy on its base
// Actor only when both documents have the same access policy.
export function historyOwner(doc){
  const actor=doc.actor??doc
  if(!actor.isToken || actor.token.hidden)return
  const base=globalThis.game.actors.get(actor.id)
  if(base?.isOwner && base.ownership.default===actor.ownership.default &&
    globalThis.game.users.every(user=>user.isGM || base.getUserLevel(user)===actor.getUserLevel(user)))return base
}

export function registerCardHistory(){
  const {Hooks,game}=globalThis
  async function archive(doc,change,_options,userId){
    const records=change.flags?.mutts?.cardReceipts
    if(!records || !doc.isOwner)return
    for(const [key,record] of Object.entries(records)){
      const message=game.messages.get(key.split('_')[0])
      if(!message || !record?.transaction || message.getFlag('mutts','history')?.[record.transaction])continue
      if(!(game.user.isActiveGM || (!game.users.activeGM && message.isAuthor)))continue
      const changes=await historyUpdate(doc,key,record,message), author=game.users.get(userId)
      if(author && message.canUserModify(author,'update',changes))continue
      if(message.canUserModify(game.user,'update',changes))await message.update(changes,{notify:false})
    }
  }
  Hooks.on('updateActor',archive)
  Hooks.on('updateItem',archive)
}
