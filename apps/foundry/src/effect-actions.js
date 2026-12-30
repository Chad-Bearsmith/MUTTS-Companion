import {combatFor} from './encounter.js'
import { disablePools } from '@mutts/core/library/skill-payment'
import { fulfillment, reductions } from './compel.js'
import {effectReview,recurringFlaws,applyFlawEntries} from './flaw-events.js'
import {postPrompt} from './prompt-message.js'
import {inEncounter} from './combat-recipients.js'
import {reactionTotals} from '@mutts/core/library/reactions'
import {offerOccurrence,requireResponses,reactionControls} from './responses.js'
import {linkedRolls,eventScope} from './reaction-events.js'
import {isSummonSkill} from '@mutts/core/library/summon-flaws'
import {tokenFor,removed,placement,tokenMoves} from './zone-position.js'
import {stableId} from './card-history.js'
import {recipientStepper} from './recipient-values.js'
import { isEffectActive } from '@mutts/core/library/skill-totals'
import { permanentSources } from '@mutts/core/library/automatic-play'
import { assignee } from './turns.js'
import { autonomousGrant } from './autonomous.js'
import { recoveryChanges, currentScope, storedState, enforceThreshold, withDamage, applyCondition } from './play.js'
import { effectOperations, documentUpdate } from './cleanup.js'
import { groupsOf } from './effect-panel.js'
import { matchesBinding, portableSources } from './conditions.js'
import { effectIdentity, ruleOf, numberTag, frozen } from './effect-rules.js'
import { recipientAdjustments } from './incoming-degrees.js'
import { readItem, reference } from './exchange.ts'
import { commitReceipt } from './card-receipt.js'
import {cardRow,receiptInfo,receiptLine} from './card-row.js'
import {finalDegrees} from './final-degrees.ts'
import { button, choose, el, field, normalizeNumbers } from './controls.js'

export function entities(actor){
  return [actor,...actor.items.filter(i=>i.type==='skill' && i.system.portable && JSON.parse(i.system.portable).entry?.function==='Independent')]
}
export function locked(doc,scope=currentScope(doc)){
  const revision=(doc.actor??doc).getFlag('mutts','cleanupRevision')??'initial'
  const lock=doc.getFlag('mutts','recoveryLock')
  if(lock?.revision===revision && (lock.combats??[lock.combat]).some(id=>globalThis.game.combats.get(id)?.started))return true
  return doc.type==='enemy' && (scope.record.play.enemyDamageLocked ||
    (!lock && scope.state.defeated && Boolean(enemyCombat(doc))))
}
function enemyCombat(doc){
  return globalThis.game.combats.find(c=>c.started && c.combatants.some(member=>member.actor?.uuid===doc.uuid))
}
export function enemyLock(doc,previous,next){
  if(doc.type!=='enemy'||previous.defeated||!next.defeated)return {}
  const combat=enemyCombat(doc)
  return combat?{'flags.mutts.recoveryLock':{revision:doc.getFlag('mutts','cleanupRevision')??'initial',combat:combat.id}}:{}
}
// Compel X and Controlled by X → the affected player breaks highest ties.
export function priorityGroups(effects,kind){
  const groups=groupsOf(effects).filter(g=>g.value && ruleOf(g.first)===kind)
  const highest=Math.max(...groups.map(g=>g.value))
  return groups.filter(g=>g.value===highest)
}

