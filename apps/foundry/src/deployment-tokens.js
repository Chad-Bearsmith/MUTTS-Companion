import {independentEntry, mapped, nearest, tokenFor, tokenPlacement, size} from './zone-position.js'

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

// Deployment is one batch. Every token in it vacates its starting position.
// A null reservation contributes no footprint, including after Unsummon.
export async function deploymentTokens(member,zone,children) {
  const main=member.token,scene=main.parent
  const rows=[{token:main,zone,key:main.id}]
  for(const item of member.actor.items){
    if(item.type!=='skill'||!item.system.portable)continue
    const entry=independentEntry(item)
    if(entry.function!=='Independent'||!Object.hasOwn(children,entry.id))continue
    const target=children[entry.id]
    const existing=tokenFor(item,scene)
    if(!existing && target===null)continue
    const token=existing??await tokenAt(item,{scene,grid:scene.grid},main)
    rows.push({token,zone:target,key:existing?.id??item.uuid,create:!existing})
  }
  const reserved=new Map(rows.map(row=>[row.key,null]))
  const hasZones=mapped(scene)
  // Larger footprints get first choice. Break ties consistently across sheet sorts.
  const area=({token})=>{const {w,h}=size(token);return w*h}
  const active=rows.filter(row=>row.zone!==null).sort((a,b)=>
    area(b)-area(a) || Number(b.token===main)-Number(a.token===main) ||
    Number(!!a.create)-Number(!!b.create) || a.key.localeCompare(b.key))
  for(const {token,zone:target,key,create} of active){
    const origin=create ? reserved.get(main.id)??main : token
    const coords=nearest(token,hasZones?target:null,reserved,origin,!create)
    reserved.set(key,{...coords,...size(token)})
  }
  const updates=[],data=[]
  for(const {token,key,zone:target,create} of rows){
    const place=reserved.get(key)
    const coords=place && {x:place.x,y:place.y}
    if(!create){
      updates.push(tokenPlacement(token,target,coords))
      continue
    }
    const source=token.toObject()
    source.flags.mutts.zone=target
    if(main.hidden)source.hidden=true
    data.push({...source,...coords})
  }
  const moves={action:'update',documentName:'Token',parent:scene,updates,muttsRelocate:true,animate:false}
  return data.length ? [moves,{action:'create',documentName:'Token',parent:scene,data}] : [moves]
}
