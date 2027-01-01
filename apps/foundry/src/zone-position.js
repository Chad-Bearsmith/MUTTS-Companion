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
// Test actual token footprints against other tokens. Prefer grid positions,
// falling back to a finer scan for narrow Regions and gridless scenes.
export function nearest(t, to, reserved = new Map(), origin = t, keep = false) {
  const { w, h } = size(t),
    scene = t.parent,
    { sceneRect: r } = scene.dimensions
  const blocked = Array.from(scene.tokens)
    .filter((o) => o !== t && !o.flags?.mutts?.removed && !reserved.has(o.id))
    .map((o) => ({ ...size(o), x: o.x, y: o.y }))
    .concat([...reserved.values()].filter(Boolean))
  const open = (x,y) => (to == null || at(t, {x,y}).includes(to)) &&
    !blocked.some(b => b.x < x+w && x < b.x+b.w && b.y < y+h && y < b.y+b.h)
  if (keep && open(t.x,t.y)) return {x:t.x,y:t.y}
  let best,
    min = Infinity
  for (const step of [scene.grid.size, Math.max(8, scene.grid.size / 4)]) {
    for (let y = r.y; y <= r.bottom - h; y += step)
      for (let x = r.x; x <= r.right - w; x += step) {
        const distance = (origin.x - x) ** 2 + (origin.y - y) ** 2
        if (
          distance >= min ||
          !open(x,y)
        )
          continue
        min = distance
        best = { x, y }
      }
    if (best) break
  }
  if (!best)
    throw new Error(
      'No open position for ' + t.name + (to == null ? '' : ' in Zone ' + to) + '. Clear space or place the token manually.',
    )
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
