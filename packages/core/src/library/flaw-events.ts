import { boundSummon, isSummonSkill, summonBinding } from './summon-flaws.ts'
// SRD · Flaw Tags, N When X / Success / Failure. X may also name a custom Tag.
import { bareName, tagDisplayName } from '../domain/bound-name.ts'
import type { ManualTag, Skill } from '../domain/sheet.ts'
import {definitions,whenBinding,whenCategories,incompleteWhen,tagMatches} from './when-variables.ts'
export {whenBinding,whenCategories} from './when-variables.ts'
import { receiptNames } from './official-rules.ts'
import { referencedTags } from './skill-totals.ts'

export const whenHelp = 'Choose a Skill or a Damage, Bane, Boon, Unique or Restriction Tag.'

type Binding = NonNullable<ManualTag['whenTarget']>
export function whenChoices(skills: readonly Skill[], stamina: boolean, summonsOnly=false) {
  const tags = skills.flatMap(s => referencedTags(s.tags))
  const choices: {value:string; label:string; detail:string; target:Binding}[]=[]
  const seen=new Set<string>()
  function add(name:string,kind:string,id?:string) {
    const label=bareName(name), key=kind+'/'+(id??normalized(label))
    if(!label || seen.has(key))return
    seen.add(key)
    choices.push({label,value:label,detail:kind==='Skill' && !id?'Universal':kind,target:{kind,...(id && {id})}})
  }
  if(!summonsOnly)add('Health','Skill')
  if(!summonsOnly && stamina)add('Stamina','Skill')
  for(const skill of skills)if(!summonsOnly || isSummonSkill(skill))add(skill.name,'Skill',skill.id)
  if(!summonsOnly)for(const category of whenCategories){
    for(const t of tags)if(t.category===category)add(tagDisplayName(t),category)
    for(const t of definitions)if(t.category===category)add(t.label,category)
  }
  const counts=new Map<string,number>()
  for(const c of choices)counts.set(normalized(c.label),(counts.get(normalized(c.label))??0)+1)
  // Compute display text from the original list so numbering one option
  // cannot affect the remaining options or the stored Skill name.
  return choices.map(c=>{
    if(counts.get(normalized(c.label))===1)return c
    const duplicates=choices.filter(x=>x.detail===c.detail && same(c.label,x.label))
    const detail=c.detail+(duplicates.length>1?' '+(duplicates.indexOf(c)+1):'')
    return {...c,detail,value:c.label+' · '+detail}
  }).sort((a,b)=>whenCategories.indexOf(a.detail)-whenCategories.indexOf(b.detail) ||
    a.label.localeCompare(b.label,undefined,{numeric:true}))
}

export type WhenChoice = ReturnType<typeof whenChoices>[number]
export function selectWhen(tag:ManualTag, value:string, choices:WhenChoice[]) {
  const match=choices.find(c=>c.value===value)
  const next={...tag,variables:tag.variables.map(v=>v.name==='X'?{...v,value:match?.label??value}:v)}
  if(!next.variables.some(v=>v.name==='X'))next.variables.push({name:'X',value:match?.label??value})
  if(match)next.whenTarget=match.target
  else delete next.whenTarget
  return next
}

export function whenValue(tag:ManualTag,value:string,choices:WhenChoice[]) {
  const target=tag.whenTarget
  if(!target)return value
  return choices.find(c=>c.target.kind===target.kind && (target.id?target.id===c.target.id:!c.target.id && same(c.label,value)))?.value??value
}

export function whenIssue(value:string,choices:WhenChoice[],target?:Binding) {
  if(target?.kind==='Skill')return target.id && !choices.some(c=>c.target.id===target.id)?'Review the missing Skill.':''
  if(!target && choices.filter(c=>same(c.label,value)).length>1)return 'Choose which Skill or Tag this refers to.'
  if(incompleteWhen(value))return 'Specify X, Y and Z in the chosen Tag. N can stay unspecified.'
  return ''
}

export function canMatchWhen(tag:ManualTag,skills:readonly Skill[],stamina=true) {
  if(summonBinding(tag.reference?.definitionId))return !!boundSummon(tag,skills)
  if(!whenBinding(tag.reference?.definitionId))return true
  const value=tag.variables.find(v=>v.name==='X')?.value??''
  if(!value.trim())return false
  if(tag.whenTarget?.kind==='Skill')return true
  if(incompleteWhen(value))return false
  return !!tag.whenTarget || !skills.some(s=>same(s.name,value)) || !whenIssue(value,whenChoices(skills,stamina))
}

export type FlawRoll = {fn?:string; summoned?:boolean; skillName?:string; skillId?:string; name?:string; flawSkillTags?:string[];
  tags?:string[]; targetIds?:string[]; flawTags?:{kind:string;name:string}[]}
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

export function matchesUse(rule:string,binding:string,roll:FlawRoll,outcome?:string,target?:Binding){
  // SRD 50 · Untrained rolls can resolve, but never match a named Skill or Tag.
  if(roll.fn==='Untrained')return rule==='flaw.n-when-success'&&outcome==='success' ||
    rule==='flaw.n-when-failure'&&outcome==='failure'
  if(roll.summoned)return rule==='flaw.n-when-summon' || rule==='flaw.n-when-summon-x' &&
    (target?.id && roll.skillId ? target.id===roll.skillId : same(binding,roll.skillName))
  // A Skill binding without an ID is how the original picker stored Universals.
  // An Independent rolls Health but its own ID still owns Improvement.
  const id=roll.fn==='Independent'?'health':roll.skillId
  const universal=id==='health'||id==='stamina'
  const skill=universal?id:roll.skillName??roll.name
  const bound=target?.kind==='Skill' ? (target.id ? target.id===id :
    (universal || !id || !['health','stamina'].includes(normalized(binding))) && same(binding,skill)) :
    (!target && same(binding,skill)) || (!incompleteWhen(binding) && (roll.flawTags
      ? roll.flawTags.some(t=>(!target || t.kind===target.kind) && (t.kind==='Restriction'?receiptNames(t.name,roll):[t.name]).some(name=>tagMatches(binding,name,t.kind)))
      : (roll.flawSkillTags??[]).some(name=>receiptNames(name,roll).some(label=>tagMatches(binding,label,target?.kind)))))
  switch(rule){
    case 'flaw.n-when-x':return bound
    case 'flaw.n-when-success':return outcome==='success'
    case 'flaw.n-when-failure':return outcome==='failure'
    case 'flaw.n-when-x-success':return bound && outcome==='success'
    case 'flaw.n-when-x-failure':return bound && outcome==='failure'
    default:return false
  }
}
