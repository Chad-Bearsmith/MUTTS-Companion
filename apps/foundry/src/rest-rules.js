import { groupMagnitude, isEffectActive } from '@mutts/core/library/skill-totals'
import { packLockKey } from '@mutts/core/domain/sheet'
import { catalog } from './exchange.ts'
import { receipt } from './magnitude.ts'

const missed='Going Without Rest'
const definitionId='condition.bane.fatigue'
const pin={packId:catalog.id,contentVersion:catalog.contentVersion,rulesRevision:catalog.rulesRevision,definitionId}
export const fatigue=e=>e.kind==='Bane' && (e.catalog ? e.catalog.packId===catalog.id && e.catalog.definitionId===definitionId : e.name.trim().toLowerCase()==='fatigue')

export function effectiveFatigue(effects){
  return groupMagnitude(effects.filter(e=>fatigue(e) && isEffectActive(e)))
}

export function restedEffects(saved,live){
  const cleared=saved.filter(e=>!fatigue(e))
  // A Flaw recreates its automatic source if deleted. Retain its identity at zero.
  for(const source of live.filter(e=>fatigue(e) && e.automatic))cleared.push({...source,current:0})
  return cleared
}

// Going Without Rest and R25. Modify only the incoming ten points each Interval.
export function missedInterval(effects,liveEffects,markedId){
  const prior=effects.find(e=>fatigue(e)&&e.static&&(e.id===markedId||(!markedId && e.source===missed)))
  const next=receipt({id:prior?.id??crypto.randomUUID(),name:'Fatigue',kind:'Bane',source:missed,active:true,
    static:true,baseline:10,current:10,catalog:pin},liveEffects,packLockKey(pin))
  const increment=next.current
  if(prior){
    next.current+=prior.current
    next.baseline+=(prior.baseline??prior.current)
  }
  if(!Number.isSafeInteger(next.current)||!Number.isSafeInteger(next.baseline))throw new Error('Fatigue Magnitude exceeds the supported range.')
  return {prior,next,increment}
}

// Damage & Defeat → Resting. Only a Critical Failure increases Damage Value.
export function restingDamage(current,threshold,{degrees,critical}){
  if(degrees>=0)return critical?0:Math.max(0,current-degrees)
  return critical?Math.min(threshold??Number.MAX_SAFE_INTEGER,current-degrees):current
}
