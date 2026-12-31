import { isUniversalId, universalStatus } from '@mutts/core/library/universal-improvement'
import {taskOutcome} from '@mutts/core/library/reactions'
import {selfRange} from './scene-recipients.js'
import {tagChips,tagLabels} from './skill-tags.js'
import { conditionProposal } from './effect-rules.js'
import { alternateTagTargets, effectTagTarget, referencedTags } from '@mutts/core/library/skill-totals'
import { el } from './controls.js'
import { tagDisplayName } from '@mutts/core/domain/bound-name'
import { conditionBinding } from './conditions.js'
import { findLinkedTag, hasTagBinding, tagVariableValue } from '@mutts/core/library/reference'
import { reference } from './exchange.ts'

import { isEnemy } from '@mutts/core/domain/sheet-type'

export function rollProfile(entry, state, sheetType) {
  const tags = entry.tags ?? []
  const defs = tags.map(tag => findLinkedTag(reference,tag))
  const effects = [], costs=[]
  tags.forEach((tag,i) => {
    const def = defs[i]
    if (!def) return
    const label = tagDisplayName(tag)
    const first=effects.length
    if (def.category === 'Damage') effects.push({label:label+' Damage',action:'damage'})
    if (def.category === 'Opposition' || def.id === 'effect.support' || def.id==='effect.move') effects.push({label,action:def.id==='effect.move'?'move':'degrees'})
    if (def.id === 'effect.recover') effects.push({label:'Recovery',action:'heal'})
    if(def.id==='effect.remove' || def.id.startsWith('effect.remove-'))
      effects.push({label,action:'remove',removeKind:({'effect.remove-bane':'Bane','effect.remove-boon':'Boon'})[def.id],
        ...(def.id==='effect.remove-specific' && {binding:conditionBinding(tag)})})
    for(const effect of effects.slice(first))effect.tagName=label
    const condition=conditionProposal(tag)
    if(condition){
      const modifiers=referencedTags([tag]).slice(0,-1).map(tagDisplayName)
      if(modifiers.length)condition.modifiers=modifiers
      effects.push(condition)
    }
    const amount=Number(tagVariableValue(tag,'N'))
    const kind=({'restriction.use-n-x':'boon','restriction.draining-n':'damage','restriction.exhausting-n':'ap',
      'restriction.charges':'counter','reward.uses':'counter'})[def.id]
    const bounds=def.parameters.find(parameter=>parameter.name==='N')
    const validAmount=Number.isSafeInteger(amount)&&amount>0&&(!bounds||hasTagBinding(tagVariableValue(tag,'N'),bounds))
    if(def.id==='unique.n-free' && validAmount)
      costs.push({kind:'counter',counter:'auto:'+entry.id+'/'+tag.id,amount:1,limit:amount,freeUse:true,label:'Spend 1 Free Use'})
    if(kind && entry.function!=='Independent'){
      const binding=conditionBinding(tag,'Boon')
      const counter='auto:'+entry.id+'/'+tag.id
      const valid=validAmount
      const text=kind==='counter'?'Spend 1 '+(def.id==='reward.uses'?'Use':'Charge'):kind==='boon'?'Spend '+amount+' '+binding.name:
        kind==='damage'?'Take '+amount+' Damage':'Spend '+amount+' AP'
      costs.push({kind,amount:kind==='counter'?1:amount,counter,binding,...(kind==='counter' && {counterLabel:def.id==='reward.uses'?'Uses':'Charges'}),label:valid?text:label,
        manual:!valid || (kind==='boon' && (!binding.name || binding.kind!=='Boon'))})
    }
  })
  const status = isUniversalId(entry.id) && !entry.function ? universalStatus(state.improvement) : state.improvement.find(m => m.skillId === entry.id)?.status
  // Keep the original binding names for Fortune/Misfortune and older roll snapshots.
  const bindings = referencedTags(tags)
  const bindingNames = bindings.map(tag => (tag.category === 'Range' ? 'Range ' : '') + tagDisplayName(tag))
  return {skillId:entry.id,skillName:entry.name,fn:entry.function ?? 'Universal',tags:bindingNames,
    flawTags:bindings.filter(t=>['Damage','Bane','Boon','Unique','Restriction'].includes(t.category))
      .map(t=>({kind:t.category,name:tagDisplayName(t)})),
    flawSkillTags:[...new Set([...bindings.filter(t=>['Damage','Bane','Boon','Unique','Restriction'].includes(t.category)).map(tagDisplayName),
      ...effects.filter(e=>e.action.startsWith('condition.')).flatMap(e=>[e.tagName,e.conditionName].filter(Boolean))])],
    selfTarget:selfRange(tags.filter(t=>t.category==='Range').map(t=>findLinkedTag(reference,t)?.label??tagDisplayName(t))),displayTags:tagLabels(entry),targetIds:['skill:'+entry.id,'function:'+(entry.function??'Universal'),...bindings.map(effectTagTarget)],alternateTargets:bindings.flatMap(alternateTagTargets),effects,costs,
    weak:defs.some(d=>d?.id==='restriction.weak'),minimal:defs.some(d=>d?.id==='restriction.minimal'),
    lucky:defs.some(d=>d?.id==='unique.lucky'),unlucky:defs.some(d=>d?.id==='restriction.unlucky'),
    resuscitate:defs.some(d=>d?.id==='unique.resuscitate'),innate:defs.some(d=>d?.id==='unique.innate'),deployment:defs.some(d=>d?.id==='unique.deployment'),
    unerring:defs.some(d=>d?.id==='unique.unerring'),unreducable:defs.some(d=>d?.id==='unique.unreducable'),automatic:defs.some(d=>d?.id==='restriction.automatic'),multiremoval:defs.some(d=>d?.id==='unique.multiremoval'),
    improvement:isEnemy(sheetType) ? null : entry.function==='Passive' || defs.some(d => d?.id.endsWith('.no-improvement')) ? 'Unavailable' :
      status === 'pending' ? 'Marked' : status === 'resolved' ? 'Resolved' : 'Unmarked'}
}

