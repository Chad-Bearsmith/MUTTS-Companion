import {dueOnTurn} from './combat-phases.js'
import {participate} from './group-roll.js'
import {combatFor,currentEncounter} from './encounter.js'
import {trackedSelections} from './combat-recipients.js'
import {declareCompulsion,needsCompulsion} from '@mutts/core/library/compulsion'
import {entryTags} from './skill-tags.js'
import {currentScope} from './play.js'
import {removalDeclaration} from './removal.js'
import {eventScope,reactionEvent,reactionTargets,thawTrigger} from './reaction-events.js'
import {tokenFor,tokenSide,zoneOf} from './zone-position.js'
import {reactionToken} from './scene-recipients.js'
import {interposePlan,rollTargets} from './roll-targets.js'
import {selectionId} from './card-history.js'
import {rollExpired} from './roll-status.js'
import {findLinkedTag,tagVariableValue} from '@mutts/core/library/reference'
import {skillCost} from '@mutts/core/library/build-cost'
import {tagDisplayName} from '@mutts/core/domain/bound-name'
import {reference} from './exchange.ts'
import {button,choose,el,field} from './controls.js'
import {casterCombats,casterEncounter} from './turns.js'

export const tagId=tag=>findLinkedTag(reference,tag)?.id
export const hasRule=(entry,id)=>entry?.tags?.some(t=>tagId(t)===id)
export function activeEntry(entry,omitted,extra=[]){
  if(!omitted?.size)return entry
  const rules={tags:[...entry.tags,...extra]}
  const versatile=hasRule(rules,'unique.versatile'),ignore=hasRule(rules,'unique.ignore')
  return {...entry,tags:entry.tags.filter(t=>!omitted.has(t.id) || !(t.category==='Restriction'?ignore:versatile))}
}
export function ignorePenalty(entry,omitted,extra=[]){
  if(!omitted.size || !hasRule({tags:[...entry.tags,...extra]},'unique.ignore'))return 0
  const costs=skillCost(reference,entry).lines
  return entry.tags.filter(t=>t.category==='Restriction' && omitted.has(t.id)).reduce((sum,t)=>{
    const line=costs.find(l=>l.id===t.id)
    if(line?.amount==null)throw new Error('Review the credited cost for '+tagDisplayName(t)+'.')
    return sum+Math.min(0,line.amount)
  },0)
}
export function tagChoices(parent,entry,omitted,onChange,extra=[]){
  const rules={tags:[...entry.tags,...extra]}
  const versatile=hasRule(rules,'unique.versatile'),ignore=hasRule(rules,'unique.ignore')
  if(!versatile&&!ignore)return
  const section=el('details')
  section.className='tag-declarations'
  section.append(el('summary','Declare Tags for This Roll'))
  for(const tag of entryTags(entry)){
    if(['unique.ignore','unique.versatile','reward.uses'].includes(tagId(tag)) || (tag.category==='Restriction'?!ignore:!versatile))continue
    const box=field(section,tagDisplayName(tag),true,'checkbox');box.checked=!omitted.has(tag.id)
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
  function encounter(){return casterEncounter(casterCombats(roller.uuid))}
  if(cooldown){
    const c=encounter()
    const last=c && Array.from(globalThis.game.messages).map(m=>m.getFlag('mutts','rollCard')).filter(r=>r?.roller===roller.uuid && r.skillId===entry.id && r.cooldown?.combat===c.id && !rollExpired(r)).at(-1)
    section.append(el('p',last?'Last used in Round '+last.cooldown.round+' · Available in Round '+(last.cooldown.round+cooldown):'Cooldown '+cooldown+' · No recorded use in this encounter'))
  }
  const mode=flexible && !delayed && choose(section,'Resolve',[['now','Immediately'],['later','Delay']])
  const targets=entry?.function!=='Expertise' && (delayed||flexible) && choose(section,'Targets & Selections',[['now','On Use'],['later','On Resolution']])
  const n=delayed && Number(tagVariableValue(delayed,'N'))
  if(delayed)section.append(el('p','Resolve at the start of your turn after '+n+' turn(s).'))
  function isDelayed(effective){return delayed && hasRule(effective,'restriction.delayed-n') || hasRule(effective,'unique.delay') && mode?.value==='later'}
  function timingData(effective){
    const c=encounter(),data={}
    if(cooldown && c && effective?.tags.some(t=>tagId(t)?.startsWith('restriction.cooldown-')))data.cooldown={round:c.round,combat:c.id}
    const mandatory=delayed && hasRule(effective,'restriction.delayed-n')
    if(isDelayed(effective)){
      const caster=c?.combatants.find(member=>member.actor?.uuid===(roller.actor??roller).uuid && !member.token?.getFlag('mutts','independentItem'))
      // New cards use the same private selection IDs as immediate rolls.
      // Retain range and side for GM release if an unlinked token is deleted.
      // Never copy the actor sheet or a hidden token's position onto a chat card.
      const token=targets?.value==='later' && tokenFor(roller)
      data.delay={...(token && !token.hidden && {origin:{zone:zoneOf(token),side:tokenSide(token)}}),
        when:mandatory?'Beginning of your turn after '+n+' turn(s)':'Indefinitely',targets:targets?.value??'now',
        ...(caster && {combat:c.id,round:c.round,caster:caster.id,...(mandatory && {trackSlot:true,due:dueOnTurn(c,caster,n)})})}
    }
    return data
  }
  timingData.isDelayed=isDelayed
  timingData.deferTargets=effective=>{
    const active=isDelayed(effective)
    if(targets)targets.parentElement.hidden=!active
    return active && targets?.value==='later'
  }
  return timingData
}

// Keep the gate during deletion too, before the GM saves the former slot.
// Older cards without a saved position retain their manual fallback.
export function waitingForTurn(combat,delay){
  if(!combat?.started || !Number.isSafeInteger(delay.due) || delay.dueNow)return false
  const clock=combat.getFlag('mutts','effectClock')?.[delay.caster]
  return Boolean((delay.trackSlot || clock?.removed || combat.combatants.has(delay.caster)) && (clock?.count??0)<delay.due)
}

export function delayLabel(delay){
  return Number.isSafeInteger(delay.due) || /^Beginning of your turn after \d+ turn/i.test(delay.when) ? delay.when : 'Delayed'
}

// Only a confirmed clock unlocks release. While the GM writes this turn,
// show the same effective count used when a new delay was declared.
function delayCountdown(combat,delay,suffix){
  const caster=combat.combatant
  const count=caster?.id===delay.caster && caster && caster.actor
    ? dueOnTurn(combat,caster,0)
    : combat.getFlag('mutts','effectClock')?.[delay.caster]?.count??0
  const remaining=delay.due-count
  return remaining<=0?'Starting Turn…':remaining+' Turn'+(remaining===1?'':'s')+' '+suffix
}

export function delayStatus(combat,delay){
  if(!Number.isSafeInteger(delay.due))return delayLabel(delay)==='Delayed'?'Ready':'Delayed'
  if(!waitingForTurn(combat,delay))return 'Ready'
  return delayCountdown(combat,delay,'Left')
}

// An undeclared encounter becomes known only on release. Never move
// a delay already tied to a different encounter into the current fight.
export function releaseCombat(roll,doc){
  if(roll.delay.combat)return globalThis.game.combats.get(roll.delay.combat)
  if(roll.fn==='Expertise' && doc)return combatFor(doc)
}

export function delayControl(message,roll){
  const section=el('section');section.className='mc-action-body'
  section.dataset.resolutionPending=''
  section.dataset.delayReview=''
  const waiting=()=>waitingForTurn(globalThis.game.combats.get(roll.delay.combat),roll.delay)
  const held=waiting()
  section.addEventListener('mutts-turn-refresh',()=>{
    if(held || waiting())section.replaceWith(delayControl(message,roll))
  })
  section.append(el('strong','Delayed Skill'),el('p',delayLabel(roll.delay)+(roll.fn==='Expertise'?'':' · Targets and selections declared '+(roll.delay.targets==='now'?'on use':'on resolution'))))
  const combat=globalThis.game.combats.get(roll.delay.combat)
  if(roll.delay.dueNow)section.append(el('small','Due Now · Former Initiative Position'))
  const former=combat?.started && roll.delay.caster && !combat.combatants.has(roll.delay.caster)
  if(former && !held && !roll.delay.dueNow && Number.isSafeInteger(roll.delay.due))
    section.append(el('small','Caster removed from combat. Confirm the declared timing at the table.'))
  if(held){
    section.append(el('small',(former?'Waiting for the caster’s former initiative position':'Waiting for the caster’s turn')+' · '+delayCountdown(combat,roll.delay,'Remaining')))
    return section
  }
  if(!combat && /^Beginning of your turn after/.test(roll.delay.when)){
    section.append(el('small','No turn clock outside combat.'))
    return section
  }
  const group=message.getFlag?.('mutts','groupRoll')
  const delegated=group?.rows.some(r=>r.actor===group.chosen && r.user===globalThis.game.user.id)
  if(message.isAuthor || globalThis.game.user.isGM || delegated || (roll.fn==='Expertise' && globalThis.fromUuidSync(roll.roller)?.isOwner)){
    const doc=globalThis.fromUuidSync(roll.roller)
    const deferred=roll.fn!=='Expertise'&&roll.deferredTags&&roll.delay.targets!=='now'
    if(deferred&&!doc?.isOwner&&!globalThis.game.user.isGM){
      section.append(el('small','Awaiting the caster or GM to choose targets.'))
      return section
    }
    // The synthetic Actor of a deleted unlinked token no longer exists.
    // Keep its identity distinct from the base Actor and all other copies.
    const caster=doc??{uuid:roll.roller,name:'Former caster'}
    const entry={function:roll.fn,tags:roll.deferredTags}
    const declaration={...roll}
    const parent=roll.triggerMessage&&globalThis.game.messages.get(roll.triggerMessage)
    const getTrigger=async()=>{
      if(!parent || !globalThis.game.messages.has(roll.triggerMessage))return
      if(!roll.deferredTrigger)return reactionEvent(parent)
      const event=await thawTrigger(message,roll.deferredTrigger)
      if(roll.eventTags?.includes('x:interpose')){
        const live=await reactionEvent(parent)
        event.pending=live?.pending??[]
        // A guard that already received an effect cannot receive it again.
        const guard=reactionToken(globalThis.fromUuidSync(roll.roller),event)?.uuid
        if(live?.recipients.includes(guard)&&!live.pending?.includes(guard))event.pending=[]
      }
      return event
    }
    let release,impossible=false
    const compulsion=deferred && roll.effects?.some(needsCompulsion) && field(section,'Compulsion','')
    if(compulsion)compulsion.oninput=review
    const targets=deferred&&rollTargets(caster,review,roll.deploymentCombat)
    const removals=targets&&roll.effects?.some(e=>e.action==='remove')&&removalDeclaration(caster,currentScope,review)
    function review(){
      if(roll.triggerMessage&&!declaration.trigger)return
      targets.render(declaration,false,true,entry)
      impossible=targets.noneEligible()
      release.textContent=impossible?'Record Failure':'Release Skill'
      if(compulsion)compulsion.parentElement.hidden=impossible
      if(removals)removals.area.hidden=impossible
      if(impossible){release.disabled=false;return}
      if(removals)removals.render(declaration,targets.targets(),false)
      release.disabled=compulsion&&!compulsion.value.trim()||targets.missing()||!!removals.unavailable
    }
    release=button('Release Skill',async()=>{
      if(rollExpired(roll)||message.flags?.mutts?.rollCard?.delay?.released)throw new Error('This delay has ended.')
      if(group){
        const gm=globalThis.game.users.activeGM
        if(!gm)throw new Error('A GM must be online to release this roll.')
        if(globalThis.game.user.isActiveGM)return participate({job:'release',id:message.id})
        return gm.query('mutts.participate',{job:'release',id:message.id})
      }
      const delay=roll.delay,c=releaseCombat(roll,doc)
      if(waitingForTurn(c,delay))throw new Error('The declared turn has not begun.')
      if(c?.started && currentEncounter()!==c)throw new Error('Open the original encounter to release this Skill.')
      const changes={'flags.mutts.rollCard.delay.released':true,'flags.mutts.rollCard.eventScope':c?.started?eventScope():'table'}
      if(roll.fn==='Expertise'){
        // Legacy paid delays can still carry old token selections.
        if(roll.declaredTargets?.length){
          changes['flags.mutts.rollCard.declaredTargets']=[]
          changes['flags.mutts.selectedRecipients']=Object.fromEntries(roll.declaredTargets.map(id=>[id,false]))
        }
        changes['flags.mutts.rollCard.taskRoll']=!!c?.started
        if(c?.started&&!roll.eventTags)changes['flags.mutts.rollCard.eventTags']=['other']
      }
      if(targets){
        if(!globalThis.game.user.isGM && !globalThis.fromUuidSync(roll.roller)?.isOwner)
          throw new Error('Awaiting the GM to choose targets.')
        if(roll.triggerMessage&&(!parent||!declaration.trigger))throw new Error('Review the original trigger.')
        if(impossible!==targets.noneEligible()){
          review()
          throw new Error('Eligible targets changed. Review the delay.')
        }
        if(impossible)return message.update({...changes,'flags.mutts.rollCard.delay.noEligibleTargets':true})
        if(compulsion)changes['flags.mutts.rollCard.effects']=declareCompulsion(roll.effects,compulsion.value)
        const {targets:chosen,interpose,role,roleOptions}=targets.read(declaration,false,true,entry)
        const ids=await Promise.all(chosen.map(row=>selectionId(message,row.target)))
        if(role)changes['flags.mutts.rollCard.reactionRole']=role
        if(roleOptions)changes['flags.mutts.rollCard.roleOptions']=roleOptions
        if(parent)changes['flags.mutts.rollCard.linkTargets']=await reactionTargets(parent,declaration.trigger,caster,chosen,ids,role)
        if(removals){
          const seen=removals.signature()
          review()
          if(seen!==removals.signature()||removals.unavailable)throw new Error('Review the selected conditions.')
          changes['flags.mutts.rollCard.removals']=await removals.snapshot(message.id,chosen,ids)
        }
        if(interpose){
          const fresh=await getTrigger()
          const guard=reactionToken(globalThis.fromUuidSync(roll.roller),fresh)?.uuid
          const plan=interposePlan(fresh,guard,chosen,roll.eventTags,role,roll.roller)
          if(!plan || JSON.stringify(fresh.pending)!==JSON.stringify(declaration.trigger.pending)){
            if(fresh){declaration.trigger=fresh;review()}
            throw new Error('Review Interpose. The opposed targets changed.')
          }
          changes['flags.mutts.rollCard.interpose']=await selectionId(parent,guard)
          changes['flags.mutts.rollCard.interposeToken']=guard
        }
        const zones=ids.filter((_,i)=>chosen[i].environment)
        if(zones.length)changes['flags.mutts.rollCard.environmentTargets']=zones
        changes['flags.mutts.rollCard.combatMembers']=trackedSelections(chosen,ids)
        changes['flags.mutts.rollCard.declaredTargets']=ids
        changes['flags.mutts.selectedRecipients']=Object.fromEntries(ids.map(id=>[id,true]))
      }
      if(rollExpired(roll))throw new Error('This delay has ended.')
      await message.update(changes)
    })
    if(targets){
      section.append(targets.area)
      targets.area.dataset.sceneRecipients=''
      if(removals)section.append(removals.area)
      const label=el('small','Checking trigger…')
      let version=0
      const refresh=async()=>{
        if(!roll.triggerMessage)return review()
        const request=++version
        release.disabled=true
        try{
          const event=await getTrigger()
          if(request!==version)return
          if(!event)throw new Error('Original trigger unavailable.')
          declaration.trigger=event
          label.textContent=event.label?'Trigger · '+event.label:'Responding to '+(parent.flags.mutts.rollCard?.name??'the original event')
          review()
        }catch(error){
          if(request!==version)return
          delete declaration.trigger
          label.textContent=error.message
          release.disabled=targets.area.hidden=true
        }
      }
      if(roll.triggerMessage){
        section.dataset.delayParent=roll.triggerMessage
        section.append(label)
        targets.area.hidden=true
      }
      targets.area.addEventListener('mutts-recipients-changed',refresh)
      section.addEventListener('mutts-turn-refresh',refresh)
      void refresh()
    }
    section.append(release)
  }
  return section
}
