import {activeTurn} from './turns.js'
import {combatFor,memberFor,needsDeployment,checkDeployment} from './encounter.js'
import {independentEntry,mapped,sceneZones,tokenFor,tokenMoves,placement,zoneOf,removed,recoveryRemoved,nearest,at} from './zone-position.js'
import {combatZones,independentRules} from '@mutts/core/library/combat-zones'
import { activationPrompt } from './activation.js'
import { renderSummonPreview, summonOperations, unsummon } from './summoning.js'
import { withPlayRead } from './play-read.js'
import { icon } from './icons.js'
import { el, button, promptActions, sheetDialog, showDialog } from './controls.js'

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
        const entry=independentEntry(skill)
        if(entry.function!=='Independent')continue
        const src=tokenArt(skill,entry)
        if(src && src!==current)await token.update({'texture.src':src},{animate:false})
      }catch(error){
        globalThis.console.warn('MUTTS | Could not restore Independent token artwork',token.uuid,error)
      }
    }
  }
}

// A placed Independent and its map token have separate lifetimes. In
// particular, replacing a deleted token must not reapply deployment effects.
export function placementAction(item,scene=globalThis.canvas?.scene){
  const entry=independentEntry(item),prior=placement(item)
  if(prior && independentRules(entry).summon){
    if(removed(item))return 'Summon'
    if(tokenFor(item,scene))return 'Unsummon'
  }
  return 'Place Token'
}

export function summonLock(item){
  if(recoveryRemoved(item.actor))return 'The owner has been removed from combat.'
  if(recoveryRemoved(item) && !independentRules(independentEntry(item)).revive)
    return 'This Independent cannot recover until combat ends.'
}

// Only MUTTS removal makes a token reusable. A GM hiding a token is
// independent of Summon state and must not enable a second placement.
function reusable(item,token){
  return !!token?.flags?.mutts?.removed && token.flags.mutts.independentItem===item.uuid &&
    !combatFor(item) && !token.flags.mutts.hiddenBeforeRemoval
}

function updateButton(b,item){
  const action=placementAction(item)
  const existing=tokenFor(item)
  const combat=combatFor(item)
  const pending=combat && needsDeployment(memberFor(item,undefined,combat),combat)
  const reason=pending ? 'Complete Deployment on the Combat Tracker first.'
    : (action==='Summon' && summonLock(item)) ||
      (action!=='Place Token' && !activeTurn(item.actor) && 'Available on the owner’s turn.') ||
      (action==='Place Token' && existing && !reusable(item,existing) && 'Already placed on this scene.')
  b.disabled=!!reason
  b.dataset.placementAction=action
  b.dataset.placementName=item.name
  const label=action==='Place Token' ? (b.dataset.place?'Place Token for '+item.name:'Place Token') : action+' '+item.name
  b.title=reason ? label+' · '+reason : label
  b.setAttribute('aria-label',b.title)
  b.innerHTML=icon(action==='Place Token'?'place':action.toLowerCase())
}

export function bindPlacementButtons(root,doc){
  for(const b of root.querySelectorAll('[data-place]')){
    const item=b.dataset.place?doc.items.get(b.dataset.place):doc
    if(!item?.actor||!item.isOwner){b.remove();continue}
    b.dataset.placementItem=item.uuid
    updateButton(b,item)
  }
}
export function refreshPlaceButtons(){
  for(const b of document.querySelectorAll('[data-placement-item]')){
    const item=globalThis.fromUuidSync(b.dataset.placementItem)
    if(item?.actor && item.isOwner)updateButton(b,item)
    else b.remove()
  }
}

function verify(item,board){
  if(!board?.ready || !board.scene)throw new Error('Open a scene to place this Independent.')
  if(!item?.actor||!item.isOwner||!item.actor.items.has(item.id)||independentEntry(item).function!=='Independent')
    throw new Error('Choose an Independent Skill you own.')
  checkDeployment(item)
  const combat=combatFor(item)
  if(placement(item) && combat?.scene && combat.scene.id!==board.scene.id)
    throw new Error('Open the combat scene to manage this Independent.')
}

function tokenAt(item,board,point){
  const {x,y}=board.grid.getSnappedPoint(point,{mode:globalThis.CONST.GRID_SNAPPING_MODES.TOP_LEFT_CORNER})
  return item.actor.getTokenDocument({
    x,y,name:item.name,actorLink:false,texture:{src:tokenArt(item,independentEntry(item))},
    flags:{mutts:{independentItem:item.uuid}},
  },{parent:board.scene})
}

// The Player sends intent only. The active GM builds the token and computes
// the deployment, costs and Flaw events again from the current documents.
const placementQuery='mutts.placeIndependent'
function creationGM(){
  const {game,CONFIG}=globalThis
  if(CONFIG.Token.documentClass.canUserCreate(game.user))return
  const gm=game.users?.activeGM
  if(!gm || gm===game.user)throw new Error('An active GM is needed to create this token.')
  return gm
}