export function turnTasks(doc,type){
  if(removed(doc))return []
  const {state}=currentScope(doc)
  const groups=groupsOf(state.effects).filter(g=>g.value)
  const tasks=[]
  for(const g of groups){
    const kind=ruleOf(g.first)
    const due=type==='end'?kind==='disable-x':['recurring-x','regenerate'].includes(kind)
    if(due)tasks.push({kind,group:effectIdentity(g.first),sources:g.sources.filter(isEffectActive).map(e=>e.id),label:g.name})
  }
  if(type==='start'){
    if(groups.some(g=>ruleOf(g.first)==='compel-x'))
      tasks.unshift({kind:'compel-x',priority:true,label:'Compel · Before Other Actions'})
    if(state.defeated && doc.type!=='enemy' && !locked(doc))tasks.push({kind:'health',label:'Defeated Health Roll'})
    if(doc.documentName==='Item' && numberTag(readItem(doc).entry.tags,'independent.autonomous-n') && state.ap!==null)
      tasks.push({kind:'autonomous',label:'Refresh Autonomous AP'})
    for(const t of state.trackers.filter(t=>t.automatic&&t.scope==='Turn'))tasks.push({kind:'free',counter:t.id,label:t.skillName+' · Refresh Free Uses'})
  }
  return tasks.map(t=>({...t,doc:doc.uuid}))
}

function availablePools(doc,{record}){
  const owner=doc.documentName==='Item'?readItem(doc).entry:undefined
  return disablePools(record.play,owner).filter(p=>(p.id==='parent' && owner?doc.actor:doc)?.isOwner)
}