function block(tag, cls, value) {
  const node = el(tag,value)
  node.className = cls
  return node
}
function fold(label) {
  const node = el('details')
  node.append(el('summary',label))
  return node
}
function metric(label, value) {
  const node = block('div','mc-metric')
  node.append(el('small',label),el('strong',value))
  return node
}
function line(label,value,source) {
  const node = block('div','mc-line')
  node.append(el('span',label),el('b',value))
  if (source) node.append(el('small',source))
  return node
}
function frame(kind,title) {
  const card = block('article','mutts-chat')
  card.append(block('small','mc-kind',kind),block('h3','mc-title',title))
  return card
}
export function resourceView(label,name,delta) {
  const title = label === 'Damage' && delta < 0 ? 'Damage Recovery' : label
  const card = frame('Resource Adjustment',title)
  const change = block('div','mc-outcome mc-change')
  const caption = el('div')
  caption.append(el('strong',delta > 0 ? 'Increase' : 'Decrease'),el('small',label))
  change.append(caption,el('b',signed(delta)))
  card.append(change,line('Recipient',name))
  return card
}
function rollName(tag, cls, name) {
  const heading = block(tag, cls)
  heading.append(el('mutts-fit-name', name))
  return heading
}
// Only completed table tasks can use an unopposed result. In combat,
// wait for the authoritative Reaction and Critical choices.
export function completedTaskResult(r){
  if(r.fn!=='Expertise' || r.taskRoll || r.delay&&!r.delay.released ||
    r.criticalChoiceRequired&&!r.criticalChoice)return
  const result=taskOutcome({...r,choice:r.criticalChoice,
    degrees:r.degrees*(r.criticalChoice==='double'?2:1)},[],'all')
  return result.degrees===r.degrees?undefined:result
}

