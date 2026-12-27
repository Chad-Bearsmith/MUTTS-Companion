import {mapped,tokenFor,tokenMoves,placement,zoneOf,removed} from './zone-position.js'
import {independentRules} from '@mutts/core/library/combat-zones'
import { activationPrompt } from './activation.js'
import {snapshotUses} from './flaw-events.js'
import {restrictionAction} from './restriction-action.js'
import {currentScope,storedState} from './play.js'
import {locked} from './effect-actions.js'
import {documentUpdate} from './cleanup.js'
import {hasRule} from './declarations.js'
import { readItem } from './exchange.ts'

export function independentLink(actor) {
  return actor?.token?.getFlag('mutts', 'independentItem')
}

export async function placeIndependent(item, board, point, requested) {
  if (!board?.ready || !board.scene) throw new Error('Open a scene to place this Independent.')
  if (!item?.actor || !item.isOwner || readItem(item).entry.function !== 'Independent')
    throw new Error('Choose an Independent Skill you own.')
  const existing=tokenFor(item,board.scene)
  if (!existing&&!globalThis.CONFIG.Token.documentClass.canUserCreate(globalThis.game.user))
    throw new Error('Token creation requires scene token permission.')
  const owner = item.actor
  const position = board.grid.getSnappedPoint(point, { mode: globalThis.CONST.GRID_SNAPPING_MODES.TOP_LEFT_CORNER })
  const token = await owner.getTokenDocument({
    ...position, name: item.name, actorLink: false,
    texture: { src: item.img }, flags: { mutts: { independentItem: item.uuid } }
  })
  const scene=board.scene, entry=readItem(item).entry
  const combat=globalThis.game.combat,prior=placement(item),rules=independentRules(entry)
  const parent=tokenFor(owner,scene),zone=rules.detached?(requested??zoneOf(parent)):zoneOf(parent)
  const tracked=prior&&rules.summon
  if(tracked&&(!zone||!removed(item)||combat.combatant?.actor?.uuid!==owner.uuid||combat.round<2))throw new Error('Deploy a removed Summon during its owner’s turn.')
  if(existing&&!tracked)throw new Error('This Independent already has a token.')
  const actions=await restrictionAction(entry,'independent.x-summon',owner,'Deploy Independent')
  if(!actions)return
  if(!item.isOwner || !owner.items.has(item.id) || board.scene!==scene)throw new Error('Review this deployment again.')
  if(hasRule(entry,'independent.revive')){
    if(locked(item))throw new Error('Recovery is locked until combat ends.')
    const data=JSON.parse(item.system.portable),state=storedState(item,data)
    if(currentScope(item).state.damage || state.defeated){state.damage=0;state.defeated=false;actions.push(documentUpdate(item,{'system.portable':JSON.stringify(data)}))}
  }
  // Placement alone can be scene setup. Only a confirmed deployment establishes a Summon event.
  const declaration=actions.find(op=>op.documentName==='ChatMessage')
  if(declaration && hasRule(entry,'independent.summon')){
    const summon={roller:owner.uuid,skillName:entry.name,name:entry.name,summoned:true,effects:[]}
    summon.flawUses=await snapshotUses(owner,summon)
    if(summon.flawUses.length)declaration.data[0].flags.mutts.summon=summon
  }
  if(tracked){
    if(!removed(item)||combat.combatant?.actor?.uuid!==owner.uuid)throw new Error('Review the current turn.')
    actions.push(documentUpdate(owner,{['flags.mutts.placements.'+combat.id+'.children.'+entry.id]:zone}))
  }
  if(existing)actions.push(tokenMoves(existing,zone))
  else{
    const data=token.toObject()
    if(zone){
      data.flags.mutts.zone=zone
      if(mapped(scene)){
        const target=tokenMoves(token,zone).updates[0]
        Object.assign(data,{x:target.x,y:target.y})
      }
    }
    actions.push({action:'create',documentName:'Token',parent:board.scene,data:[data]})
  }
  const result=await globalThis.foundry.documents.modifyBatch(actions)
  if(declaration)activationPrompt(item)
  return result
}

export function registerIndependentDrops() {
  globalThis.Hooks.on('dropCanvasData', (board, data) => {
    if (data.type !== 'mutts-independent') return
    globalThis.fromUuid(data.uuid).then(item => placeIndependent(item,board,data)).catch(error => globalThis.ui.notifications.error(error.message))
    return false
  })
}

export function placeAtViewCenter(item) {
  const board = globalThis.canvas
  if (!board?.ready) throw new Error('Open a scene to place this Independent.')
  return placeIndependent(item,board,board.stage.pivot)
}
