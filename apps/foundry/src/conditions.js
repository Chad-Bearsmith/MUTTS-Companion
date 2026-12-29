import { disables } from '@mutts/core/library/passive-conditions'
import { allowedInZone } from '@mutts/core/domain/environment'
import {environmentalMagnitude} from '@mutts/core/library/environmental-magnitude'
// Banes & Boons, Passive Skills and Flaw Rules. Only the live game view is derived.
import { bareName, effectDisplayName, tagDisplayName } from '@mutts/core/domain/bound-name'
import { findLinkedTag, tagVariableValue } from '@mutts/core/library/reference'
import { syncAutomaticPlay } from '@mutts/core/library/automatic-play'
import { reference, catalog } from './exchange.ts'

const savedEligibility=new WeakMap()
export function portableSources(effects){
  return effects.filter(e=>!e.environment).map(e=>{
    if(e.automatic || !savedEligibility.has(e))return e
    const next={...e}
    delete next.conditionConfirmed
    const eligibility=savedEligibility.get(e)
    if(eligibility)next.eligibility=eligibility
    else delete next.eligibility
    return next
  })
}
export const explanations = new WeakMap()
export function conditionBinding(tag, defaultKind) {
  const nested = tag.nestedTag
  const def = nested && findLinkedTag(reference,nested)
  let name = bareName(tagVariableValue(tag,'X'))
  let kind = defaultKind
  if (def && ['Bane','Boon'].includes(def.category)) {
    kind = def.category
    if (['bane.z-bane','boon.z-boon','flaw-bane.z-bane'].includes(def.id)) name = bareName(tagVariableValue(nested,'Z'))
  } else {
    const exact=catalog.conditions.find(c=>!allowedInZone(c.id) && c.label.toLowerCase()===name.toLowerCase())
    if(exact)return {name,kind:exact.kind}
    const typed = name.match(/^(.+)\s+(Bane|Boon)$/i)
    if (typed) { name = typed[1].trim(); kind = /^bane$/i.test(typed[2]) ? 'Bane' : 'Boon' }
  }
  return {name,kind}
}

export function matchesBinding(effect,{name,kind}) {
  return (!kind || effect.kind===kind) && bareName(effectDisplayName(effect)).toLowerCase()===name.toLowerCase()
}

