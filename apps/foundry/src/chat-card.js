import { finalDegrees } from './final-degrees.ts'
import { el, field, button } from './controls.js'
import { tagDisplayName } from '@mutts/core/domain/bound-name'
import { conditionBinding } from './conditions.js'
import { findLinkedTag, tagVariableValue } from '@mutts/core/library/reference'
import { catalog, reference } from './exchange.ts'

export function rollProfile(entry, state) {
  const tags = entry.tags ?? []
  const defs = tags.map(tag => findLinkedTag(reference,tag))
  const effects = [], costs=[]
  tags.forEach((tag,i) => {
    const def = defs[i]
    if (!def) return
    const label = tagDisplayName(tag)
    if (def.category === 'Damage') effects.push({label:label+' Damage',action:'damage'})
    if (def.category === 'Opposition' || def.id === 'effect.support') effects.push({label,action:'degrees'})
    if (def.id === 'effect.recover') effects.push({label:'Recovery',action:'heal'})
    const z=def.id==='bane.z-bane' || def.id==='boon.z-boon'
    const variable=z?tagVariableValue(tag,'Z').trim():undefined
    const condition=catalog.conditions.find(c=>c.id===(z?'condition.'+def.category.toLowerCase()+'.z':'condition.'+def.id))
    if (condition) effects.push({label:condition.kind+' · '+(variable||label),action:condition.id,...(variable && {variable})})
    const amount=Number(tagVariableValue(tag,'N'))
    const kind=({'restriction.use-n-x':'boon','restriction.draining-n':'damage','restriction.exhausting-n':'ap',
      'restriction.charges':'counter','reward.uses':'counter'})[def.id]
    if(kind && entry.function!=='Independent'){
      const binding=conditionBinding(tag,'Boon')
      const counter='auto:'+entry.id+'/'+tag.id
      const valid=Number.isSafeInteger(amount)&&amount>0
      const text=kind==='counter'?'Spend 1 '+(def.id==='reward.uses'?'Use':'Charge'):kind==='boon'?'Spend '+amount+' '+binding.name:
        kind==='damage'?'Take '+amount+' Damage':'Spend '+amount+' AP'
      costs.push({kind,amount:kind==='counter'?1:amount,counter,binding,label:valid?text:label,
        manual:!valid || (kind==='boon' && (!binding.name || binding.kind!=='Boon'))})
    }
  })
  const status = state.improvement.find(m => m.skillId === entry.id)?.status
  return {skillId:entry.id,skillName:entry.name,fn:entry.function ?? 'Universal',tags:tags.map(tag => tagDisplayName(tag)),effects,costs,
    improvement:defs.some(d => d?.id.endsWith('.no-improvement')) ? 'Unavailable' :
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
export function rollView(r) {
  const card = frame(r.fn+' Roll',r.name)
  if (r.tags.length) {
    const tags = block('div','mc-tags')
    for (const tag of r.tags) tags.append(el('span',tag))
    card.append(tags)
  }
  const success = r.degrees >= 0, result = success ? 'Success' : 'Failure'
  const panel = block('div','mc-outcome '+(success?'mc-positive':'mc-negative'))
  const status = el('div')
  status.append(el('strong',(r.critical?'Critical ':'')+result),el('small',r.initiative !== undefined ? 'Initiative' : 'Initial Degrees of '+result))
  panel.append(status,el('b',r.initiative ?? Math.abs(r.degrees)))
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
  card.append(detail)
  if (r.improvement) card.append(block('small','mc-mark','Improvement at Roll · '+r.improvement))
  return card
}
function signed(n) { return n>0?'+'+n:String(n) }

export function resolutionView(r,open) {
  const pane = fold('Resolve Effects')
  if (!r.effects.length) {
    pane.append(button('Choose an Effect…',()=>open()))
    return pane
  }
  const opposing = field(pane,'Opposing Final DoS',0,'number')
  const initial = r.critical ? field(pane,'Degrees After Critical Choice',r.degrees,'number') : null
  initial?.removeAttribute('min')
  for (const [i,effect] of r.effects.entries()) {
    const row = fold(effect.label)
    row.className = 'mc-effect'
    const estimate = el('b')
    row.firstChild.append(estimate)
    const adjustment = field(row,'Effect DoS Adjustment',0,'number')
    adjustment.removeAttribute('min')
    const final = line('Final DoS','')
    const condition = effect.action.startsWith('condition.')
    const value = line(condition?'Magnitude':effect.action==='heal'?'Damage Recovered':'Damage','')
    let amount
    const apply = button('Apply '+effect.label+'…',()=>open(effect,amount,i,row))
    function refresh() {
      const base = initial ? initial.valueAsNumber : r.degrees
      const critical = r.critical ? (r.degrees < 0 ? 'failure' : 'success') : null
      const result = finalDegrees(base,opposing.valueAsNumber,adjustment.valueAsNumber,critical,condition)
      amount = result?.amount
      estimate.textContent = (effect.action === 'degrees' ? result?.degrees : amount) ?? '—'
      final.lastChild.textContent = result?.degrees ?? '—'
      value.lastChild.textContent = amount ?? '—'
      apply.disabled = !result
    }
    pane.addEventListener('input',refresh)
    refresh()
    row.append(final)
    if (effect.action !== 'degrees') row.append(value,apply)
    pane.append(row)
  }
  pane.append(button('Resolve Another Effect…',()=>open()))
  return pane
}
