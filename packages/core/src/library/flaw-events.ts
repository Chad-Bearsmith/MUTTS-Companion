// SRD · Flaw Tags, N When X / Success / Failure. X may also name a custom Tag.
import { bareName, tagDisplayName } from '../domain/bound-name.ts'
import type { Skill } from '../domain/sheet.ts'
import { coreReference } from './official-rules.ts'
import { referencedTags } from './skill-totals.ts'

export const whenCategories = ['Damage','Bane','Boon','Unique','Restriction']
export const whenBinding = (id?: string) => ['flaw.n-when-x','flaw.n-when-x-success','flaw.n-when-x-failure'].includes(id ?? '')
export const whenHelp = 'Choose a Skill or a Damage, Bane, Boon, Unique or Restriction Tag.'

export function whenChoices(skills: readonly Skill[], stamina: boolean) {
  const tags = skills.flatMap(s => referencedTags(s.tags))
  const choices = new Map<string, {value:string; label:string; detail:string}>()
  function group(detail:string, labels:string[]) {
    for(const value of labels.map(bareName).filter(Boolean).sort((a,b)=>a.localeCompare(b,undefined,{numeric:true}))) {
      const key=value.toLowerCase()
      if (!choices.has(key)) choices.set(key,{value,label:value,detail})
    }
  }
  group('Skill',['Health',...(stamina?['Stamina']:[]),...skills.map(s=>s.name)])
  for(const category of whenCategories) group(category,[
    ...tags.filter(t=>t.category===category).map(tagDisplayName),
    ...coreReference.tags.filter(t=>t.category===category && t.contexts.includes('Skill') && t.label!=='Z').map(t=>t.label),
  ])
  return [...choices.values()]
}

export type FlawRoll = {summoned?:boolean; skillName?:string; skillId?:string; name?:string; flawSkillTags?:string[]}
export type Incoming = {action:string; conditionName?:string; tagName?:string}
const normalized=(value?:string)=>String(value??'').trim().replace(/^\[(.*)\]$/,'$1').trim().toLowerCase()
const same=(a?:string,b?:string)=>Boolean(normalized(a)) && normalized(a)===normalized(b)

export function matchesIncoming(rule:string,binding:string,effect:Incoming,success:boolean,category?:string|null){
  if(!success || !effect)return false
  const kind=effect.action==='damage'?'damage':/^condition\.(bane|boon)\./.exec(effect.action)?.[1]
  if(!kind)return false
  if(rule==='flaw.n-on-x'){
    if(category && category.toLowerCase()!==kind)return false
    if(effect.conditionName)return same(binding,effect.conditionName) || same(binding,effect.conditionName+' '+kind)
    return same(binding,effect.tagName)
  }
  return rule==='flaw.n-on-'+kind
}

export function matchesUse(rule:string,binding:string,roll:FlawRoll,outcome?:string){
  if(roll.summoned)return rule==='flaw.n-when-summon' || rule==='flaw.n-when-summon-x' && same(binding,roll.skillName)
  const skill=roll.skillName??(['health','stamina'].includes(roll.skillId??'')?roll.skillId:roll.name)
  const bound=[skill,...(roll.flawSkillTags??[])].some(name=>same(binding,name))
  switch(rule){
    case 'flaw.n-when-x':return bound
    case 'flaw.n-when-success':return outcome==='success'
    case 'flaw.n-when-failure':return outcome==='failure'
    case 'flaw.n-when-x-success':return bound && outcome==='success'
    case 'flaw.n-when-x-failure':return bound && outcome==='failure'
    default:return false
  }
}