export function disableReductions(doc){
  const {record,state}=currentScope(doc)
  const protectedIds=permanentSources(record.sheet,reference,doc.documentName==='Item'?readItem(doc).entry:undefined)
  const eligible=e=>!e.environment&&ruleOf(e)==='disable-x'&&isEffectActive(e)&&!protectedIds.has(e.id)
  const after=groupsOf(state.effects.map(e=>eligible(e)?{...e,current:Math.max(0,e.current-1)}:e))
  return groupsOf(state.effects).flatMap(g=>{
    if(!g.value||ruleOf(g.first)!=='disable-x')return []
    const next=after.find(a=>effectIdentity(a.first)===effectIdentity(g.first))?.value??0
    const reduced=g.sources.filter(eligible).map(({id,source,current})=>({id,source,current}))
    return reduced.length?[{name:g.name,value:g.value,next,reduced}]:[]
  })
}
export function prepareEffectTask(doc,task,opposing=0,adjustment=0){
  if(removed(doc))return null
  const data=currentScope(doc),{state,record}=data,groups=groupsOf(state.effects)
  const group=groups.find(g=>effectIdentity(g.first)===task.group && g.value && (!task.sources||g.sources.some(e=>task.sources.includes(e.id)&&isEffectActive(e))))
  const stored=JSON.parse(doc.system.portable), target=storedState(doc,stored),operations=[]
  const protectedIds=permanentSources(record.sheet,reference,doc.documentName==='Item'?readItem(doc).entry:undefined)
  const changes={}
  let details,breakdown,receiptReview,changedEffects=false
  function reduce(predicate,n){
    for(const e of state.effects.filter(e=>!e.environment && predicate(e)&&isEffectActive(e)&&!frozen(e,state.effects))){
      if(protectedIds.has(e.id) && !(['fortune','fortune-cancel'].includes(task.kind) && e.kind==='Boon'))continue
      e.current=Math.max(0,e.current-(typeof n==='function'?n(e):n))
      changedEffects=true
    }
    state.effects=state.effects.filter(e=>e.static||e.current>0||!predicate(e))
  }
  function inGroup(e){return effectIdentity(e)===task.group}
  if(task.group && !group && task.incoming==null)return null
  switch(task.kind){
    case 'turn-end': {
      const amounts=task.counts?reductions(doc,state.effects,task.counts):null
      reduce(e=>ruleOf(e)==='disable-x',1)
      if(amounts)reduce(e=>ruleOf(e)==='compel-x'&&amounts.has(e.id),e=>amounts.get(e.id))
      else if(task.fulfilled)reduce(e=>ruleOf(e)==='compel-x',1)
      if(task.cap!==undefined)target.ap=task.cap
      if(!changedEffects&&task.cap===undefined)return null
      details='End of Turn'
      break
    }
    case 'regenerate':
    case 'recurring-x': {
      const heal=task.kind==='regenerate'
      if(heal && locked(doc,data))return null
      const base=task.incoming??group.value
      const incoming={action:heal?'heal':'damage',tagName:task.variable??group?.first.variable,label:task.label}
      const lines=recipientAdjustments(groups,incoming,{own:true})
      const result=finalDegrees(base,opposing,adjustment+lines.reduce((total,line)=>total+line.amount,0),null,false)
      if(!result||opposing<0)return null
      const review=!heal && result.degrees>=0 ? ()=>effectReview(doc,incoming,undefined,'Final DoS '+result.degrees) : undefined
      if(result.degrees<=0)return {changes:{},review,details:(result.degrees<0?'Failed':'Success · 0')+' · Final DoS '+result.degrees,breakdown:{base,lines,degrees:result.degrees,before:state.damage,after:state.damage}}
      const amount=result.amount
      const next=withDamage(doc,Math.max(0,state.damage+(heal?-amount:amount)))
      if(!Number.isSafeInteger(amount)||!Number.isSafeInteger(next.damage))throw new Error('Damage out of range.')
      Object.assign(changes,enemyLock(doc,state,next))
      Object.assign(target,{damage:next.damage,ap:next.ap,defeated:next.defeated})
      breakdown={base,lines,degrees:result.degrees,before:state.damage,after:next.damage}
      receiptReview=review
      details=[base+' DoS','Opposing '+opposing,'Adjustment '+adjustment,...lines.map(l=>l.name+' '+l.amount),'Final DoS '+result.degrees,'Damage Value '+state.damage+' → '+next.damage].join(' · ')
      break
    }
    case 'fortune-cancel': {
      const changes=[]
      for(const match of task.groups){
        const sourceGroup=groups.find(g=>effectIdentity(g.first)===match.group)
        if(!sourceGroup)continue
        const before=sourceGroup.value
        reduce(e=>match.sources.includes(e.id) && effectIdentity(e)===match.group,1)
        const after=groupsOf(state.effects).find(g=>effectIdentity(g.first)===match.group)?.value??0
        changes.push(sourceGroup.name+' '+before+' → '+after)
      }
      details=changes.join(' · ')||'Recorded sources have expired'
      break
    }
    case 'erase-x': {
      if(!group)return null
      reduce(e=>matchesBinding(e,{kind:'Boon',name:group.first.variable??''}),group.value)
      reduce(inGroup,Number.MAX_SAFE_INTEGER)
      details='Reduce '+(group.first.variable??'Boon')+' by '+group.value+' and clear '+group.name
      break
    }
    case 'release': case 'compel-x': case 'controlled-act': case 'disable-x': case 'spend-disable': case 'fortune': case 'move': {
      const compel=task.kind==='compel-x',forced=task.kind==='controlled-act'
      if(compel||forced){
        const relevant=groups.filter(g=>ruleOf(g.first)===(compel?'compel-x':'controlled-by-x')&&g.value)
        const highest=Math.max(...relevant.map(g=>g.value))
        details=(group.value===highest?'Highest priority · ':'Voluntary · ')+group.name+' '+group.value+
          (compel?' · Confirm at least 1 AP already spent fulfilling this compulsion.':' · Confirm an action ordered by this controller.')
        if(compel)Object.assign(changes,fulfillment(doc,state.effects,group))
        reduce(e=>ruleOf(e)===(compel?'compel-x':'controlled-by-x'),1)
      }else{
        const n=task.kind==='release'?Number.MAX_SAFE_INTEGER:task.amount??1
        details=group.name+' '+group.value+(task.kind==='release'?' · Clear':' · Reduce by '+n)
        reduce(e=>inGroup(e)&&(!['release','fortune'].includes(task.kind)||task.sources.includes(e.id)),n)
      }
      // A qualifying action fulfills Environmental or Permanent Compel
      // even when the Magnitude itself cannot be reduced.
      if(!changedEffects&&!compel)return null
      if(task.kind==='spend-disable'){
        if(ruleOf(group.first)!=='disable-x')return null
        const pools=availablePools(doc,data)
        const balance=task.pool?pools.find(p=>p.id===task.pool):pools.length===1?pools[0]:undefined
        if(!balance)return null
        const payer=balance.id==='parent' && doc.documentName==='Item'?doc.actor:doc
        if(payer===doc)target.ap=balance.ap-1
        else{
          const parent=JSON.parse(payer.system.portable)
          storedState(payer,parent).ap=balance.ap-1
          operations.push(documentUpdate(payer,{'system.portable':JSON.stringify(parent)}))
        }
        details+=' · Spend 1 AP'+(doc.documentName==='Item'?' · '+balance.label:'')
      }
      break
    }
    case 'autonomous': {
      const n=numberTag(readItem(doc).entry.tags,'independent.autonomous-n')
      if(!n||state.ap===null||state.defeated)return null
      if(combatFor(doc)){
        const grant=autonomousGrant(doc,target)
        if(!grant)return null
        Object.assign(changes,grant)
      }
      details='Action Points '+state.ap+' → '+n
      target.ap=n
      break
    }
    case 'free': {
      const tracker=state.trackers.find(t=>t.id===task.counter)
      if(!tracker)return null
      details='Free Uses '+tracker.count+' → '+tracker.resetTo
      tracker.count=tracker.resetTo
      target.trackers=state.trackers
      break
    }
    case 'recovery': {
      if(!Number.isSafeInteger(task.degrees) || task.degrees<0)return null
      if(!state.defeated || locked(doc,data))return null
      if(task.critical && task.success){
        const amount=Math.max(0,task.degrees+recipientAdjustments(groups,{action:'heal',label:'Recovery'},{own:true}).reduce((n,l)=>n+l.amount,0))
        const next=withDamage(doc,Math.max(0,state.damage-amount))
        target.damage=next.damage
        target.defeated=next.damage>=(currentScope(doc,{damage:next.damage}).limits.defeat??Infinity)
        details='Damage '+state.damage+' → '+target.damage+' · '+(target.defeated?'Remains Defeated':'Recover from Defeated')
      }else if(task.critical){
        changes['flags.mutts.recoveryLock']={revision:(doc.actor??doc).getFlag('mutts','cleanupRevision')??'initial',combat:task.combat}
        // Withdraw the Summon in the same receipt as the failed recovery. The
        // owner's temporary Flaw Magnitude follows placement, not token visibility.
        const combat=globalThis.game.combats.get(task.combat)
        if(doc.actor && combat && placement(doc,combat) && isSummonSkill(readItem(doc).entry)){
          const key='flags.mutts.placements.'+combat.id+'.children.'+readItem(doc).entry.id
          operations.push(documentUpdate(doc.actor,{[key]:null}))
          const token=tokenFor(doc,combat.scene)
          if(token)operations.push(tokenMoves(token,null))
        }
        details='Remains Defeated · Recovery locked until combat ends. Remove from combat.'
      }else details='Remains Defeated'
      break
    }
    default:return null
  }
  if(changedEffects){
    target.effects=[]
    operations.push(...effectOperations(doc,portableSources(state.effects)))
  }
  Object.assign(changes,recoveryChanges(doc,state,stored))
  return {changes,operations,details,breakdown,review:receiptReview}
}