export async function handlePlacement(data,{user}){
  const {game,canvas}=globalThis
  const scene=canvas?.scene
  if(!game.user.isActiveGM || !user?.active || !scene || !scene.active || scene.id!==data?.scene ||
    user.viewedScene!==scene.id || !['Place Token','Summon'].includes(data.action))
    throw new Error('The Player and active GM must be on the same active scene.')
  const item=typeof data.item==='string' && globalThis.fromUuidSync(data.item)
  const point={x:data.x,y:data.y}
  function authorize(){
    if(!game.user.isActiveGM || !user.active || canvas.scene!==scene || !scene.active || user.viewedScene!==scene.id ||
      !item?.actor || item.pack || item.actor.pack || item.type!=='skill' ||
      !item.actor.testUserPermission(user,'OWNER') || !item.testUserPermission(user,'OWNER') ||
      (item.actor.token && item.actor.token.parent!==scene) ||
      (data.combat??null)!==(game.combat?.id??null))
      throw new Error('Review ownership and the current combat scene.')
  }
  authorize()
  if(!Number.isFinite(point.x)||!Number.isFinite(point.y)||!scene.dimensions.rect.contains(point.x,point.y)||
    (data.zone!=null && !combatZones.includes(data.zone)) ||
    (data.action==='Summon' && (typeof data.expected!=='string'||!data.expected)))
    throw new Error('Review the placement and Summon costs.')
  const existing=tokenFor(item,scene)
  if(existing && !(data.action==='Place Token' && reusable(item,existing)))throw new Error('This Independent already has a token.')
  await placeIndependent(item,canvas,point,data.zone,{action:data.action,expected:data.expected,expectedOwnerZone:data.ownerZone,authorize})
  return true
}

const placing=new Set()
export async function placeIndependent(item,board,point,requested,{redeploy=false,expected,action,expectedOwnerZone,authorize}={}){
  verify(item,board)
  const key=item.actor.uuid
  if(placing.has(key))throw new Error('Wait for the previous placement to finish.')
  placing.add(key)
  try{
    const scene=board.scene
    const encounter=combatFor(item)
    const existing=tokenFor(item,scene)
    const mode=placementAction(item,scene)
    if(action && action!==mode)throw new Error('Review the current deployment.')
    const restore=mode==='Place Token' && reusable(item,existing)
    if(!redeploy && existing && mode!=='Summon' && !restore)throw new Error('This Independent already has a token.')
    const gm=restore && !globalThis.game.user.isGM
      ? globalThis.game.users?.activeGM
      : !existing && creationGM()
    if(restore && !globalThis.game.user.isGM && !gm)throw new Error('An active GM is needed to restore this token.')
    if(gm){
      const success=await gm.query(placementQuery,{item:item.uuid,scene:scene.id,combat:globalThis.game.combat?.id,
        action:mode,x:point.x,y:point.y,zone:requested,ownerZone:expectedOwnerZone,expected})
      if(success!==true)throw new Error('The GM could not confirm placement. Review the scene before retrying.')
      if(mode==='Summon' && independentRules(independentEntry(item)).costs.length)activationPrompt(item)
      return true
    }
    if(restore){
      const {x,y}=board.grid.getSnappedPoint(point,{mode:globalThis.CONST.GRID_SNAPPING_MODES.TOP_LEFT_CORNER})
      authorize?.()
      return await globalThis.foundry.documents.modifyBatch([{action:'update',documentName:'Token',parent:scene,
        updates:[{_id:existing.id,x,y,hidden:false,'flags.mutts.removed':false,'flags.mutts.zone':null,'flags.mutts.gap':''}],
        muttsRelocate:true,animate:false}])
    }
    const token=existing??await tokenAt(item,board,point)
    const entry=independentEntry(item),rules=independentRules(entry)
    const prior=placement(item)
    const saved=prior?.children?.[entry.id]
    const current=zoneOf(existing)??saved
    if(redeploy && (mode!=='Unsummon'||!rules.detached||rules.anchored||requested===current))
      throw new Error('Choose another Zone for a deployed Detached Summon.')
    const deploying=redeploy||mode==='Summon'
    const ownerZone=prior && zoneOf(tokenFor(item.actor,scene))
    if(expectedOwnerZone!=null && ownerZone!==expectedOwnerZone)throw new Error('The owner moved. Review the destination again.')
    const zone=!prior?undefined:!deploying && saved!=null?saved:rules.detached?requested:ownerZone
    if((deploying||prior&&rules.detached||zone!=null) && !combatZones.includes(zone))throw new Error('Choose a Combat Zone.')
    if(zone!=null && !sceneZones(scene).includes(zone))throw new Error('Choose a mapped Combat Zone.')
    const operations=deploying?await summonOperations(item,scene,zone,redeploy,expected):[]
    verify(item,board)
    if(scene!==board.scene||tokenFor(item,scene)!==existing||placementAction(item,scene)!==mode||
      combatFor(item)!==encounter || (prior && !rules.detached && zoneOf(tokenFor(item.actor,scene))!==ownerZone)||
      (redeploy && (zoneOf(existing)??placement(item)?.children?.[entry.id])!==current))
      throw new Error('Review this deployment again.')
    const coords=zone && mapped(scene)?nearest(token,zone,new Map(),point):undefined
    if(existing)operations.push(tokenMoves(existing,zone,coords))
    else{
      const data=token.toObject()
      if(zone)data.flags.mutts.zone=zone
      if(coords)Object.assign(data,coords)
      operations.push({action:'create',documentName:'Token',parent:scene,data:[data]})
    }
    authorize?.()
    const result=await globalThis.foundry.documents.modifyBatch(operations)
    if(!authorize && deploying && rules.costs.length)activationPrompt(item)
    return result
  }finally{placing.delete(key)}
}

