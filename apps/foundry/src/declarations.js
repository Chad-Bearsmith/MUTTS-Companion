import {findLinkedTag,tagVariableValue} from '@mutts/core/library/reference'
import {skillCost} from '@mutts/core/library/build-cost'
import {tagDisplayName} from '@mutts/core/domain/bound-name'
import {reference} from './exchange.ts'
import {button,choose,el,field} from './controls.js'
import {sceneRecipients,selfRange} from './scene-recipients.js'
import {casterCombats} from './turns.js'

export const tagId=tag=>findLinkedTag(reference,tag)?.id
export const hasRule=(entry,id)=>entry?.tags?.some(t=>tagId(t)===id)
export function activeEntry(entry,omitted){
  if(!omitted?.size)return entry
  const versatile=hasRule(entry,'unique.versatile'),ignore=hasRule(entry,'unique.ignore')
  return {...entry,tags:entry.tags.filter(t=>!omitted.has(t.id) || !(t.category==='Restriction'?ignore:versatile))}
}
export function ignorePenalty(entry,omitted){
  if(!omitted.size || !hasRule(entry,'unique.ignore'))return 0
  const costs=skillCost(reference,entry).lines
  return entry.tags.filter(t=>t.category==='Restriction' && omitted.has(t.id)).reduce((sum,t)=>{
    const line=costs.find(l=>l.id===t.id)
    if(line?.amount==null)throw new Error('Review the credited cost for '+tagDisplayName(t)+'.')
    return sum+Math.min(0,line.amount)
  },0)
}
export function tagChoices(parent,entry,omitted,onChange){
  const versatile=hasRule(entry,'unique.versatile'),ignore=hasRule(entry,'unique.ignore')
  if(!versatile&&!ignore)return
  const section=el('details');section.append(el('summary','Declare Tags for This Roll'))
  for(const tag of entry.tags){
    if(['unique.ignore','unique.versatile'].includes(tagId(tag)) || (tag.category==='Restriction'?!ignore:!versatile))continue
    const box=field(section,tagDisplayName(tag),true,'checkbox');box.checked=true
    box.onchange=()=>{if(box.checked)omitted.delete(tag.id);else omitted.add(tag.id);onChange()}
  }
  parent.append(section)
}

export function rollTiming(parent,entry,roller){
  const delayed=entry?.tags?.find(t=>tagId(t)==='restriction.delayed-n')
  const flexible=hasRule(entry,'unique.delay')
  const cooldown=hasRule(entry,'restriction.cooldown-2')?2:hasRule(entry,'restriction.cooldown-1')?1:0
  if(!delayed&&!flexible&&!cooldown)return ()=>({})
  const section=el('details');section.open=true;section.append(el('summary','Skill Timing'));parent.append(section)
  function encounter(){return casterCombats(roller.uuid).find(c=>c===globalThis.game.combat)??casterCombats(roller.uuid)[0]}
  if(cooldown){
    const c=encounter()
    const last=c && Array.from(globalThis.game.messages).map(m=>m.getFlag('mutts','rollCard')).filter(r=>r?.roller===roller.uuid && r.skillId===entry.id && r.cooldown?.combat===c.id).at(-1)
    section.append(el('p',last?'Last used in Round '+last.cooldown.round+' · Available in Round '+(last.cooldown.round+cooldown):'Cooldown '+cooldown+' · No recorded use in this encounter'))
  }
  const mode=flexible && !delayed && choose(section,'Resolve',[['now','Immediately'],['later','After a Declared Delay']])
  const timing=flexible && field(section,'When to Resolve','')
  const targets=(delayed||flexible) && choose(section,'Declare Targets',[['now','On Use'],['later','On Resolution']])
  const recipients=targets && choose(section,'Targets on Use',sceneRecipients().map(r=>[r.token,r.label]).filter(([id])=>id))
  if(recipients){recipients.multiple=true;recipients.selectedIndex=-1;targets.onchange=()=>{recipients.parentElement.hidden=targets.value!=='now'}}
  const n=delayed && Number(tagVariableValue(delayed,'N'))
  if(delayed)section.append(el('p','Resolve at the start of your turn after '+n+' turn(s).'))
  function timingData(effective,declared){
    const c=encounter(),data={}
    if(cooldown && c && effective?.tags.some(t=>tagId(t)?.startsWith('restriction.cooldown-')))data.cooldown={round:c.round,combat:c.id}
    const mandatory=delayed && hasRule(effective,'restriction.delayed-n')
    if(mandatory || (hasRule(effective,'unique.delay') && mode?.value==='later')){
      if(!mandatory && !timing.value.trim())throw new Error('Declare when the delayed Skill will resolve.')
      const caster=c?.combatants.find(member=>member.actor?.uuid===(roller.actor??roller).uuid && !member.token?.getFlag('mutts','independentItem'))
      const clock=caster && c.getFlag('mutts','effectClock')?.[caster.id]
      const self=selfRange(effective.tags.filter(t=>t.category==='Range').map(t=>findLinkedTag(reference,t)?.label??tagDisplayName(t)))
      const available=sceneRecipients()
      const tokens=declared?[]:self?available.filter(r=>r.doc.uuid===roller.uuid).map(r=>r.token).filter(Boolean):Array.from(recipients.selectedOptions,o=>o.value)
      if(targets.value==='now' && tokens.some(id=>!available.some(r=>r.token===id)))throw new Error('A declared target is no longer visible.')
      if(!declared && !self && targets.value==='now' && !tokens.length)throw new Error('Declare the target tokens or choose targets on resolution.')
      data.delay={tokens,when:mandatory?'Beginning of your turn after '+n+' turn(s)':timing.value.trim(),targets:declared?'now':targets.value,
        ...(mandatory && caster && {combat:c.id,caster:caster.id,due:(clock?.count??0)+n})}
    }
    return data
  }
  timingData.declaredDestinations=enabled=>{
    if(!targets)return
    targets.parentElement.hidden=enabled
    recipients.parentElement.hidden=enabled || targets.value!=='now'
  }
  return timingData
}

export function delayControl(message,roll){
  const section=el('section');section.className='mc-action-body'
  section.dataset.resolutionPending=''
  section.append(el('strong','Delayed Skill'),el('p',roll.delay.when+' · Targets declared '+(roll.delay.targets==='now'?'on use':'on resolution')))
  if(message.isAuthor || globalThis.game.user.isGM){
    section.append(button('Release Skill',async()=>{
      const delay=roll.delay,c=globalThis.game.combats.get(delay.combat)
      if(c?.started && (c.getFlag('mutts','effectClock')?.[delay.caster]?.count??0)<delay.due)
        throw new Error('The declared turn has not begun.')
      await message.setFlag('mutts','rollCard.delay.released',true)
    }))
  }
  return section
}