export async function settleCancelledFortune(message){
  if(!message.isAuthor)return
  const tasks=message.getFlag('mutts','rollCard')?.fortune??[]
  for(const [index,task] of tasks.entries()){
    if(task.kind!=='fortune-cancel')continue
    const doc=globalThis.fromUuidSync(task.doc),key=message.id+'_fortune_'+index
    if(!doc?.isOwner || doc.getFlag('mutts','appliedCards')?.[key])continue
    try{
      await commitReceipt(doc,key,task.label,()=>{
        const result=prepareEffectTask(doc,task)
        if(!result)throw new Error(task.label+' needs review.')
        return result
      })
    }catch(error){globalThis.ui.notifications.warn(error.message)}
  }
}

const drafts=new Map()
export function taskControl(task,key,validate=()=>{},after=()=>{},expired=false){
  const doc=globalThis.fromUuidSync(task.doc)
  const identity=task.doc+'/'+key
  const initial=doc?.getFlag('mutts','appliedCards')?.[key]
  const {node,body,update}=cardRow(identity,task.label,initial||expired)
  const adjustable=['recurring-x','regenerate'].includes(task.kind)
  let proposal
  const values=drafts.get(identity)??{opposing:'0',adjustment:'0'}
  const host=el('div'),followups=el('div'),base=el('div'),review=el('div'),fields=el('div')
  host.append(node,followups)
  base.className='mc-base';review.className=adjustable?'mc-preview':''
  fields.className='mc-pair'
  const opposing=adjustable && field(fields,'Opposing Final DoS',values.opposing,'number')
  if(opposing){
    recipientStepper(opposing,'Opposing Final DoS',task.label)
    opposing.closest('.step-field').hidden=!!combatFor(doc)&&globalThis.game.settings.get('mutts','reactionMode')!=='Manual'
  }
  const adjustment=adjustable && field(fields,'Effect DoS Adjustment',values.adjustment,'number')
  if(adjustment)adjustment.removeAttribute('min')
  const degrees=task.kind==='recovery' && task.critical && task.success && field(fields,'Final Degrees of Success',values.degrees??task.degrees,'number')
  const recovery=task.kind==='recovery'&&Array.from(globalThis.game.messages??[]).find(m=>m.flags?.mutts?.rollCard?.healthTurn?.key===key)
  let occurrence=recovery||undefined
  const eventKey=adjustable?stableId('turn-effect/'+identity):null
  const oldKey=adjustable?stableId(identity):null
  const findEvent=id=>Array.from(globalThis.game.messages).find(m=>{
    const event=m.flags?.mutts?.movement
    return event?.eventKey===id && event.pending && event.eventScope===eventScope()
  })
  async function pendingOccurrence(){
    return findEvent(await eventKey) ?? findEvent(await oldKey)
  }
  function attach(message){
    occurrence=message
    host.append(reactionControls(message))
    preview()
  }
  let priority,disablePool
  let finalSuccess=task.success
  function calculate(){
    if(task.kind==='spend-disable')return prepareEffectTask(doc,{...task,pool:disablePool})
    if(task.priority){
      const choices=priorityGroups(currentScope(doc).state.effects,'compel-x')
      const group=choices.find(g=>effectIdentity(g.first)===priority?.value)
      if(!group)return
      return prepareEffectTask(doc,{...task,group:priority.value})
    }
    const totals=occurrence?reactionTotals(linkedRolls(occurrence),'all'):{opposing:0,support:0}
    const adjusted=recovery?healthOutcome(task,Number(degrees?.value??task.degrees),totals):
      occurrence?.flags?.mutts?.movement?.incoming!=null ? {...task,incoming:occurrence.flags.mutts.movement.incoming}:task
    finalSuccess=adjusted.success
    return prepareEffectTask(doc,adjusted,adjustable?Number(opposing.value)+totals.opposing:0,adjustable?Number(adjustment.value):0)
  }
  function preview(){
    proposal=calculate()
    node.toggleAttribute('data-turn-pending',Boolean(proposal || adjustable && prepareEffectTask(doc,task)))
    base.replaceChildren();review.replaceChildren()
    if(!proposal){review.append(el('small','No applicable change'));confirm.disabled=true;return}
    if(proposal.breakdown){
      const b=proposal.breakdown
      confirm.textContent=b.degrees<0?'Confirm Failure':'Apply'
      const delta=b.after-b.before
      update(false,b.degrees<0?'Failed':Math.abs(delta)+(task.kind==='regenerate'?' Recovery':' Damage'))
      base.append(el('span','Total Magnitude '+b.base),...b.lines.map(l=>el('span',l.name+' '+l.amount)))
      for(const [name,value] of [['Final DoS',b.degrees],['Damage Value',b.before+' → '+b.after]]){
        const line=el('div');line.append(el('small',name),el('strong',value));review.append(line)
      }
    }else review.textContent=proposal.details
    confirm.disabled=adjustable && (!opposing.validity.valid||!adjustment.validity.valid)
  }
  const confirm=button(adjustable?'Apply':'Confirm '+task.label,async()=>{
    if(removed(doc))throw new Error('Effects are suspended while unsummoned.')
    if(adjustable&&!occurrence){
      validate()
      const id=await eventKey
      const existing=await pendingOccurrence()
      if(existing){attach(existing);return}
      const group=groupsOf(currentScope(doc).state.effects).find(g=>effectIdentity(g.first)===task.group)
      const keys=task.kind==='regenerate'?['other','recover']:['other','attack','damage','x:'+(task.variable??group?.first.variable??'').toLowerCase()]
      const turn=key.match(/^(turn_.+)_(start|end)_\d+$/)
      const sourceCard=turn ? await stableId(turn[1]+'/'+turn[2]) :
        task.turn ? await stableId(task.turn+'/start') : key.split('_')[0]
      const message=await offerOccurrence(tokenFor(doc),{
        effect:task.label,keys,eventKey:id,sourceCard,incoming:proposal.breakdown.base
      },task.label)
      if(message){attach(message);return}
    }
    if(occurrence)await requireResponses(occurrence)
    if(adjustable && occurrence && !occurrence.flags.mutts.movement.pending){
      render()
      return
    }
    const expected=proposal?.details
    await commitReceipt(doc,key,task.label,()=>{
      validate()
      const now=calculate()
      if(!now || expected!==now.details){preview();throw new Error('Values changed. Review the updated effect.')}
      if(occurrence){
        if(!occurrence.isAuthor&&!globalThis.game.user.isGM)throw new Error('The author or GM must resolve this event.')
        const update=recovery?{'flags.mutts.rollCard.outcome':finalSuccess}:
          {'flags.mutts.movement.pending':false,'flags.mutts.movement.success':now.breakdown.degrees>=0}
        ;(now.operations??=[]).push(documentUpdate(occurrence,update))
      }
      return now
    },doc.uuid,true)
    if(task.kind==='recurring-x'){
      const receipt=receiptInfo(doc,key)
      const entries=await applyFlawEntries(doc,await recurringFlaws(doc,key,receipt),
        ()=>receiptInfo(doc,key)?.transaction===receipt.transaction)
      if(entries.length){
        const id=await stableId(doc.uuid+'/recurring-flaws/'+key)
        await postPrompt(doc,id,'flawEvents',{recurring:key,transaction:receipt.transaction,entries},assignee(doc.actor??doc)?.id??globalThis.game.user.id)
      }
    }
    await enforceThreshold(doc)
    drafts.delete(identity)
    render();after()
  })
  fields.oninput=()=>{
    if(degrees)values.degrees=degrees.value
    if(adjustable)Object.assign(values,{opposing:opposing.value,adjustment:adjustment.value})
    drafts.set(identity,values);preview()
  }
  function render(){
    body.replaceChildren();followups.replaceChildren()
    delete node.dataset.turnPending
    if(!doc?.isOwner)return
    const saved=doc.getFlag('mutts','appliedCards')?.[key]
    if(saved){
      update(true,saved==='Prevented'?'Prevented':'');body.append(receiptLine(doc,key))
      const follow=receiptInfo(doc,key)?.task
      if(follow)followups.append(taskControl(follow,key+'_event',validate,after,expired))
      if(!expired && task.kind==='recovery' && task.critical && !task.success && globalThis.game.user.isGM && locked(doc)){
        const combat=globalThis.game.combats.get(task.combat)
        const c=combat?.combatants.find(c=>doc.documentName==='Item'?c.token?.getFlag('mutts','independentItem')===doc.uuid:c.actor?.uuid===doc.uuid)
        if(c){
          const removal=cardRow(identity+'/remove','Remove from Combat Tracker',false,'GM')
          removal.node.dataset.turnPending=''
          followups.append(removal.node)
          removal.body.append(button('Remove Combatant',async()=>{
            if(!locked(doc)||!combat.started)throw new Error('The recovery lock has expired.')
            await c.delete();render()
          }))
        }
      }
      return
    }
    if(removed(doc) && task.kind!=='delayed'){
      delete node.dataset.turnPending
      update(true,'Suspended')
      body.append(el('small','Effects are suspended while unsummoned.'))
      return
    }
    if(expired){update(true,'Expired');body.append(el('small','Turn Expired'));return}
    if(task.kind==='delayed'){
      const schedule=doc.getFlag('mutts','delayedEffects')?.[task.schedule]
      if(!schedule){update(true,'Schedule Closed');return}
      const present=()=> {
        const combat=globalThis.game.combats.get(schedule.combat)
        return combat?.started && inEncounter(combat,doc)
      }
      if(!present()){
        update(true,'Target Left Combat')
        if(globalThis.game.user.isActiveGM)void doc.unsetFlag('mutts','delayedEffects.'+task.schedule)
        return
      }
      node.dataset.turnPending=''
      body.append(el('small',task.application.source+' · Magnitude '+task.application.magnitude),button('Apply Delayed Condition',async()=>{
        await applyCondition(doc,{...task.application,schedule:task.schedule},key,()=>{
          validate()
          if(!present()||!doc.getFlag('mutts','delayedEffects')?.[task.schedule])throw new Error('Schedule closed.')
        })
        render();after()
      }))
      return
    }
    if(task.kind==='spend-disable'){
      const pools=availablePools(doc,currentScope(doc))
      disablePool=pools[0]?.id
      if(pools.length>1){
        const payer=choose(body,'Pay With',pools.map(p=>[p.id,p.label]))
        payer.onchange=()=>{disablePool=payer.value;preview()}
      }
    }
    if(task.priority){
      const options=priorityGroups(currentScope(doc).state.effects,'compel-x')
      if(!options.length){update(true,'No Active Compulsion');return}
      priority=choose(body,options.length>1?'Choose Priority':'Priority',options.map(g=>[effectIdentity(g.first),g.name+' · '+g.value]))
      priority.onchange=preview
    }
    if(adjustable){
      const details=el('details')
      details.className='mutts-adjustments'
      details.append(el('summary','Adjustments'),base,fields)
      body.append(details)
    }else if(degrees)body.append(fields)
    body.append(review,confirm);preview()
  }
  node.dataset.effectReview=''
  normalizeNumbers(node)
  node.addEventListener('mutts-turn-refresh',()=>{
    if(!node.isConnected||node.closest('[data-turn-review]'))return
    if(confirm.isConnected && !removed(doc) && !doc.getFlag('mutts','appliedCards')?.[key])preview()
    else render()
  })
  render()
  // Restore the same committed event when a turn prompt reopens.
  if(adjustable && !initial && !expired)void pendingOccurrence().then(message=>{
    if(message&&!occurrence)attach(message)
  })
  return host
}

// Universal Skills · recovery is clamped only after all linked adjustments.
export function healthOutcome(task,signed,{support,opposing}){
  const final=signed+support-opposing
  return {...task,success:task.critical?task.success:final>=0,degrees:Math.max(0,final)}
}
