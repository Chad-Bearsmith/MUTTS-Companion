import {mapped,tokenFor,tokenMoves,placement,zoneOf,removed} from './zone-position.js'
import {independentRules} from '@mutts/core/library/combat-zones'
import { activationPrompt } from './activation.js'
import {autonomousGrant} from './autonomous.js'
import {recordSummon} from './flaw-events.js'
import {restrictionAction} from './restriction-action.js'
import {currentScope,storedState} from './play.js'
import {locked} from './effect-actions.js'
import {documentUpdate} from './cleanup.js'
import {hasRule} from './declarations.js'
import { readItem } from './exchange.ts'

export function independentLink(actor) {
  return actor?.token?.getFlag('mutts', 'independentItem')
}

// Imported Independent portraits live in the portable Skill. File-picker
// images live on the Foundry Item, just as they do on the play sheet.
function tokenArt(item,entry) {
  return entry.entity?.art || item.img
}

// Older placements copied the default Item icon. Only the active GM repairs
// those links, including tokens on inactive scenes. Leave custom textures alone.
export async function repairIndependentArt(item) {
  const {game,fromUuidSync}=globalThis
  if(!game.user.isActiveGM)return
  for(const scene of game.scenes){
    for(const token of scene.tokens){
      const uuid=token.flags?.mutts?.independentItem
      if(!uuid || (item && item.uuid!==uuid))continue
      try{
        const skill=item ?? fromUuidSync(uuid)
        // A token in mid-animation can still show the old icon after a manual edit.
        const current=token._source?.texture?.src ?? token.texture.src
        if(!skill?.actor || skill.type!=='skill' || current!==skill.constructor.DEFAULT_ICON)continue
        const {entry}=readItem(skill)
        if(entry.function!=='Independent')continue
        const src=tokenArt(skill,entry)
        if(src && src!==current)await token.update({'texture.src':src},{animate:false})
      }catch(error){
        globalThis.console.warn('MUTTS | Could not restore Independent token artwork',token.uuid,error)
      }
    }
  }
}

export async function placeIndependent(item, board, point, requested) {
  if (!board?.ready || !board.scene) throw new Error('Open a scene to place this Independent.')
  const entry=item?.actor && item.isOwner && readItem(item).entry
  if (entry?.function !== 'Independent')
    throw new Error('Choose an Independent Skill you own.')
  const existing=tokenFor(item,board.scene)
  if (!existing&&!globalThis.CONFIG.Token.documentClass.canUserCreate(globalThis.game.user))
    throw new Error('Token creation requires scene token permission.')
  const owner = item.actor
  const position = board.grid.getSnappedPoint(point, { mode: globalThis.CONST.GRID_SNAPPING_MODES.TOP_LEFT_CORNER })
  const token = await owner.getTokenDocument({
    ...position, name: item.name, actorLink: false,
    texture: { src: tokenArt(item,entry) }, flags: { mutts: { independentItem: item.uuid } }
  })
  const scene=board.scene
  const combat=globalThis.game.combat,prior=placement(item),rules=independentRules(entry)
  const parent=tokenFor(owner,scene),zone=rules.detached?(requested??zoneOf(parent)):zoneOf(parent)
  const tracked=prior&&rules.summon
  if(tracked&&(!zone||!removed(item)||combat.combatant?.actor?.uuid!==owner.uuid||combat.round<2))throw new Error('Deploy a removed Summon during its owner’s turn.')
  if(existing&&!tracked)throw new Error('This Independent already has a token.')
  const actions=await restrictionAction(entry,'independent.x-summon',owner,'Deploy Independent')
  if(!actions)return
  if(!item.isOwner || !owner.items.has(item.id) || board.scene!==scene)throw new Error('Review this deployment again.')
  const revive=hasRule(entry,'independent.revive')
  if(revive || tracked){
    if(revive && locked(item))throw new Error('Recovery is locked until combat ends.')
    const data=JSON.parse(item.system.portable),state=storedState(item,data)
    const recover=revive && (currentScope(item).state.damage || state.defeated)
    if(recover)Object.assign(state,{damage:0,defeated:false})
    const grant=tracked?autonomousGrant(item,state,{deployed:true}):undefined
    if(grant || recover)actions.push(documentUpdate(item,{'system.portable':JSON.stringify(data),...grant}))
  }
  // Placement alone can be scene setup. Only a confirmed deployment establishes a Summon event.
  const declaration=actions.find(op=>op.documentName==='ChatMessage')
  if((tracked||declaration) && hasRule(entry,'independent.summon'))
    await recordSummon(actions,owner,entry,declaration)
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
  globalThis.Hooks.once('ready',()=>repairIndependentArt())
  globalThis.Hooks.on('updateItem',(item,change)=>{
    if(item.actor && item.type==='skill' && change.img)void repairIndependentArt(item)
  })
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
