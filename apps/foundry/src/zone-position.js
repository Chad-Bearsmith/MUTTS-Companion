import {memberFor,memberPlacement,currentEncounter} from './encounter.js'
// Combat Zones · a Region is authoritative on a mapped Scene. The token flag
// is the fall-back for free play and disambiguates a point in two Regions.
import { combatZones, independentRules } from '@mutts/core/library/combat-zones'
import { readItem } from './exchange.ts'
import { readOnce } from './play-read.js'
import { documentUpdate } from './cleanup.js'

// An Independent with a bound Flaw may need all its siblings to resolve
// that binding. Read it once per placement preview, alongside its parent.
export function independentEntry(item) {
  return readOnce(item, () => readItem(item).entry)
}

export const regionZone = (r) => Number(r.flags?.mutts?.zone)
export const mapped = (scene) => Array.from(scene?.regions ?? []).some((r) => combatZones.includes(regionZone(r)))
export function sceneZones(scene) {
  const assigned = new Set(Array.from(scene?.regions ?? [], regionZone))
  const zones = combatZones.filter(zone => assigned.has(zone))
  return zones.length ? zones : combatZones
}
export function zonesAt(scene, point) {
  return [
    ...new Set(
      Array.from(scene?.regions ?? [])
        .filter((r) => combatZones.includes(regionZone(r)) && r.testPoint(point))
        .map(regionZone),
    ),
  ]
}
export function tokenDoc(t) {
  const link = t?.flags?.mutts?.independentItem
  return link ? globalThis.fromUuidSync(link) : t?.actor
}
export function tokenFor(doc, scene = globalThis.canvas?.scene) {
  if (!doc) return
  if (doc.token) return doc.token
  const combat=currentEncounter(scene)
  const token=combat && !doc.actor && memberFor(doc,undefined,combat)?.token
  if(token && (!scene || token.parent===scene))return token
  return Array.from(scene?.tokens ?? []).find(
    (t) =>
      t.uuid === doc.uuid ||
      t.flags?.mutts?.independentItem === doc.uuid ||
      (!t.flags?.mutts?.independentItem && t.actor?.uuid === doc.uuid),
  )
}
export function placement(doc, combat = currentEncounter()) {
  if(!combat?.started)return
  return memberPlacement(memberFor(doc,doc?.token,combat),combat)
}
// Keep already-running combats consistent even if an older client left a
// Zone on a removed Independent. A Defeated entity alone is still present.
export function recoveryRemoved(doc,combat=globalThis.game?.combat){
  const lock=doc?.getFlag?.('mutts','recoveryLock')
  return !!lock && !!combat?.started && (lock.combats??[lock.combat]).includes(combat.id) &&
    lock.revision===((doc.actor??doc).getFlag?.('mutts','cleanupRevision')??'initial')
}
export function removed(doc,combat=currentEncounter()) {
  if(doc?.documentName!=='Item' || !combat?.started)return false
  if(recoveryRemoved(doc,combat))return true
  const member=memberFor(doc,undefined,combat)
  return !!member && memberPlacement(member,combat)?.children?.[independentEntry(doc).id] == null
}
export function tokenSide(t) {
  return t?.disposition != null ? String(t.disposition) : t?.actor?.type
}
export function size(t) {
  const grid = t.parent.grid.size
  return { w: t.object?.w ?? t.width * grid, h: t.object?.h ?? t.height * grid }
}
export function at(t, position) {
  const { w, h } = size(t)
  return zonesAt(t.parent, {
    x: position.x + w / 2,
    y: position.y + h / 2,
    elevation: position.elevation ?? t.elevation,
  })
}
export function zoneOf(t,combat=currentEncounter()) {
  if (!t) return
  const doc = tokenDoc(t)
  if (removed(doc,combat)) return
  const place = placement(doc,combat)
  const saved =
    t.flags?.mutts?.zone ??
    (doc?.documentName === 'Item' ? place?.children?.[independentEntry(doc).id] : place?.zone)
  if (!mapped(t.parent)) return saved
  const found = at(t, t)
  return found.length === 1
    ? found[0]
    : found.includes(saved)
      ? saved
      : undefined
}
export function fixed(doc) {
  return doc?.documentName === 'Item' && independentRules(independentEntry(doc)).fixed
}
// Visit each axis in order of distance from the desired point, preferring
// the lower coordinate on a tie. Stop once no closer square can exist.
function* axis(first,last,step,origin) {
  const end=Math.floor((last-first)/step)
  let left=Math.min(end,Math.max(-1,Math.floor((origin-first)/step))),right=left+1
  while(left>=0 || right<=end){
    if(right>end || (left>=0 && origin-(first+left*step)<=first+right*step-origin))
      yield first+step*left--
    else yield first+step*right++
  }
}

export function noPosition(t,to){
  return new Error('No open position for '+t.name+(to==null?'':' in Zone '+to)+'. Clear space or place the token manually.')
}

