import {itemHeader} from './play-read.js'
// Combat Rules · Participation belongs to the viewed encounter. A linked Actor
// can also have tokens on other maps or a second token outside this fight.
export function currentEncounter(scene=globalThis.canvas?.scene) {
  const game=globalThis.game
  const c=game?.combat ?? game?.combats?.active
  if(!c?.started || c.active===false || (scene && c.scene && scene.id!==c.scene.id))return
  return c
}

function linked(t) {
  return t?.flags?.mutts?.independentItem ?? t?.getFlag?.('mutts','independentItem')
}

export function memberFor(doc,token,combat=currentEncounter(token?.parent)) {
  if(!combat || (!doc && !token))return
  if(combat.scene && token?.parent && combat.scene.id!==token.parent.id)return
  const child=!!(linked(token)||doc?.actor)
  const actor=doc?.actor??doc
  return Array.from(combat.combatants??[]).find(m=>{
    if(linked(m.token))return false
    if(!child && token){
      if(m.token?.uuid && token.uuid)return m.token.uuid===token.uuid
      if(m.tokenId && token.id)return m.tokenId===token.id
    }
    // Hidden sheets may only expose the token and its owning Actor ID.
    if(child && token?.actorId && m.actorId && !doc?.actor)return token.actorId===m.actorId
    return !!actor?.uuid && m.actor?.uuid===actor.uuid
  })
}

export function memberPlacement(member,combat=member?.parent) {
  return member?.actor?.getFlag?.('mutts','placements')?.[combat?.id]
}

export function needsDeployment(member,combat=member?.parent) {
  if(!member || memberPlacement(member,combat))return false
  return !!member.flags?.mutts?.lateDeployment || !!member.actor?.items?.some?.(i=>
    i.type==='skill' && i.system?.portable && itemHeader(i).fn==='Independent')
}

export function combatFor(doc,token=doc?.token) {
  const c=currentEncounter(token?.parent)
  return c && memberFor(doc,token,c) ? c : undefined
}

// Group and Assisting rolls are world-wide. The GM and participant may
// be viewing different scenes when a contribution is checked.
export function inActiveCombat(actor) {
  return !!combatFor(actor) || !!globalThis.game?.combats?.some?.(combat =>
    combat.started && combat.active !== false && memberFor(actor,undefined,combat))
}

export function scopedCombat(roll) {
  const c=currentEncounter()
  const key=roll?.delay?.combat ?? roll?.eventScope?.split('/')[0]
  if(!c)return
  if(key)return c.id===key ? c : undefined
  // Older delayed cards recorded only the caster's Combatant ID.
  if(roll?.delay?.caster)return c
  return roll?.roller && memberFor(globalThis.fromUuidSync?.(roll.roller),undefined,c) ? c : undefined
}

export function checkDeployment(doc) {
  const combat=combatFor(doc)
  if(combat && needsDeployment(memberFor(doc,doc?.token,combat),combat))
    throw new Error('Complete Deployment on the Combat Tracker first.')
}