async function requestPlacement(item,board,point,drop=false,expectedAction){
  verify(item,board)
  const scene=board.scene,action=placementAction(item,scene)
  if(expectedAction && action!==expectedAction)throw new Error('Review the current deployment.')
  const blocked=action==='Summon' && summonLock(item)
  if(blocked)throw new Error(blocked)
  const entry=independentEntry(item),rules=independentRules(entry)
  const existing=tokenFor(item,scene)
  if(action==='Unsummon'){
    if(drop)throw new Error('This Independent already has a token. Drag the token to move it.')
    return unsummon(item,scene)
  }
  if(existing && action!=='Summon' && !reusable(item,existing))throw new Error('This Independent already has a token.')
  if(!existing)creationGM()
  const select=action==='Summon' && rules.detached
  let matches=[]
  if(select && drop && mapped(scene)){
    const target=await tokenAt(item,board,point)
    matches=at(target,target)
  }
  let zone=matches.length===1?matches[0]:undefined
  if((!select || zone) && action==='Place Token')return placeIndependent(item,board,point,zone,{action})
  const dialog=sheetDialog(action,item.name)
  const body=el('div')
  body.className='zr'
  dialog.append(body)
  const expectedOwnerZone=select?undefined:zoneOf(tokenFor(item.actor,scene))
  const pad=el('div')
  pad.className='zp-grid'
  const confirm=button(action,async()=>{
    if(board.scene!==scene)throw new Error('The scene changed. Review this placement.')
    await placeIndependent(item,board,point,zone,{expected,action,expectedOwnerZone})
    dialog.close()
  })
  const refresh=()=>{
    confirm.disabled=select && !zone
    for(const b of pad.children){
      const chosen=Number(b.textContent)===zone
      b.classList.toggle('dest',chosen)
      b.setAttribute('aria-pressed',String(chosen))
    }
  }
  const expected=action==='Summon'?renderSummonPreview(body,item,scene):undefined
  if(select){
    body.append(el('b','Combat Zone'),pad)
    for(const n of sceneZones(scene)){
      const b=button(String(n),()=>{zone=n;refresh()})
      b.disabled=matches.length>1 && !matches.includes(n)
      pad.append(b)
    }
  }else{
    const n=expectedOwnerZone
    if(!n)throw new Error('Place the owner in a Combat Zone first.')
    body.append(el('b','Combat Zone '+n+' · '+item.actor.name))
  }
  dialog.append(promptActions(dialog,confirm))
  refresh()
  showDialog(dialog)
}

export function registerIndependentDrops() {
  globalThis.Hooks.once('init',()=>{globalThis.CONFIG.queries[placementQuery]=handlePlacement})
  globalThis.Hooks.once('ready',()=>repairIndependentArt())
  globalThis.Hooks.on('updateItem',(item,change)=>{
    if(item.actor && item.type==='skill' && change.img)void repairIndependentArt(item)
  })
  globalThis.Hooks.on('dropCanvasData', (board, data) => {
    if (data.type !== 'mutts-independent') return
    globalThis.fromUuid(data.uuid).then(item => withPlayRead(()=>requestPlacement(item,board,data,true))).catch(error => globalThis.ui.notifications.error(error.message))
    return false
  })
}

export function placeAtViewCenter(item,action) {
  const board=globalThis.canvas
  if(!board?.ready || !board.scene)throw new Error('Open a scene to place this Independent.')
  return withPlayRead(()=>requestPlacement(item,board,{x:board.stage.pivot.x,y:board.stage.pivot.y},false,action))
}
