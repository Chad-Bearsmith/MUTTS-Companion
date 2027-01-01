import { deleteField } from './field-deletion.js'
import { allowedInZone } from '@mutts/core/domain/environment'
import {zoneOf,tokenFor} from './zone-position.js'
// SRD · Environmental Effects. Occupants read the
// current zone source so entering or leaving never produces an application trigger.
import {conditionPin,refreshCondition} from '@mutts/core/library/official-rules'
import {effectDisplayName} from '@mutts/core/domain/bound-name'
import {sameCondition} from './magnitude.ts'

export const isZone=doc=>doc?.type==='environment'
export const memberKey=uuid=>uuid.replaceAll('.','_')

export function zoneSources(zone){
  return Object.entries(zone.system.conditions).filter(([,e])=>allowedInZone(e.catalog?.definitionId)).map(([id,entry])=>{
    const source={...entry,id,source:zone.name,static:false,baseline:null,active:true}
    refreshCondition(source)
    return source
  })
}

// A library Actor becomes active only through a token on this Scene.
export function onScene(zone,scene=globalThis.canvas?.scene){
  return Array.from(scene?.tokens??[]).some(t=>(zone.id && t.actorId===zone.id) || (zone.uuid && t.actor?.uuid===zone.uuid))
}
export function occupantEffects(uuid,zones=globalThis.game?.actors,scene=globalThis.canvas?.scene,combat){
  if(!uuid || !zones)return []
  const n=zoneOf(tokenFor({uuid},scene),combat)
  const effects=[]
  for(const zone of zones){
    if(!isZone(zone) || !zone.system.coverage?.[n] || !onScene(zone,scene))continue
    for(const e of zoneSources(zone))effects.push({...e,zoneMagnitude:e.current,id:zone.id+'/'+e.id,environment:zone.uuid})
  }
  return effects
}

export function zoneCondition(def,magnitude,binding={}){
  if(!allowedInZone(def.id))throw new Error(def.label+' cannot be applied by an Environmental Zone.')
  if(!Number.isSafeInteger(magnitude)||magnitude<1)throw new Error('Enter a positive whole Magnitude.')
  return {kind:def.kind,name:def.label,current:magnitude,catalog:{...conditionPin,definitionId:def.id},...binding}
}

export function reduceZone(zone,selected,amount){
  if(!zone.system.interactible)throw new Error('This Environmental Zone is no longer Interactable.')
  const source=zoneSources(zone).find(e=>e.id===selected?.first.id && sameCondition(e,selected.first))
  if(!source || !Number.isSafeInteger(amount)||amount<1)throw new Error('Review the Environmental effect and its Magnitude again.')
  const next=Math.max(0,source.current-amount)
  return {changes:next?{['system.conditions.'+source.id+'.current']:next}:{['system.conditions.'+source.id]:deleteField()},
    details:effectDisplayName(source)+' · Magnitude '+source.current+' → '+next+(next?'':' · Removed')}
}