// A recursive dependency or missing binding needs a table ruling. Unconditional sources can
// establish a condition independently of a cycle. No evaluation changes a saved source.
export function livePlay(record, limits, affectsHealth, environmentalSources) {
  const {sheet}=record
  function resolve(state,owners,old,independent) {
    const bySource=new Map()
    for(const owner of owners) for(const tag of [...owner.tags,...(owner.bane?[owner.bane]:[])])
      bySource.set('auto:'+owner.id+'/'+tag.id,owner)
    const effects=state.effects=state.effects.map(e=>{
      const next={...e}
      delete next.inactivated // Companion derives this from its current sources.
      return next
    })
    if(environmentalSources)effects.push(...environmentalSources(independent))
    const memo=new Map(), visiting=new Set()
    const definition=t=>findLinkedTag(reference,t)?.id
    function present(binding,candidates) {
      if(!binding.name || (!binding.kind && new Set(candidates.map(e=>e.kind)).size>1))return null
      const outcomes=candidates.map(e=>{
        if(!e.active || !e.current)return false
        if(visiting.has(e))return null
        const result=evaluate(e)
        return result===null && old.get(e.id)?.conditionConfirmed ? true : result
      })
      return outcomes.includes(true)?true:outcomes.includes(null)?null:false
    }
    const incompatible=new Set()
    function predicate(tag,owner) {
      const id=definition(tag)??''
      const rule=id.split('.')[1]
      if(rule==='if-x'||rule==='if-not-x'){
        const binding=conditionBinding(tag)
        const value=present(binding,effects.filter(e=>matchesBinding(e,binding)))
        return value===null?null:rule==='if-not-x'?!value:value
      }
      if(rule==='over-n-10-wounded'||rule==='under-n-10-wounded'){
        const n=tagVariableValue(tag,'N')
        if(!/^\+?\d+$/.test(n) || Number(n)<1 || !Number.isSafeInteger(Number(n)))return null
        const health=[], own=[]
        if(state.defeatThreshold===null)for(const source of effects){
          if(!source.active || !source.current || !affectsHealth(source,independent))continue
          const enabled={...source,eligibility:undefined}
          if(bySource.get(source.id)===owner){own.push(enabled);continue}
          if(visiting.has(source))return null
          const result=evaluate(source)
          if(result===null && !old.get(source.id)?.conditionConfirmed)return null
          if(result!==false)health.push(enabled)
        }
        function meets(sources){
          const threshold=limits({...state,effects:sources},independent).defeat
          if(threshold==null)return null
          const left=BigInt(state.damage)*10n,right=BigInt(threshold)*BigInt(n)
          return rule.startsWith('over')?left>=right:left<=right
        }
        const without=meets(health)
        if(own.length){
          const withOwner=meets([...health,...own])
          if(withOwner!==without){
            // R18: a Flaw that invalidates its own wound threshold is incompatible.
            if(owner.bane && without===true && withOwner===false){incompatible.add(owner);return false}
            return null
          }
        }
        return without
      }
      if(rule==='if-wounded')return state.damage>0
      if(rule==='if-not-wounded')return state.damage===0
      if(rule==='if-defeated')return state.defeated
      if(rule==='if-not-defeated')return !state.defeated
      return null
    }
    for(const e of effects){
      const owner=bySource.get(e.id)
      if(owner?.tags.some(t=>definition(t)==='unique.activated') && !old.has(e.id))e.active=false
    }
    function evaluate(e) {
      if(memo.has(e))return memo.get(e)
      if(visiting.has(e))return null
      visiting.add(e)
      if(e.environment){
        // Resolve only the matching modifiers. Use the same dependency and
        // table-confirmation rules as ordinary conditional sources.
        let uncertain=false
        e.current=environmentalMagnitude(e,effects,source=>{
          if(!source.active)return false
          const result=evaluate(source)
          if(result===null && !old.get(source.id)?.conditionConfirmed){uncertain=true;return false}
          return result!==false && source.current>0
        })
        visiting.delete(e)
        if(uncertain)return null
        memo.set(e,e.current>0)
        return e.current>0
      }
      const owner=bySource.get(e.id)
      const predicates=(owner?.tags??[]).filter(t=>/^(restriction|flaw)\.(if-|over-|under-)/.test(definition(t)??''))
      const values=predicates.map(tag=>predicate(tag,owner))
      const reasons=predicates.map(tagDisplayName)
      if(incompatible.has(owner))reasons.push('Incompatible Wound Threshold')
      if(!owner && e.eligibility)values.push(e.eligibility==='table'?null:e.eligibility!=='inactive')
      if(owner?.function==='Passive'){
        const disabled=present({name:'Disable',kind:'Bane'},effects.filter(b=>disables(b,owner)))
        if(disabled!==false){
          values.push(disabled===null?null:false)
          reasons.push('Disabled')
        }
      }
      if(e.kind==='Boon'){
        const blockers=effects.filter(b=>b.catalog?.definitionId==='condition.bane.inactivate-x' && matchesBinding(e,{name:bareName(b.variable??''),kind:'Boon'}))
        if(blockers.length){
          const blocked=present({name:'Inactivate',kind:'Bane'},blockers)
          values.push(blocked===null?null:!blocked)
          if(blocked!==false)reasons.push('Inactivate '+effectDisplayName(e))
        }
      }
      visiting.delete(e)
      const result=values.includes(false)?false:values.includes(null)?null:true
      if(reasons.length)explanations.set(e,reasons.join(' · '))
      // An unresolved branch may have a separate provider still being evaluated.
      if(result!==null)memo.set(e,result)
      return result
    }
    const resolved=effects.map(evaluate)
    effects.forEach((e,i)=>{
      if(e.environment)return
      savedEligibility.set(e,e.eligibility)
      if(resolved[i]===true)delete e.eligibility
      else e.eligibility=resolved[i]===false?'inactive':'table'
      if(e.eligibility==='table' && old.get(e.id)?.conditionConfirmed)e.conditionConfirmed=true
    })
    return state
  }
  return syncAutomaticPlay(record.play,sheet,reference,[],catalog,resolve)
}
