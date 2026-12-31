// SRD · Reaction Skills, Trigger Tags, Restriction Tags. One event per
// rolled Skill, even when several of its Tags or targets match.
import { tagMatches } from './when-variables.ts'
import { bareName, tagDisplayName } from '../domain/bound-name.ts'
import type { Skill } from '../domain/sheet.ts'
import { referencedTags } from './skill-totals.ts'
import { linked } from './skill-payment.ts'
import { tagVariableValue } from './reference.ts'
import type { Trigger } from './targeting.ts'

const norm = (name: string) => bareName(name).toLowerCase()
const binding = (tag: Skill['tags'][number]) => norm(String(tagVariableValue(tag, 'X') ?? ''))

// On X must use the same match for event eligibility and per-effect outcomes.
function matchesKey(expected: string, actual: string) {
  return expected === actual || expected.startsWith('x:') && actual.startsWith('x:') &&
    tagMatches(expected.slice(2), actual.slice(2))
}

function matchesTrigger(key:string,keys:string[]) {
  return key==='all' || key==='attack' && keys.some(k=>['attack','damage','bane'].includes(k)) ||
    keys.some(actual=>matchesKey(key,actual))
}

// Store only trigger facts from the effective declaration, never the whole sheet.
export function eventTags(skill: Skill, damage?: string) {
  const keys = new Set<string>([skill.function === 'Action' ? 'action' : skill.function === 'Reaction' ? 'reaction' : 'other'])
  for (const {id, tag} of linked({...skill,tags:referencedTags(skill.tags)})) {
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

export function acceptsEvent(skill: Skill, self: string, event: Trigger, sourceSkill: string | undefined, keys: string[], untrained = false) {
  event=relevantEvent(skill,event,keys)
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
  if (ids.has('effect.support') && !sourceSkill && !untrained) return false
  // SRD 42 · Innate Trigger Loops. B → C → B is legal. The second
  // B → C edge would repeat the same ordered pair in this branch.
  const chain=event.innateChain
  if(ids.has('unique.innate')&&chain?.some((child,i)=>child===self+'/'+skill.id&&chain[i+1]===chain[0]))return false
  if (ids.has('restriction.if-initial-success') && !(event.initial !== undefined && event.initial >= 0) ||
      ids.has('restriction.if-initial-failure') && !(event.initial !== undefined && event.initial < 0) ||
      ids.has('restriction.if-success') && !event.outcomes?.success.length ||
      ids.has('restriction.if-failure') && !event.targetlessFailure && !event.outcomes?.failure.length) return false
  let matches = false
  for (const { id, tag } of linked(skill)) {
    if (id === 'restriction.reactive' && own || id === 'restriction.self-active' && !own ||
        id === 'restriction.if-targeted' && !targeted || id === 'restriction.if-not-targeted' && targeted) return false
    if (!id?.startsWith('trigger.on-')) continue
    const key = id.slice('trigger.on-'.length)
    if (matchesTrigger(key.endsWith('x') ? key + ':' + binding(tag) : key,keys)) matches = true
  }
  return matches
}

// SRD · Criticals & Final Degrees of Success, Reaction Skills. The adjustment
// itself is an output, independent of modifiers on e.g. a secondary Bane.
export function reactionFinal(n:number, roll?:{choice?:string;degrees:number;minimal?:boolean}) {
  const bounded=roll?.choice ? (roll.degrees<0?Math.min(0,n):Math.max(0,n)) : n
  return roll?.minimal ? Math.min(1,bounded) : bounded
}
// Opposition and Support use the same roll, but are separate effects.
export function linkKinds(keys:string[] = []) {
  const kinds: ('opposing'|'support')[]=[]
  if(keys.includes('defend') || keys.includes('oppose')) kinds.push('opposing')
  if(keys.includes('support')) kinds.push('support')
  return kinds
}

export function linkLabel(keys?:string[]) {
  return linkKinds(keys).map(kind=>kind==='support'?'Support':'Opposition').join(' and ')
}
export interface ReactionLink {
  source: string
  recipientOnly?: boolean
  results: {target:string; value:number}[]
  redirect?: {from:readonly string[]; to:string}
  keys:string[]
  pending:boolean
  label:string
}
// Keep results on their original targets until a replacement is confirmed.
// Only the recipients merged by this one Opposition compete for its value.
export function reactionResult(link:ReactionLink, key:string,kind=linkKinds(link.keys)[0]) {
  const wide=link.recipientOnly?undefined:link.results.find(r=>r.target===link.source)
  const {redirect}=link
  if(!redirect || kind!=='opposing')return wide??link.results.find(r=>r.target===key)
  if(key!==redirect.to)return wide??(redirect.from.includes(key)?undefined:link.results.find(r=>r.target===key))
  let best=wide
  for(const row of link.results){
    if((row.target===key||redirect.from.includes(row.target)) && (!best||row.value>best.value))best=row
  }
  return best
}

export function reactionTotals(links:ReactionLink[], key:string) {
  const totals={opposing:0,support:0}
  for(const link of links) {
    if (link.pending) continue
    for(const kind of linkKinds(link.keys)){
      const row=reactionResult(link,key,kind)
      if(row) totals[kind]+=Math.max(0,row.value)
    }
  }
  return totals
}

// SRD 50 · Expertise and Untrained rolls resolve once, with one set of
// adjustments even when the initiator is also the Reaction recipient.
// The initial value already includes the chosen Critical multiplier.
export function taskOutcome(roll:{degrees:number;choice?:string;weak?:boolean;minimal?:boolean},
  links:ReactionLink[], source:string) {
  const {support,opposing}=reactionTotals(links,source)
  const base=roll.weak && roll.degrees>0?Math.ceil(roll.degrees/2):roll.degrees
  const degrees=reactionFinal(base+support-opposing,roll)
  const success=roll.choice?roll.degrees>=0:degrees>=0
  return {degrees,success,support,opposing}
}

export function effectKeys(action:string,name='',modifiers:readonly string[]=[]) {
  const kind=action.toLowerCase().replace(/^condition\.(bane|boon)\..*/, '$1')
  if(kind==='damage'||kind==='bane'||kind==='boon')
    return [kind,'x:'+norm(name),...modifiers.map(m=>'x:'+norm(m)),...(kind==='boon'?[]:['attack'])]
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
export function relevantEvent(skill:Skill,event:Trigger,actual=event.eventTags):Trigger {
  if(!event.outcomes || !event.effects?.length)return event
  const keys=linked(skill).flatMap(({id,tag})=>{
    if(!id?.startsWith('trigger.on-'))return []
    const key=id.slice('trigger.on-'.length)
    const expected=key.endsWith('x')?key+':'+binding(tag):key
    // Only a matching Trigger Tag can broaden the set of relevant outcomes.
    return !actual || matchesTrigger(expected,actual) ? [expected] : []
  })
  if(keys.some(k=>['all','action','reaction','other','stamina','health'].includes(k)))return event
  const matches=event.effects.filter(e=>e.keys.some(k=>keys.some(expected=>matchesKey(expected,k))))
  // Pre-207 receipts stored the underlying condition without its modifier
  // names. Only recover a unique outcome per recipient. Never use a
  // sibling's outcome when a wrapped condition has no identifiable result.
  const inner = keys.flatMap(key => {
    const bare = key.replace(/^x:(?:(?:delayed (?:[0-9]+|n)|cumulative) )+/, 'x:')
    return bare === key ? [] : [bare]
  })
  if (!matches.length && inner.length) {
    const candidates = event.effects.filter(e =>
      (e.keys.includes('bane') || e.keys.includes('boon')) &&
      e.keys.filter(key => key.startsWith('x:')).length === 1 &&
      e.keys.some(key => inner.some(expected => matchesKey(expected,key))))
    for (const row of candidates)
      if (!candidates.some(other => other !== row && other.target === row.target)) matches.push(row)
  }
  // A declared Remove with no selections has no outcome. Do not borrow
  // success or failure from a different effect on the same Skill.
  // Tags such as Innate can describe a whole Skill without their own receipt.
  if(!matches.length && !inner.length && keys.some(k=>k.startsWith('x:')||k==='attack'))return event
  const outcomes={success:matches.filter(e=>!e.failed).map(e=>e.target),failure:matches.filter(e=>e.failed).map(e=>e.target)}
  return {...event,outcomes}
}

// Keep the prompt compact while making target restrictions explicit.
export function reactionHints(skill:Skill) {
  const tags=new Set(linked(skill).map(t=>t.id))
  return [
    tags.has('range.self-only') && 'Self Only',
    tags.has('restriction.source-only') && 'Initiator Only',
    tags.has('restriction.recipient-only') && 'Recipient Only',
    tags.has('unique.interpose') && 'Interpose',
  ].filter(Boolean).join(' · ')
}
export function triggerRole(trigger:Pick<Trigger,'source'|'recipients'>,id:string){
  return [trigger.source===id&&'Initiator',trigger.recipients.includes(id)&&'Recipient'].filter(Boolean).join(' · ')
}
