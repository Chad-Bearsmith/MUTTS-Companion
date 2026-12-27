// SRD · Reaction Skills, Trigger Tags, Restriction Tags. One event per
// rolled Skill, even when several of its Tags or targets match.
import { bareName, tagDisplayName } from '../domain/bound-name.ts'
import type { Skill } from '../domain/sheet.ts'
import { linked } from './skill-payment.ts'
import { tagVariableValue } from './reference.ts'
import type { Trigger } from './targeting.ts'

const norm = (name: string) => bareName(name).toLowerCase()
const binding = (tag: Skill['tags'][number]) => norm(String(tagVariableValue(tag, 'X') ?? ''))

// Store only trigger facts from the effective declaration, never the whole sheet.
export function eventTags(skill: Skill, damage?: string) {
  const keys = new Set<string>([skill.function === 'Action' ? 'action' : skill.function === 'Reaction' ? 'reaction' : 'other'])
  for (const {id, tag} of linked(skill)) {
    const name = norm(tagDisplayName(tag))
    if (tag.category === 'Damage' && damage && name !== norm(damage)) continue
    if (id?.startsWith('effect.') || id?.startsWith('opposition.')) {
      if (id === 'effect.remove-specific') keys.add('remove-x:' + binding(tag))
      else keys.add(id.split('.')[1])
    }
    if (['Damage', 'Bane', 'Boon'].includes(tag.category ?? '')) keys.add(tag.category!.toLowerCase())
    if (['Damage', 'Bane', 'Boon', 'Unique', 'Restriction'].includes(tag.category ?? ''))
      keys.add('x:' + name)
  }
  return [...keys]
}

export function acceptsEvent(skill: Skill, self: string, event: Trigger, sourceSkill: string | undefined, keys: string[]) {
  event=relevantEvent(skill,event)
  const own = event.source === self
  if (own && sourceSkill === skill.id) return false
  const targeted = event.recipients.includes(self)
  const ids = new Set(linked(skill).map(t => t.id))
  const defend = ids.has('opposition.defend')
  const oppose = ids.has('opposition.oppose')
  const attack = keys.some(k => ['attack', 'damage', 'bane'].includes(k))
  if (keys.includes('x:unreactable') && !(defend || oppose)) return false
  if ((defend || oppose) && !(attack ? defend && !keys.includes('x:undefendable') :
      oppose && !keys.includes('x:unopposable'))) return false
  if (event.outcomes && (defend || oppose || ids.has('effect.support') || ids.has('unique.interpose'))) return false
  if (ids.has('effect.support') && !sourceSkill) return false
  // SRD 42 · Innate Trigger Loops. B → C → B is legal. The second
  // B → C edge would repeat the same ordered pair in this branch.
  const chain=event.innateChain
  if(ids.has('unique.innate')&&chain?.some((child,i)=>child===self+'/'+skill.id&&chain[i+1]===chain[0]))return false
  if (ids.has('restriction.if-initial-success') && !(event.initial !== undefined && event.initial >= 0) ||
      ids.has('restriction.if-initial-failure') && !(event.initial !== undefined && event.initial < 0) ||
      ids.has('restriction.if-success') && !event.outcomes?.success.length ||
      ids.has('restriction.if-failure') && !event.outcomes?.failure.length) return false
  let matches = false
  for (const { id, tag } of linked(skill)) {
    if (id === 'restriction.reactive' && own || id === 'restriction.self-active' && !own ||
        id === 'restriction.if-targeted' && !targeted || id === 'restriction.if-not-targeted' && targeted) return false
    if (!id?.startsWith('trigger.on-')) continue
    const key = id.slice('trigger.on-'.length)
    if (key === 'all' || key === 'attack' && attack || keys.includes(key.endsWith('x') ? key + ':' + binding(tag) : key)) matches = true
  }
  return matches
}

// SRD · Criticals & Final Degrees of Success, Reaction Skills. The adjustment
// itself is an output, independent of modifiers on e.g. a secondary Bane.
export function reactionFinal(n:number, roll?:{choice?:string;degrees:number;minimal?:boolean}) {
  const bounded=roll?.choice ? (roll.degrees<0?Math.min(0,n):Math.max(0,n)) : n
  return roll?.minimal ? Math.min(1,bounded) : bounded
}
export function linkKind(keys:string[] = []) {
  if(keys.includes('defend') || keys.includes('oppose')) return 'opposing'
  if(keys.includes('support')) return 'support'
}
export interface ReactionLink {
  source: string
  results: {target:string; value:number}[]
  keys:string[]
  pending:boolean
  label:string
}
export function reactionTotals(links:ReactionLink[], key:string) {
  const totals={opposing:0,support:0}
  for(const link of links) {
    const kind=linkKind(link.keys)
    if (!kind||link.pending) continue
    // A single Skill targeting both the initiator and recipient counts once.
    const row=link.results.find(r=>r.target===link.source)??link.results.find(r=>r.target===key)
    if(row) totals[kind]+=Math.max(0,row.value)
  }
  return totals
}