// Reuse the static blockers and relevant Regions while trying another destination.
// The caller must discard this iterator if earlier reservations change.
export function* positions(t,to,reserved,origin,keep,conflicts){
  const {w,h}=size(t),scene=t.parent,r=scene.dimensions.sceneRect
  const regions=to==null?null:Array.from(scene.regions??[]).filter(region=>regionZone(region)===to)
  const blocked=Array.from(scene.tokens)
    .filter(o=>o!==t && !o.flags?.mutts?.removed && !reserved.has(o.id))
    .map(o=>({...size(o),x:o.x,y:o.y}))
  const placed=[...reserved].filter(([,rect])=>rect)
  const chosen=[]
  function open(x,y){
    if(chosen.some(p=>p.x===x && p.y===y))return false
    const overlaps=b=>b.x<x+w && x<b.x+b.w && b.y<y+h && y<b.y+b.h
    if(blocked.some(overlaps))return false
    if(regions && !regions.some(region=>region.testPoint({x:x+w/2,y:y+h/2,elevation:t.elevation})))return false
    // Only earlier reservations that actually cover a legal candidate
    // can unblock it. Fixed tokens never move in this batch.
    const blocker=placed.find(([,rect])=>overlaps(rect))
    if(blocker)conflicts?.add(blocker[0])
    return !blocker
  }
  // Only sample boundaries on backtracking. A central placement can
  // split the remaining area into strips too narrow for the next token.
  function* candidates(point,step){
    chosen.push(point)
    yield point
    if(chosen.length!==1 || !(step>0))return
    for(const box of [...(regions??[]).map(region=>region.bounds).filter(Boolean),r]){
      const left=r.x+step*Math.max(0,Math.ceil((box.x-r.x)/step))
      const top=r.y+step*Math.max(0,Math.ceil((box.y-r.y)/step))
      const right=r.x+step*Math.floor((Math.min(r.right,box.right)-w-r.x)/step)
      const bottom=r.y+step*Math.floor((Math.min(r.bottom,box.bottom)-h-r.y)/step)
      if(!(left<=right && top<=bottom))continue
      for(const y of new Set([top,bottom]))for(const x of new Set([left,right])){
        if(!open(x,y))continue
        const corner={x,y}
        chosen.push(corner)
        yield corner
      }
    }
  }
  if(keep && open(t.x,t.y)){
    yield* candidates({x:t.x,y:t.y},scene.grid.size)
  }
  // Prefer grid positions. Finer sampling accommodates narrow or gridless Regions.
  for(const step of [scene.grid.size, Math.max(8,scene.grid.size/4)]){
    if(!(step>0))continue
    for(;;){
      let min=Infinity,best
      for(const y of axis(r.y,r.bottom-h,step,origin.y)){
        const dy=(origin.y-y)**2
        if(dy>min)break
        for(const x of axis(r.x,r.right-w,step,origin.x)){
          const distance=dy+(origin.x-x)**2
          if(distance>min)break
          if(distance===min && (y>best.y || (y===best.y && x>=best.x)))continue
          if(!open(x,y))continue
          min=distance
          best={x,y}
          break
        }
      }
      if(!best)break
      yield* candidates(best,step)
    }
    if(chosen.length)return
  }
}

export function nearest(t,to,reserved=new Map(),origin=t,keep=false){
  const best=positions(t,to,reserved,origin,keep).next().value
  if(!best)throw noPosition(t,to)
  return best
}
// Removal hides the token without forgetting a GM's existing visibility choice.
export function tokenPlacement(token, zone, coords) {
  if (zone === null) return { _id:token.id, hidden:true, 'flags.mutts.removed':true,
    ...(!token.flags?.mutts?.removed && token.hidden && {'flags.mutts.hiddenBeforeRemoval':true}) }
  return { _id:token.id, 'flags.mutts.zone':zone, ...coords,
    ...(coords && mapped(token.parent) && {'flags.mutts.gap':''}),
    ...(token.flags?.mutts?.removed && {hidden:!!token.flags.mutts.hiddenBeforeRemoval, 'flags.mutts.removed':false,
      ...(token.flags.mutts.hiddenBeforeRemoval && {'flags.mutts.hiddenBeforeRemoval':false})}) }
}

export function tokenMoves(t, to, point) {
  const scene = t.parent, reserved = new Map(), updates = []
  function add(token, n, coords) {
    let chosen
    if (n !== null && mapped(scene)) {
      chosen = coords ?? (at(token,token).includes(n) && !reserved.size ? {x:token.x,y:token.y} : nearest(token,n,reserved))
      reserved.set(token.id, {...chosen,...size(token)})
    }
    updates.push(tokenPlacement(token,n,chosen))
  }
  add(t, to, point)
  if (!t.flags?.mutts?.independentItem)
    for (const other of scene.tokens) {
      if (!other.flags?.mutts?.independentItem) continue
      const item = tokenDoc(other)
      if (!item || item.actor?.uuid !== t.actor?.uuid) continue
      const entry = independentEntry(item)
      if (!removed(item) && independentRules(entry).anchored) add(other, to)
    }
  return { action: 'update', documentName: 'Token', parent: scene, updates, muttsRelocate: true, animate: false }
}
export function relocate(doc, to, changes, operations, point, t = tokenFor(doc), parentChanges = {}) {
  if (!t) throw new Error('Place the recipient token before moving.')
  const combat = globalThis.game.combat,
    prior = placement(doc)
  if (prior) {
    const key = 'flags.mutts.placements.' + combat.id
    if (doc.documentName === 'Item')
      parentChanges[key + '.children.' + independentEntry(doc).id] = to
    else {
      changes[key + '.zone'] = to
      for (const item of doc.items) {
        if (item.type !== 'skill' || !item.system.portable) continue
        const s = independentEntry(item)
        if (s.function === 'Independent' && independentRules(s).anchored && prior.children[s.id] !== null)
          changes[key + '.children.' + s.id] = to
      }
    }
  }
  if (Object.keys(parentChanges).length) operations.push(documentUpdate(doc.actor, parentChanges))
  operations.push(tokenMoves(t, to, point))
}
