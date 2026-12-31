import {independentEntry, mapped, nearest, tokenFor, tokenMoves, size} from './zone-position.js'

// Imported Independent portraits live in the portable Skill. File-picker
// images live on the Foundry Item, just as they do on the play sheet.
export function tokenArt(item,entry) {
  return entry.entity?.art || item.img
}

export function tokenAt(item,board,point){
  const {x,y}=board.grid.getSnappedPoint(point,{mode:globalThis.CONST.GRID_SNAPPING_MODES.TOP_LEFT_CORNER})
  return item.actor.getTokenDocument({
    x,y,name:item.name,actorLink:false,texture:{src:tokenArt(item,independentEntry(item))},
    flags:{mutts:{independentItem:item.uuid}},
  },{parent:board.scene})
}

// Plan existing and new tokens in one batch. Reserve the destination of
// each token before looking for the next open spot, including on unmapped scenes.
export async function deploymentTokens(member,zone,children) {
  const main=member.token,scene=main.parent
  const moves=tokenMoves(main,zone,undefined,children)
  const reserved=new Map(),data=[]
  for(const move of moves.updates){
    const token=scene.tokens.get(move._id)
    reserved.set(token.id,{x:move.x??token.x,y:move.y??token.y,...size(token)})
  }
  const origin=reserved.get(main.id)
  for(const item of member.actor.items){
    if(item.type!=='skill'||!item.system.portable)continue
    const entry=independentEntry(item)
    const target=children[entry.id]
    if(entry.function!=='Independent'||!target||tokenFor(item,scene))continue
    const token=await tokenAt(item,{scene,grid:scene.grid},origin)
    const coords=nearest(token,mapped(scene)?target:null,reserved,origin)
    reserved.set(item.uuid,{...coords,...size(token)})
    const source=token.toObject()
    source.flags.mutts.zone=target
    if(main.hidden)source.hidden=true
    data.push({...source,...coords})
  }
  return data.length ? [moves,{action:'create',documentName:'Token',parent:scene,data}] : [moves]
}