export function effectKeys(action:string,name='') {
  const kind=action.toLowerCase().replace(/^condition\.(bane|boon)\..*/, '$1')
  if(kind==='damage'||kind==='bane'||kind==='boon')
    return [kind,'x:'+norm(name),...(kind==='boon'?[]:['attack'])]
  if(kind==='degrees')return [norm(name)]
  if(kind==='heal')return ['recover']
  if(kind==='remove'){
    const selection=norm(name).replace(/^remove(?: |$)/,'')
    if(!selection)return ['remove']
    return [selection==='bane'||selection==='boon'?'remove-'+selection:'remove-x:'+selection]
  }
  return [kind]
}

// SRD 42 · If Success/Failure: a successful Bane cannot satisfy On Piercing
// when the Piercing effect on the very same target failed.
export function relevantEvent(skill:Skill,event:Trigger):Trigger {
  if(!event.outcomes || !event.effects?.length)return event
  const keys=linked(skill).flatMap(({id,tag})=>{
    if(!id?.startsWith('trigger.on-'))return []
    const key=id.slice('trigger.on-'.length)
    return [key.endsWith('x')?key+':'+binding(tag):key]
  })
  if(keys.some(k=>['all','action','reaction','other','stamina','health'].includes(k)))return event
  const matches=event.effects.filter(e=>e.keys.some(k=>keys.includes(k)))
  // A declared Remove with no selections has no outcome. Do not borrow
  // success or failure from a different effect on the same Skill.
  // Tags such as Innate can describe a whole Skill without their own receipt.
  if(!matches.length && keys.some(k=>k.startsWith('x:')||k==='attack'))return event
  const outcomes={success:matches.filter(e=>!e.failed).map(e=>e.target),failure:matches.filter(e=>e.failed).map(e=>e.target)}
  return {...event,outcomes}
}

// For an external event only. A hint filters the sheet, never fabricates an
// event receipt, pays a cost, or modifies the external result.
export const tableEvents = ['Damage','Bane','Boon','Movement','Recovery','Stamina','Health','Action Skill','Reaction Skill','Other']
export type TableEvent = { kind:string; tag:string; origin:string; target:string; initial:string; timing:string }
export const defaultTableEvent:TableEvent={kind:'Damage',tag:'',origin:'Other',target:'Me',initial:'',timing:'Before Resolution'}

export function tableFields(event:TableEvent, skills:Skill[]) {
  const hasInitial=skills.some(skill=>linked(skill).some(t=>t.id?.startsWith('restriction.if-initial-')))
  const rolled=event.kind.endsWith('Skill')||['Stamina','Health'].includes(event.kind)
  return [
    {key:'kind',label:'Trigger Event',values:tableEvents},
    ...(['Damage','Bane','Boon'].includes(event.kind)||event.kind.endsWith('Skill')?
      [{key:'tag',label:event.kind.endsWith('Skill')?'Tags (Comma Separated)':event.kind+' Type',values:null}]:[]),
    {key:'origin',label:'Initiator',values:rolled?['Other','Me']:['Other','Me','Effect']},
    ...(['Stamina','Health'].includes(event.kind)?[]:[{key:'target',label:'Targets',values:['Me','Others','Me and Others','None']}]),
    ...(hasInitial&&rolled?[{key:'initial',label:'Initial Result',values:['','Success','Failure']}]:[]),
    {key:'timing',label:'Timing',values:['Before Resolution','After Success','After Failure','After Mixed Results']},
  ] as {key:keyof TableEvent;label:string;values:string[]|null}[]
}

export function matchesTableEvent(skill:Skill, event:TableEvent) {
  const {kind,origin,target,initial,timing}=event
  const universal=['Stamina','Health'].includes(kind)
  const isSkill=kind.endsWith('Skill')
  const source=origin==='Me'?'me':'other'
  const recipients=universal||target==='None'?[source]:target==='Me'?['me']:target==='Others'?['recipient']:['me','recipient']
  const trigger:Trigger={source,recipients}
  if(initial&&(isSkill||universal))trigger.initial=initial==='Success'?0:-1
  if(timing!=='Before Resolution')trigger.outcomes={
    success:timing==='After Failure'?[]:recipients,
    failure:timing==='After Success'?[]:recipients,
  }
  const key=kind==='Movement'?'move':kind==='Recovery'?'recover':kind.split(' ')[0].toLowerCase()
  const keys=isSkill?[key]:['other',key]
  if(isSkill||['damage','bane','boon'].includes(key)){
    for(const part of event.tag.split(',')){
      const tag=norm(part.trim())
      if(!tag)continue
      keys.push('x:'+tag)
      if(isSkill)keys.push(tag.replaceAll(' ','-'))
    }
  }
  return acceptsEvent(skill,'me',trigger,isSkill||universal?'external':undefined,keys)
}

// Keep the prompt compact while making target restrictions explicit.
export function reactionHints(skill:Skill) {
  const tags=new Set(linked(skill).map(t=>t.id))
  return [
    tags.has('range.self-only') && 'Self Only',
    tags.has('restriction.source-only') && 'Source Only',
    tags.has('restriction.recipient-only') && 'Recipient Only',
    tags.has('unique.interpose') && 'Interpose',
  ].filter(Boolean).join(' · ')
}
export function triggerRole(trigger:Pick<Trigger,'source'|'recipients'>,id:string){
  return [trigger.source===id&&'Initiator',trigger.recipients.includes(id)&&'Recipient'].filter(Boolean).join(' · ')
}