export function rollView(r,identity=r.identity) {
  const card=block('article','mutts-chat')
  const header=block('header','mc-roll-header')
  const names=el('div')
  if(identity?.name) names.append(rollName('h3','mc-roller',identity.name))
  names.append(rollName('div','mc-skill-name',r.name))
  header.append(names)
  if(identity?.portrait){
    const image=block('img','mc-portrait')
    image.alt=''
    image.addEventListener('error',()=>image.remove(),{once:true})
    image.src=identity.portrait
    header.append(image)
  }
  card.append(header)
  const labels=[...(r.displayTags??r.tags??[])]
  let stuntTags=r.stuntTags??[],damageIndex=r.damageIndex
  let stuntedDamage=r.stuntedDamage
  if(r.declaredDamageId && damageIndex==null){
    // Earlier snapshots stored the chosen type separately. Recover its normal
    // position from recognizable leading Trigger, Opposition and Effect Tags.
    const leading=reference.tags.filter(t=>['Trigger','Opposition','Effect'].includes(t.category))
    const leadingNames=new Set(leading.map(t=>t.label))
    const leadingIds=new Set(leading.map(t=>t.id))
    const targets=(r.targetIds??[]).filter(id=>id.startsWith('tag:') || id.startsWith('tag-instance:'))
    for(const [i,id] of targets.entries()){
      if(leadingIds.has(id.split('?')[0].split('/').at(-1)))leadingNames.add(r.tags?.[i])
    }
    damageIndex=0
    while(damageIndex<labels.length && leadingNames.has(labels[damageIndex]))damageIndex++
    labels.splice(damageIndex,0,r.declaredDamage)
    stuntedDamage=stuntTags.includes(r.declaredDamage)
  }
  const tags=tagChips(r.fn,labels)
  if(stuntedDamage && damageIndex>=0){
    const chip=tags.children[tags.childElementCount-labels.length+damageIndex]
    if(chip){
      chip.classList.add('mc-stunted')
      chip.title='Added by Skill Stunting'
      // Older snapshots omitted the selected Damage Tag from the stunt list.
      if(!stuntTags.includes(chip.textContent))stuntTags=[...stuntTags,chip.textContent]
    }
  }
  if(tags.childElementCount){tags.classList.add('mc-tags');card.append(tags)}
  if(stuntTags.length){
    const stunted=tagChips(null,stuntTags)
    stunted.classList.add('mc-stunt-tags')
    card.append(el('small','Stunted Tags'),stunted)
    if(r.declaredDamage && !r.declaredDamageId)card.append(line('Declared Damage',r.declaredDamage))
  }
  const final = r.taskResult ?? completedTaskResult(r)
  const success = final?.success ?? (r.degrees >= 0), result = success ? 'Success' : 'Failure'
  const panel = block('div','mc-outcome '+(success?'mc-positive':'mc-negative'))
  const status = el('div')
  status.append(el('strong',(r.critical?'Critical ':'')+result),el('small',r.initiative !== undefined ? 'Initiative' : (final?'Final':'Initial')+' Degrees of '+result))
  panel.append(status,el('b',r.initiative ?? Math.abs(final?.degrees??r.degrees)))
  card.append(panel)
  const metrics = block('div','mc-metrics')
  metrics.append(metric('Adjusted Skill Total',r.total),metric('D100 Result',r.used))
  card.append(metrics)
  if (r.initiative !== undefined) card.append(line('Degrees of '+result,r.degrees,r.critical ? 'Critical · doubled for Initiative' : undefined))
  if (r.mode !== 'ordinary') card.append(line(r.mode === 'advantage'?'Advantage':'Disadvantage',r.die+' ⇄ '+r.reverse,'Original and reversed D100'))
  const detail = fold('Modifier Breakdown')
  detail.append(line('Base Skill Total',r.base))
  for (const mod of r.modifiers) detail.append(line(mod.name,signed(mod.amount),mod.sources.join(', ')))
  if (r.floor) detail.append(line('Universal Minimum',signed(r.floor)))
  detail.append(line('Difficulty',signed(r.difficulty),r.context))
  if (r.stunt) detail.append(line('Skill Stunting',signed(r.stunt)))
  detail.append(line('Adjusted Skill Total',r.total))
  if(final){
    detail.append(line('Initial Degrees',r.degrees))
    if(final.opposing)detail.append(line('Opposition',-final.opposing))
    if(final.support)detail.append(line('Support',signed(final.support)))
    detail.append(line('Final Degrees',final.degrees))
  }
  card.append(detail)
  if(r.originZone)detail.append(line('Mover’s Zone at Use',r.originZone))
  if(r.declaredTargets){
    const targets=line('Targets at Roll',r.declaredTargets.length || 'Declared at Table',r.tableZone?'Destination Zone '+r.tableZone:undefined)
    targets.dataset.targetsAtRoll=''
    detail.append(targets)
  }
  if(r.omittedTags?.length)detail.append(line('Omitted Tags',r.omittedTags.join(', ')))
  if (r.improvement) card.append(block('small','mc-mark','Improvement at Roll · '+r.improvement))
  return card
}
function signed(n) { return n>0?'+'+n:String(n) }
