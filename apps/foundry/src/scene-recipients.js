import {itemHeader} from './play-read.js'
import {acceptsRecipient,inEncounter} from './combat-recipients.js'
import {currentEncounter} from './encounter.js'
import {removed,tokenFor,tokenSide,zoneOf} from './zone-position.js'
// An Independent token represents the embedded Item, even though its TokenDocument
// carries a synthetic copy of the parent Actor.
export function sceneRecipients(board=globalThis.canvas, gm=globalThis.game.user?.isGM, resolve=globalThis.fromUuidSync,prefer,includeZones=false,scope,combat) {
  const recipients=new Map()
  const scene=board?.scene??(gm && board===globalThis.canvas && (globalThis.game.scenes?.viewed??globalThis.game.scenes?.active))
  const tokens=Array.from(scene?.tokens??[])
  if(prefer)tokens.sort((a,b)=>Number(prefer(b.uuid))-Number(prefer(a.uuid)))
  for(const token of tokens){
    if(!gm && (token.hidden || !token.object?.isVisible))continue
    const link=token.getFlag('mutts','independentItem')
    let doc=link?resolve(link):token.actor
    if(token.flags?.mutts?.removed||removed(doc,combat))continue
    const zone=doc?.type==='environment'
    if(zone && (!includeZones || !doc.system.interactible))continue
    // Filter before grouping linked tokens and redacting non-owned documents.
    if(combat ? !zone && !inEncounter(combat,doc,token) : scope && !acceptsRecipient(scope,doc,token))continue
    const observed=!gm && !doc?.isOwner && doc?.testUserPermission?.(globalThis.game?.user,'OBSERVER') ? doc : null
    // Use only the public token identity for non-owned recipients, including linked copies.
    if(!gm && token.uuid && (doc || token.actorId) && !doc?.isOwner)doc={uuid:token.uuid,isOwner:false}
    if(!doc)continue
    if(link && (gm || doc.isOwner || doc.visible) && (doc.documentName!=='Item' || doc.type!=='skill' || itemHeader(doc).fn!=='Independent'))continue
    const key=link || (token.actorLink && token.actorId ? 'Actor.'+token.actorId : doc.uuid)
    if(recipients.has(key)){
      if(token.uuid)(recipients.get(key).aliasTokens??=[]).push(token.uuid)
      continue
    }
    recipients.set(key,{doc,...(zone&&{environment:true}),label:token.name??doc.name,...(observed && {observed}),...(token.uuid && {token:token.uuid})})
  }
  const rows=[...recipients.values()].sort((a,b)=>a.label.localeCompare(b.label))
  const counts=new Map()
  for(const row of rows)counts.set(row.label,(counts.get(row.label)??0)+1)
  const sequence=new Map()
  for(const row of rows)if(counts.get(row.label)>1){
    const index=(sequence.get(row.label)??0)+1
    sequence.set(row.label,index)
    row.label+=' ('+index+')'
  }
  return rows
}

// Interactible areas can be selected by a rolled Remove Skill. Environmental
// changes alone are not rolls and never create an event.
export function reactionScene(combat) {
  if(combat)return sceneRecipients({scene:combat.scene},undefined,undefined,undefined,true,undefined,combat)
  const c=currentEncounter()
  return sceneRecipients(undefined,undefined,undefined,undefined,true,c && {eventScope:c.id+'/'+c.round})
}

// Preserve the declared token from each visible linked group. The other
// tokens are aliases, never extra recipients or extra Reaction offers.
export function eventRows(scene,event) {
  const selected=new Set([...event.recipients,event.source])
  return scene.map(row=>{
    if(selected.has(row.token))return row
    const token=row.aliasTokens?.find(id=>selected.has(id))
    if(!token)return row
    return {...row,token,label:globalThis.fromUuidSync(token)?.name??row.label,
      aliasTokens:[row.token,...row.aliasTokens.filter(id=>id!==token)]}
  })
}

