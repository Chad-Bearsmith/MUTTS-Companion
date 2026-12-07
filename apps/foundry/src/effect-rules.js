// Banes & Boons, Movement, and Skill Tags. These functions calculate proposals only.
import { bareName, tagDisplayName, effectDisplayName } from '@mutts/core/domain/bound-name'
import { findLinkedTag, tagVariableValue } from '@mutts/core/library/reference'
import { resolveSkillTarget, skillTargets } from '@mutts/core/library/automatic-play'
import { effectTagTarget, conditionId, groupMagnitude, isEffectActive } from '@mutts/core/library/skill-totals'
import { packLockKey } from '@mutts/core/domain/sheet'
import { catalog, reference } from './exchange.ts'

const key=packLockKey({packId:catalog.id,contentVersion:catalog.contentVersion,rulesRevision:catalog.rulesRevision})
export const ruleOf=e=>conditionId(e,key)?.split('.').at(-1)
export const effectIdentity=e=>JSON.stringify([e.catalog?.definitionId,e.target??'',e.target?'':e.variable??''])
const name=v=>bareName(v??'').toLowerCase()
export function frozen(e,effects){
  return e.kind==='Boon' && effects.some(b=>ruleOf(b)==='inactivate-x' && isEffectActive(b) && name(b.variable)===name(effectDisplayName(e)))
}
export function movement(degrees,attempted,immobile){
  const max=Math.ceil(Math.max(0,degrees)/25)
  if(!Number.isSafeInteger(attempted)||attempted<0||attempted>max)return {max}
  const prevented=Math.min(attempted,immobile)
  return {max,prevented,moved:attempted-prevented}
}
// Boost and Hinder specify X when the Skill is built. Keep its identity on the roll.
function specifiedTarget(tag,def,variable){
  if(tag.nestedTag?.reference){
    if(findLinkedTag(reference,tag.nestedTag)?.id==='function.universal')return 'function:Universal'
    return effectTagTarget(tag.nestedTag)
  }
  const universal=resolveSkillTarget(variable,skillTargets([]),def.id)
  if(universal)return universal
  const candidates=reference.tags.filter(candidate=>candidate.label.toLowerCase()===variable.toLowerCase() && !candidate.parameters.length)
  const targets=candidates.map(candidate=>({label:candidate.label,detail:'Tag',category:candidate.category,
    id:effectTagTarget({reference:{...tag.reference,definitionId:candidate.id},variables:[]})}))
  return resolveSkillTarget(variable,targets,def.id)
}

export function conditionProposal(tag){
  const def=findLinkedTag(reference,tag)
  if(!def || !['Bane','Boon'].includes(def.category))return
  const cumulative=def.id.endsWith('.cumulative-x'), delayed=def.id.endsWith('.delayed-n-x')
  const turns=delayed?Number(tagVariableValue(tag,'N')):0
  if(delayed && (!Number.isSafeInteger(turns)||turns<1))return
  if(cumulative||delayed){
    const bound=tagVariableValue(tag,'X')
    const nested=tag.nestedTag
    if(nested){
      const inner=conditionProposal(nested)
      if(!inner || !inner.action.startsWith('condition.'+def.category.toLowerCase()+'.'))return
      return {...inner,cumulative:cumulative||inner.cumulative,delay:turns||inner.delay,label:tagDisplayName(tag)}
    }
    const fixed=catalog.conditions.find(d=>d.kind===def.category&&name(d.label)===name(bound))
    let selected=fixed, variable=''
    if(!selected){
      const suffix=' '+def.category.toLowerCase()
      if(name(bound).endsWith(suffix)){
        variable=bareName(bound).slice(0,-suffix.length)
        selected=catalog.conditions.find(d=>d.id==='condition.'+def.category.toLowerCase()+'.z')
      }else{
        selected=catalog.conditions.find(d=>d.kind===def.category && d.label.endsWith(' X') && name(bound).startsWith(name(d.label.slice(0,-2))+' '))
        if(selected)variable=bareName(bound).slice(selected.label.length-1)
      }
    }
    if(!selected)return
    return {action:selected.id,label:tagDisplayName(tag),tagName:bareName(bound),...(selected.id.endsWith('.z') && {conditionName:variable}),...(variable&&{variable}),cumulative,delay:turns}
  }
  const z=def.id.endsWith('.z-bane')||def.id.endsWith('.z-boon')
  const id=z?def.category.toLowerCase()+'.z':({'bane.control':'bane.controlled-by-x','bane.compel':'bane.compel-x'})[def.id]??
    def.id.replace(/-x-(function|universal-or-category|damage-bane-boon)$/, '-x')
  const c=catalog.conditions.find(d=>d.id==='condition.'+id)
  if(!c)return
  const variable=bareName(tagVariableValue(tag,z?'Z':'X'))
  const label=tagDisplayName(tag)
  const bound=variable && ['condition.boon.boost-x','condition.bane.hinder-x'].includes(c.id)
  return {action:c.id,...(z && variable && {conditionName:variable}),...(bound && {bindingDefinition:def.id,boundTarget:specifiedTarget(tag,def,variable)}),label:c.kind+' · '+(z&&variable?variable:label),tagName:label,...(variable&&{variable}),...(def.id==='bane.control'&&{controller:true})}
}
export function fortuneGroups(groups,profile){
  const names=[profile.skillName,profile.skillId,profile.fn,...(profile.tags??[])].map(name)
  return groups.filter(g=>{
    const rule=ruleOf(g.first)
    if(profile.unerring && g.first.kind==='Bane')return false
    if(!g.value || !['fortune','fortune-x','misfortune','misfortune-x'].includes(rule))return false
    if(!rule.endsWith('-x'))return true
    if(g.first.target && profile.targetIds?.includes(g.first.target))return true
    return names.includes(name(g.first.variable)) && Boolean(g.first.variable)
  })
}
export function fortuneMode(groups,profile={}){
  const advantage=Boolean(profile.lucky || profile.nextAdvantage || groups.some(g=>g.first.kind==='Boon'))
  const disadvantage=Boolean(profile.unlucky || profile.nextDisadvantage || groups.some(g=>g.first.kind==='Bane'))
  return advantage===disadvantage?'ordinary':advantage?'advantage':'disadvantage'
}
export function numberTag(tags,id){
  const tag=tags?.find(t=>findLinkedTag(reference,t)?.id===id)
  const n=tag&&Number(tagVariableValue(tag,'N'))
  return Number.isSafeInteger(n)&&n>0?n:0
}

// With ordinary sources, effective Magnitude is highest + other active sources.
// A new temporary source competes with the combined stackable Static sources as one group.
export function cumulativeSource(active,incoming,reusing){
  if(!active.length)return incoming
  const total=groupMagnitude(active)+incoming
  const others=active.length-(reusing?1:0)
  return Math.max(1,total-others)
}