// A linked Actor may have rolled against its second token. Use the same
// visible event token for range, the role picker and the guard identity.
export function reactionToken(doc,event,scene=globalThis.canvas?.scene) {
  if(!doc)return
  if(event){
    const involved=new Set([event.source,...event.recipients??[]])
    const tokens=Array.from(scene?.tokens??[]).filter(t=>involved.has(t.uuid))
    const token=tokenFor(doc,{tokens})
    if(token && involved.has(token.uuid))return token
  }
  return tokenFor(doc,scene)
}

// Offer, picker and final validation must agree without reading a private sheet.
export function targetFacts(row,scope,deployment=false,combat) {
  const t=row.token && globalThis.fromUuidSync(row.token)
  const doc=row.observed??row.doc
  const coverage=row.environment ? Object.entries(t?.actor?.system?.coverage??{})
    .flatMap(([zone,covered])=>covered?[Number(zone)]:[]) : undefined
  return {key:row.token??doc.uuid,zone:row.environment?undefined:zoneOf(t,combat),side:tokenSide(t),
    coverage,removed:removed(doc,combat)||!!deployment&&row.environment,
    state:doc?.isOwner||row.observed?scope(doc,undefined,combat).state:undefined}
}

// Range Tags belong to the roll snapshot, including any Tags added by Skill Stunting.
export function selfRange(ranges){
  return ranges.includes('Self Only') || (ranges.length > 0 && ranges.every(range=>range==='Self'))
}

export function targetsSelf(roll){
  if(!['Action','Reaction'].includes(roll?.fn))return false
  return roll.selfTarget ?? selfRange((roll.tags ?? []).filter(t=>t.startsWith('Range ')).map(t=>t.slice(6)))
}

// Self is a declaration constraint. An accepted Interpose replaces that
// recipient, including on cards saved before the redirect was understood.
export function resolutionRoll(roll,message){
  if(targetsSelf(roll) && Object.keys(message?.flags?.mutts?.redirects??{}).length)
    return {...roll,selfTarget:false}
  return roll
}

export function rollRecipients(roll, board=globalThis.canvas, gm=globalThis.game.user?.isGM, resolve=globalThis.fromUuidSync,prefer){
  let rows=sceneRecipients(board,gm,resolve,prefer,roll?.effects?.some(e=>e.action==='remove'),roll)
  if(!roll?.declaredTargets && !roll?.declaredZones && roll?.delay?.targets==='now' && Array.isArray(roll.delay.tokens))rows=rows.filter(r=>roll.delay.tokens.includes(r.token))
  if(!targetsSelf(roll))return rows
  const uuid=roll.roller
  if(!uuid)return []
  const present=rows.find(row=>row.doc.uuid===uuid)
  if(present)return [present]
  const doc=resolve(uuid)
  if(!doc?.isOwner || !acceptsRecipient(roll,doc))return []
  if(doc.documentName!=='Actor' && !(doc.documentName==='Item' && doc.type==='skill' &&
    itemHeader(doc).fn==='Independent'))return []
  return [{doc,label:doc.name}]
}

// Foundry can change scene membership, sight and permissions while a chat card is open.
export function watchSceneRecipients(hooks){
  let pending=false
  function schedule(){
    if(pending)return
    pending=true
    globalThis.requestAnimationFrame(()=>{
      pending=false
      for(const view of document.querySelectorAll('[data-scene-recipients]:not(dialog), dialog[data-scene-recipients][open]'))
        view.dispatchEvent(new globalThis.Event('mutts-recipients-changed'))
    })
  }
  for(const event of ['canvasReady','canvasTearDown','sightRefresh','userConnected','updateUser','updateActor',
    'createToken','updateToken','deleteToken','createActiveEffect','updateActiveEffect','deleteActiveEffect',
    'createCombatant','deleteCombatant','updateCombatant','createCombat','updateCombat','deleteCombat','createRegion','updateRegion','deleteRegion','createItem','updateItem','deleteItem'])hooks.on(event,schedule)
}
