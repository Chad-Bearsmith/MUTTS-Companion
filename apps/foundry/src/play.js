import {visibleIdentity} from './roll-identity.js'
import {paymentView} from './payment.js'
import { taskControl, locked, enemyLock } from './effect-actions.js'
import { cumulativeSource, effectIdentity, frozen, ruleOf } from './effect-rules.js'
import { awardKey, requireTurn, scheduleDelayed, casterCombats, recoveryFlag } from './turns.js'
import { finalDegrees } from './final-degrees.ts'
import { recipientAdjustments } from './incoming-degrees.js'
import { commitReceipt, stableId } from './card-receipt.js'
import { livePlay, matchesBinding, portableSources } from './conditions.js'
import { staminaActionPoints } from './dice.ts'
import { effectsPage, groupsOf } from './effect-panel.js'
import { effectOperations, documentUpdate } from './cleanup.js'
import { sceneRecipients, watchSceneRecipients } from './scene-recipients.js'
import { resolutionView } from './resolution.js'
import { resourceView, rollView } from './chat-card.js'
import { applyDefeatThreshold, emptyEntityPlay } from '@mutts/core/domain/play'
import { packLockKey } from '@mutts/core/domain/sheet'
import { effectDisplayName } from '@mutts/core/domain/bound-name'
import { effectiveThresholds, groupMagnitude, isEffectActive, modifiedTotal, sheetUniversalTotal, skillBase } from '@mutts/core/library/skill-totals'
import { skillCost } from '@mutts/core/library/build-cost'
import { findLinkedTag } from '@mutts/core/library/reference'
import { permanentSources, skillTargets } from '@mutts/core/library/automatic-play'
import { sameCondition, receipt } from './magnitude.ts'
import { catalog, exportActor, readItem, reference } from './exchange.ts'
import { button, choose, el, field, sheetDialog, showDialog, normalizeNumbers } from './controls.js'

const { Hooks } = globalThis
const pin = { packId: catalog.id, contentVersion: catalog.contentVersion, rulesRevision: catalog.rulesRevision }
const catalogKey = packLockKey(pin)
export function adjusted(base, skill, effects, context = 'ordinary') {
  const unerring=skill.tags?.some(tag=>findLinkedTag(reference,tag)?.id==='unique.unerring')
  return modifiedTotal(base,skill,unerring?effects.filter(e=>e.kind!=='Bane'):effects,catalogKey,context)
}

export function actorBackup(actor) {
  return exportActor({ name: actor.name, type: actor.type, system: actor.system, items: [...actor.items], effects: actor.effects })
}

export function gameplayBackup(actor, amend) {
  const backup=actorBackup(actor)
  const record=backup.characters[0]
  amend?.(record)
  record.play=livePlay(record,(state,item)=>thresholds(actor,record,state,item),
    (source,item)=>adjusted(100,{id:'health',universal:true,tags:item?.tags},[{...source,eligibility:undefined}]).modifiers.length>0)
  return backup
}

function requireOwner(doc) {
  if (!doc?.isOwner) throw new Error('An owner of the recipient or a GM must apply this change.')
}

function scope(record, independent) {
  if (!independent) return record.play.root
  return record.play.independent.find(s => s.id === independent.id)?.state ?? emptyEntityPlay(null)
}

export function thresholds(doc, record, state, independent) {
  const { sheet } = record
  const base = independent ? skillBase(independent, skillCost(reference, independent), sheet).total
    : sheetUniversalTotal(sheet, 'health')
  return effectiveThresholds(state, adjusted(base, { id: 'health', universal: true, tags: independent?.tags }, state.effects),
    independent ? undefined : adjusted(sheetUniversalTotal(sheet, 'stamina'), { id: 'stamina', universal: true }, state.effects),
    independent ? undefined : sheet)
}

export function currentScope(doc, change) {
  const item = doc.documentName === 'Item'
  const independent = item ? readItem(doc).entry : undefined
  const record = gameplayBackup(item ? doc.actor : doc,change && (raw=>{
    if(independent && !raw.play.independent.some(s=>s.id===independent.id))
      raw.play.independent.push({id:independent.id,state:emptyEntityPlay(null)})
    Object.assign(scope(raw,independent),change)
  })).characters[0]
  const state = scope(record, independent)
  return { record, state, limits: thresholds(doc, record, state, independent) }
}

export function withDamage(doc,damage){
  const {state,limits}=currentScope(doc,{damage})
  return applyDefeatThreshold(state,limits.defeat)
}

export function storedState(doc, stored) {
  if (doc.documentName === 'Actor') return stored.play.root
  if (!stored.session) {
    const orders = [...doc.actor.items].map(i => JSON.parse(i.system.portable).session?.order ?? -1)
    stored.session = { order: Math.max(-1, ...orders) + 1, state: emptyEntityPlay(null) }
  }
  return stored.session.state
}

const resourceNames = { damage: 'Damage', ap: 'Action Points' }

export async function applyResource(doc, resource, delta, cardId, receiptValue=true, validate) {
  requireOwner(doc)
  if (!Object.hasOwn(resourceNames, resource) || !Number.isSafeInteger(delta) || !delta) throw new Error('Choose a non-zero whole number.')
  if (cardId && doc.getFlag('mutts', 'appliedCards')?.[cardId]) throw new Error('This card was already applied.')
  function prepare() {
    validate?.()
    const { state, limits } = currentScope(doc)
    if (state[resource] === null || (resource === 'ap' && state.defeated && delta > 0)) throw new Error('AP is unavailable for this recipient.')
    if (resource === 'damage' && delta < 0 && locked(doc)) throw new Error('Damage Recovery is locked.')
    const next = Math.max(0, state[resource] + delta)
    if (!Number.isSafeInteger(next)) throw new Error('Amount out of range.')
    const result = resource==='damage' ? withDamage(doc,next) : applyDefeatThreshold({ ...state, ap:next }, limits.defeat)
    const stored = JSON.parse(doc.system.portable)
    const target = storedState(doc, stored)
    if(resource==='damage' && delta<0 && next===0 && state.damage>0)result.defeated=false
    Object.assign(target, { ap: result.ap, damage: result.damage, defeated: result.defeated })
    const update = { 'system.portable': JSON.stringify(stored),...enemyLock(doc,state,result),...recoveryFlag(doc,state,result) }
    return {changes:update,value:receiptValue}
  }
  if(cardId)await commitReceipt(doc,cardId,resourceNames[resource]+' '+(delta>0?'+':'')+delta,prepare)
  else await doc.update(prepare().changes)
}

export function conditionGroups(effects) {
  const groups = []
  for (const effect of effects.filter(isEffectActive)) {
    let group = groups.find(g => sameCondition(g[0],effect))
    if (!group) { group = []; groups.push(group) }
    group.push(effect)
  }
  return groups.map(group => ({
    kind:group[0].kind,tone:group[0].kind.toLowerCase(),sourceCount:group.length+' source'+(group.length === 1 ? '' : 's'),name:effectDisplayName(group[0]),source:group.map(e => e.source).join(' · '),
    current:group[0].automation?.stacking === 'sum' ? group.reduce((n,e) => n+e.current,0) : groupMagnitude(group)
  }))
}

export async function adjustTracker(doc,id,delta) {
  requireOwner(doc)
  const stored = JSON.parse(doc.system.portable)
  const state = storedState(doc,stored)
  state.trackers=currentScope(doc).state.trackers
  const tracker = state.trackers.find(t => t.id === id)
  if (!tracker) throw new Error('This counter is no longer available.')
  tracker.count = Math.min(tracker.automatic ? tracker.resetTo ?? Infinity : Infinity,Math.max(0,tracker.count + delta))
  if (!Number.isSafeInteger(tracker.count)) throw new Error('Counter out of range.')
  await doc.update({'system.portable':JSON.stringify(stored)})
}

export async function setImprovement(doc,skill,status) {
  requireOwner(doc)
  const stored = JSON.parse(doc.system.portable)
  const state = storedState(doc,stored)
  if(status==='pending' && state.improvement.some(m=>m.skillId===skill.id))return
  state.improvement = state.improvement.filter(m => m.skillId !== skill.id)
  if (status) state.improvement.push({skillId:skill.id,name:skill.name,status})
  await doc.update({'system.portable':JSON.stringify(stored)})
}

function resolveFromRoll(name, proposal, estimate, cardKey, row, review) {
  const dialog = sheetDialog('Resolve '+name)
  const choices=sceneRecipients().map(r=>[r.doc.uuid,r.label])
  const target = choose(dialog,'Recipient',[['','Choose a Scene Token'],...choices])
  if(review?.uuid)target.value=review.uuid
  if(proposal)target.disabled=true
  const recipient=()=>sceneRecipients().find(r=>r.doc.uuid===target.value)?.doc
  const action = choose(dialog,'Apply',[
    ['damage','Damage'],['heal','Reduce Damage'],['ap','Action Points'],['recover','Record Recovery'],
    ...(proposal?.action==='remove'?[['remove','Reduce '+review.removed.name]]:[]),
    ...catalog.conditions.map(c => [c.id,c.kind+' · '+c.label])
  ])
  if (proposal) { action.value = proposal.action; action.disabled = true }
  const combats=proposal?.delay?casterCombats(review.roller):[]
  const encounter=proposal?.delay && choose(dialog,'Caster’s Combat',[
    ...(combats.length===1?[]:[['','Choose an Encounter']]),
    ...combats.map(c=>[c.id,(c.scene?.name??'Global Combat')+' · Round '+c.round+' · '+c.id.slice(-4)])])
  const amount = field(dialog,proposal ? 'Amount to Apply (editable)' : 'Amount',estimate ?? 1,'number')
  amount.removeAttribute('min')
  const source = field(dialog,'Effect Source',name)
  const duration = choose(dialog,'Duration',[['temporary','Temporary'],['static','Static']])
  const binding = choose(dialog,'Condition Binding',[])
  const variable = field(dialog,'Condition Name or Variable',proposal?.variable??'')
  if(proposal?.variable)variable.readOnly=true
  if(proposal?.controller){variable.value=globalThis.fromUuidSync(review.roller)?.name??'';variable.readOnly=Boolean(variable.value)}
  const manual=review?.roll && !proposal
  const damageTag=manual && field(dialog,'Damage Tag','')
  const modifier=manual && field(dialog,'Effect DoS Adjustment',0,'number')
  const breakdown=el('small')
  if(manual){modifier.removeAttribute('min');dialog.insertBefore(breakdown,amount.parentElement)}
  let lastPreview
  function manualPreview(){
    const doc=recipient(), roll=review.roll, kind=action.value
    if(!doc?.testUserPermission(globalThis.game.user,'OBSERVER') || ['ap','recover'].includes(kind))return null
    const tagName=kind==='damage'?damageTag.value:catalog.conditions.find(c=>c.id===kind)?.label
    const effect={action:kind,tagName,label:tagName??kind,variable:variable.value}
    const roller=roll.roller??roll.costRecipient
    const lines=recipientAdjustments(groupsOf(currentScope(doc).state.effects),effect,{own:roller?roller===doc.uuid:null,unreducable:roll.unreducable})
    const delta=lines.reduce((n,l)=>n+l.amount,modifier.valueAsNumber)
    const result=finalDegrees(review.base,review.opposing,delta,roll.critical?(roll.degrees<0?'failure':'success'):null,kind.startsWith('condition.'))
    return {lines,result}
  }
  function refreshManual(){
    if(!manual)return
    const preview=manualPreview()
    lastPreview=JSON.stringify(preview)
    damageTag.parentElement.hidden=action.value!=='damage'
    modifier.parentElement.hidden=!preview
    breakdown.textContent=preview?[...preview.lines.map(l=>l.name+' '+(l.ignored?'(Ignored)':l.amount)), 'Final DoS '+(preview.result?.degrees??'—')].join(' · '):''
    amount.value=preview?preview.result?.amount??'':1
  }
  if(manual)for(const input of [modifier,damageTag,variable])input.addEventListener('input',refreshManual)
  function receiptKey() {
    if (!cardKey) return undefined
    return proposal ? cardKey : cardKey+'_'+action.value.replaceAll('.','_')
  }
  function update() {
    refreshManual()
    const receiptId = receiptKey()
    const type = catalog.conditions.find(c => c.id === action.value)
    const control=type?.id==='condition.bane.controlled-by-x' && !proposal?.controller
    const targeted = control || type && /(?:boost|hinder)-x$/.test(type.id)
    duration.parentElement.hidden = source.parentElement.hidden = !type
    binding.parentElement.hidden = !targeted
    variable.parentElement.hidden = !type || targeted
    amount.parentElement.hidden = action.value === 'recover'
    {
      const doc=recipient()
      const applied = receiptId && doc?.getFlag('mutts','appliedCards')?.[receiptId]
      submit.disabled = !doc?.isOwner || Boolean(applied)
      const scheduled=doc?.getFlag('mutts','delayedEffects')?.[receiptId]
      submit.textContent=scheduled?'Already Scheduled':applied?'Already applied to '+doc.name:proposal?.delay?'Schedule Condition':'Apply to Recipient'
    }
    if (!targeted) return
    const doc = recipient()
    binding.replaceChildren(new Option('Choose a Binding',''))
    if (!doc?.testUserPermission(globalThis.game.user,'OBSERVER')) return
    if(control){for(const r of sceneRecipients())binding.add(new Option(r.label,r.doc.uuid));return}
    const entry = doc.documentName === 'Item' ? readItem(doc).entry : undefined
    const skills = entry ? entry.entity?.skills ?? [] : actorBackup(doc).characters[0].sheet.skills
    for (const t of skillTargets(skills,entry)) binding.add(new Option(t.label,t.id))
  }
  action.onchange = target.onchange = update
  const submit = button('Apply to Recipient',async () => {
    const receiptId = receiptKey()
    const doc = recipient()
    function validate(){
      if(!doc || recipient()?.uuid!==doc.uuid)throw new Error('Choose a visible token in the current scene.')
      try {review?.validate?.()}catch(error){dialog.close();throw error}
      if(manual && JSON.stringify(manualPreview())!==lastPreview){
        refreshManual()
        throw new Error('Recipient conditions changed. Review the current amount.')
      }
    }
    validate()
    requireOwner(doc)
    if (receiptId && doc.getFlag('mutts','appliedCards')?.[receiptId]) throw new Error('Already applied to this recipient.')
    const n = amount.valueAsNumber
    if(action.value==='remove')await reduceCondition(doc,review.removed,n,receiptId,validate)
    else if (action.value === 'recover') await recover(doc,receiptId)
    else if (['damage','heal','ap'].includes(action.value)) {
      if (action.value !== 'ap' && n < 1) throw new Error('Enter a positive whole Damage amount.')
      await applyResource(doc,action.value === 'ap' ? 'ap' : 'damage',action.value === 'heal' ? -n : n,receiptId,true,validate)
    } else {
      if (!binding.parentElement.hidden && !binding.value) throw new Error('Choose a Binding.')
      const owner=proposal?.controller && globalThis.fromUuidSync(review.roller)
      const application={definitionId:action.value,source:source.value.trim(),magnitude:n,fixed:duration.value==='static',cumulative:proposal?.cumulative,
        target:owner?.uuid??(binding.parentElement.hidden?'':binding.value),variable:owner?.name??(binding.parentElement.hidden?variable.value.trim():binding.selectedOptions[0].text)}
      if(application.definitionId==='condition.bane.controlled-by-x' && !owner && !sceneRecipients().some(r=>r.doc.uuid===application.target))
        throw new Error('Choose a visible controller.')
      if(proposal?.delay)await scheduleDelayed(doc,review.roller,proposal.delay,application,receiptId,validate,encounter.value)
      else await applyCondition(doc,application,receiptId,validate)
      await enforceThreshold(doc)
    }
    if (row && !cardKey)row.append(el('small','Applied to '+doc.name))
    row?.closest('[data-scene-recipients]')?.dispatchEvent(new globalThis.Event('mutts-recipients-changed'))
    globalThis.ui.notifications.info('Applied to '+doc.name+'.')
    dialog.close()
  })
  dialog.dataset.sceneRecipients=''
  dialog.addEventListener('mutts-recipients-changed',()=>{
    const selected=target.value
    const visible=sceneRecipients()
    target.replaceChildren(new Option('Choose a Scene Token',''),...visible.map(r=>new Option(r.label,r.doc.uuid)))
    target.value=visible.some(r=>r.doc.uuid===selected)?selected:''
    if(!target.value || !recipient()?.isOwner){
      submit.disabled=true
      if(!proposal)update()
    }
  })
  update()
  dialog.append(submit,button('Cancel',() => dialog.close()))
  document.body.append(dialog)
  dialog.onclose = () => dialog.remove()
  dialog.showModal()
}

function costSection(message,r) {
  const pane=el('details')
  pane.append(el('summary','Resolve Skill Costs'),el('small','Apply each cost once to the Skill user. Spend a Boon after the Skill resolves.'))
  const user=globalThis.fromUuidSync(r.costRecipient)
  for(const [index,cost] of r.costs.entries()){
    const doc=user?.documentName==='Item' && cost.kind==='ap' && currentScope(user).state.ap===null ? user.actor : user
    const key=message.id+'_cost_'+index
    const row=el('div');row.className='mc-effect'
    row.append(el('small',doc?.visible?doc.name:'Skill user'))
    const applied=[user,user?.actor].some(owner=>owner?.getFlag('mutts','appliedCards')?.[key])
    if(applied || !doc?.isOwner || cost.manual)row.append(el('strong',cost.label+(applied?' · Applied':cost.manual?' · Review Binding':'')))
    else {
      const use=button(cost.label,async()=>{
        await commitReceipt(doc,key,cost.label,()=>{
          if(cost.kind==='ap' && user.documentName==='Item' && (currentScope(user).state.ap===null)!==(doc===user.actor))
            throw new Error('The AP pool changed. Reopen this card to review the recipient.')
          const {state}=currentScope(doc)
          const stored=JSON.parse(doc.system.portable), target=storedState(doc,stored)
          let operations=[]
          if(cost.kind==='boon'){
            const sources=state.effects.filter(e=>matchesBinding(e,cost.binding)&&isEffectActive(e))
            const [group,...others]=conditionGroups(sources)
            if(!group || others.length || group.current<cost.amount)throw new Error('Insufficient active '+cost.binding.name+' Magnitude.')
            for(const source of sources)source.current=Math.max(0,source.current-cost.amount)
            operations=effectOperations(doc,portableSources(state.effects.filter(e=>!sources.includes(e)||e.static||e.current)))
            target.effects=[]
          }else if(cost.kind==='damage'){
            const damage=state.damage+cost.amount
            if(!Number.isSafeInteger(damage))throw new Error('Damage out of range.')
            const next=withDamage(doc,damage)
            Object.assign(target,{damage:next.damage,ap:next.ap,defeated:next.defeated})
          }else if(cost.kind==='ap'){
            if(state.ap===null || state.ap<cost.amount)throw new Error('Insufficient Action Points.')
            target.ap=state.ap-cost.amount
          }else if(cost.kind==='counter'){
            const tracker=state.trackers.find(t=>t.id===cost.counter)
            if(!tracker?.count)throw new Error('No uses remaining.')
            tracker.count--
            target.trackers=state.trackers
          }else throw new Error('Unknown cost.')
          return {changes:{'system.portable':JSON.stringify(stored)},operations}
        },user.uuid)
        use.replaceWith(el('strong',cost.label+' · Applied'))
      })
      row.append(use)
    }
    pane.append(row)
  }
  return pane
}

export function registerCards() {
  watchSceneRecipients(Hooks)
  Hooks.on('renderChatMessageHTML', (message, element) => {
    const content = element.querySelector('.message-content')
    if (!content || message.isContentVisible === false) return
    const task=message.getFlag('mutts','effectTask')
    if(task)content.append(taskControl(task,message.id+'_event'))
    const rolled = message.getFlag('mutts','rolledSkill')
    const r = message.getFlag('mutts','rollCard')
    if (r && typeof rolled === 'string') {
      const identity=visibleIdentity(r,message)
      const card = rollView(r,identity)
      if(identity.name)element.classList.add('mutts-identified-roll')
      if(r.payment)card.append(paymentView(message,r))
      for(const [i,task] of (r.fortune??[]).entries()){
        if(globalThis.fromUuidSync(task.doc)?.isOwner)card.append(taskControl(task,message.id+'_fortune_'+i))
      }
      if(r.healthTurn){
        const t=r.healthTurn
        const degrees=field(card,'Final Degrees of Success',Math.max(0,r.degrees),'number')
        degrees.parentElement.hidden=!r.critical||r.degrees<0
        const host=el('div');card.append(host)
        const refresh=()=>host.replaceChildren(taskControl({kind:'recovery',combat:t.combat,doc:t.doc,label:'Recovery Result',success:r.degrees>=0,critical:r.critical,degrees:degrees.valueAsNumber},t.key,()=>{
          requireTurn(t,true)
          if(!Number.isSafeInteger(degrees.valueAsNumber)||degrees.valueAsNumber<0)throw new Error('Enter non-negative whole Degrees.')
        }))
        refresh();degrees.oninput=refresh
      }else if(r.apRecipient && r.initiative===undefined){
        const actor=globalThis.fromUuidSync(r.apRecipient)
        const effect=el('section');effect.className='ap-effect'
        const heading=el('div');heading.className='source-title'
        const amount=el('strong');heading.append(el('b','Action Points'),amount);effect.append(heading)
        if(actor?.visible)effect.append(el('small',actor.name))
        const success=r.degrees>=0, degrees=success?field(effect,'Final Degrees of Success',r.degrees,'number'):null
        const key=r.apTurn?awardKey(r.apTurn):message.id+'_stamina',saved=actor?.getFlag('mutts','appliedCards')?.[key]
        if(degrees && saved?.degrees!=null)degrees.value=saved.degrees
        const gain=()=>staminaActionPoints(success,r.critical,Number(degrees?.value??0))
        const update=()=>{amount.textContent='+'+gain()+' AP'}
        update();effect.oninput=update
        if(!success&&r.critical)effect.append(el('p','Disadvantage on your next Skill Roll.'))
        if(actor?.isOwner && !saved){
          const apply=button('Apply Action Points',async()=>{
            if(degrees&&!degrees.reportValidity())return
            await applyResource(actor,'ap',gain(),key,{degrees:degrees?Number(degrees.value):null,gain:gain()},()=>{if(r.apTurn)requireTurn(r.apTurn)})
            if(degrees)degrees.disabled=true
            apply.replaceWith(el('small','Applied to '+actor.name))
          })
          apply.className='primary';effect.append(apply)
        }else{
          if(degrees)degrees.disabled=true
          if(saved)effect.append(el('small','Applied to '+actor.name))
        }
        card.append(effect)
      }else if (r.initiative === undefined && ((r.fn !== 'Expertise' && !r.skipAP) || r.effects.length)) {
        const pane = resolutionView(r,currentScope,async(effect,amount,index,row,review)=>{
          let key=effect ? message.id+'_'+index : message.id+'_manual'
          if(effect?.action==='remove' && r.multiremoval)key+='_'+await stableId(review.selection)
          if(effect?.action==='move'){
            const doc=globalThis.fromUuidSync(review.uuid)
            if(review.move.prevented){
              const group=groupsOf(currentScope(doc).state.effects).find(g=>effectIdentity(g.first)===review.immobile)
              await reduceCondition(doc,group,review.move.prevented,key,review.validate,'Move '+review.move.moved+' Combat Zones · '+review.move.prevented+' Prevented')
            }else await commitReceipt(doc,key,'Move '+review.move.moved+' Combat Zones',()=>{review.validate();return {changes:{}}})
            return
          }
          resolveFromRoll(rolled,effect,amount,key,row,review)
        })
        function refreshReceipts(){
          if(!pane.open)return
          for(const item of pane.querySelectorAll('[data-receipt]'))item.remove()
          const rows=pane.querySelectorAll('.mc-effect')
          for(const {doc,label} of sceneRecipients()){
            if(!doc.testUserPermission(globalThis.game.user,'OBSERVER'))continue
            const receipts=doc.getFlag('mutts','appliedCards')??{}
            for(const key of Object.keys(receipts)){
              if(!key.startsWith(message.id+'_'))continue
              const suffix=key.slice(message.id.length+1)
              const index=/^(\d+)(?:_|$)/.exec(suffix)?.[1]
              if(!index && !suffix.startsWith('manual_'))continue
              const status=el('small',(doc.getFlag('mutts','delayedEffects')?.[key]?'Scheduled for ':'Applied to ')+label)
              status.dataset.receipt=''
              const container=rows[index]??pane
              container.append(status)
            }
          }
        }
        pane.addEventListener('toggle',refreshReceipts)
        pane.addEventListener('mutts-recipients-changed',refreshReceipts)
        card.append(pane)
      }
      if(r.costRecipient && r.costs?.length)card.append(costSection(message,r))
      normalizeNumbers(card)
      content.replaceChildren(card)
    } else if (typeof rolled === 'string') content.append(button('Resolve an Effect',() => resolveFromRoll(rolled)))
    const data = message.getFlag('mutts','resourceCard')
    if (!data || !Object.hasOwn(resourceNames,data.resource) || !Number.isSafeInteger(data.delta)) return
    const actor = globalThis.game.actors.get(data.actorId)
    if (!actor?.visible) return
    const card = resourceView(resourceNames[data.resource],actor.name,data.delta)
    content.replaceChildren(card)
    const applied = actor.getFlag('mutts','appliedCards')?.[message.id]
    if (applied) card.append(el('small','Applied to '+actor.name))
    else if (actor.isOwner) {
      const control = button('Apply '+resourceNames[data.resource],async () => {
        await applyResource(actor,data.resource,data.delta,message.id)
        control.replaceWith(el('small','Applied to '+actor.name))
      })
      card.append(control)
    }
  })
}

export async function enforceThreshold(doc) {
  const { state, limits } = currentScope(doc)
  const result = applyDefeatThreshold(state, limits.defeat)
  if (result.damage === state.damage && result.defeated === state.defeated && result.ap === state.ap) return
  const stored = JSON.parse(doc.system.portable)
  Object.assign(storedState(doc, stored), { damage: result.damage, ap: result.ap, defeated: result.defeated })
  await doc.update({ 'system.portable': JSON.stringify(stored) })
}

export function conditionControls(parent, doc, independent) {
  const {record,state}=currentScope(doc)
  const original=JSON.stringify(state.effects)
  const initial=JSON.parse(doc.system.portable)
  const legacy=storedState(doc,initial).effects
  async function save(effects){
    requireOwner(doc)
    if(original!==JSON.stringify(currentScope(doc).state.effects))throw new Error('Effect sources changed. Reopen the adjustment.')
    const operations=effectOperations(doc,portableSources(effects))
    if(legacy.length){
      const stored=JSON.parse(doc.system.portable)
      storedState(doc,stored).effects=[]
      operations.push(documentUpdate(doc,{'system.portable':JSON.stringify(stored)}))
    }
    if(operations.length)await globalThis.foundry.documents.modifyBatch(operations)
    await enforceThreshold(doc)
  }
  let dialog
  effectsPage(parent,{sheet:record.sheet,state,owner:independent,opened:new Set([state.effects[0]?.id]),
    modal:(label,html)=>{dialog=sheetDialog(label);dialog.insertAdjacentHTML('beforeend',html);showDialog(dialog)},
    getDialog:()=>dialog,onError:error=>globalThis.ui.notifications.error(error.message),refresh:()=>doc.sheet.render(),
    apply:async data=>{await applyCondition(doc,data);await enforceThreshold(doc)},
    assist:(task)=>taskControl({...task,doc:doc.uuid},crypto.randomUUID(),()=>{},()=>doc.sheet.render()),
    save
  })
  if(legacy.length)parent.append(button('Convert Saved Conditions to Active Effects',()=>save(state.effects)))
}

async function reduceCondition(doc,group,n,key,validate,label){
  if(!Number.isSafeInteger(n)||n<1)throw new Error('Enter a positive whole Magnitude reduction.')
  await commitReceipt(doc,key,label??('Reduce '+group.name+' by '+n),()=>{
    validate()
    const {state,record}=currentScope(doc)
    const protectedIds=permanentSources(record.sheet,reference,doc.documentName==='Item'?readItem(doc).entry:undefined)
    const sources=state.effects.filter(e=>sameCondition(e,group.first)&&isEffectActive(e)&&!protectedIds.has(e.id))
    if(!sources.length)throw new Error('There are no active, reducible sources.')
    for(const source of sources)source.current=Math.max(0,source.current-n)
    const effects=state.effects.filter(e=>e.static||e.current||!sources.includes(e))
    const stored=JSON.parse(doc.system.portable)
    storedState(doc,stored).effects=[]
    return {changes:{'system.portable':JSON.stringify(stored)},operations:effectOperations(doc,portableSources(effects))}
  })
  await enforceThreshold(doc)
}

export async function applyCondition(doc,{definitionId,source,magnitude,fixed,variable,target,cumulative,schedule},key,validate) {
  requireOwner(doc)
  const d = catalog.conditions.find(c => c.id === definitionId)
  if (!d || !Number.isSafeInteger(magnitude) || magnitude < 1 || !source) throw new Error('Choose a condition, source and positive whole Magnitude.')
  if((d.id.endsWith('.z')||d.label.includes(' X')) && !variable)throw new Error('Enter the name of the '+d.kind+'.')
  function prepare(){
    validate?.()
    const {state}=currentScope(doc)
    const value = receipt({ id: crypto.randomUUID(), name: d.label, kind: d.kind, active: true,
    source, current: magnitude, baseline: fixed ? magnitude : null, static: fixed,
    catalog: { ...pin, definitionId: d.id }, ...(variable && {variable}), ...(target && {target}) },
    state.effects, catalogKey)
    if(frozen(value,state.effects))throw new Error('This Boon is inactivated. Its Magnitude is frozen.')
    const previous=!fixed && value.current>0 && state.effects.find(e=>!e.static && e.active && e.source===value.source && sameCondition(e,value))
    if(cumulative && !previous){
      // Consolidate only the temporary increase; Static sources retain their own baselines.
      const existing=state.effects.filter(e=>sameCondition(e,value)&&isEffectActive(e))
      value.current=cumulativeSource(existing,value.current,false)
      if(!Number.isSafeInteger(value.current))throw new Error('Magnitude out of range.')
    }
    if(previous){
      if(ruleOf(value)==='controlled-by-x')previous.id=value.id
      const next=cumulative?cumulativeSource(state.effects.filter(e=>sameCondition(e,value)&&isEffectActive(e)),value.current,true):value.current>previous.current?value.current:previous.current+1
      if(!Number.isSafeInteger(next))throw new Error('Magnitude out of range.')
      previous.current=next
    }else if(value.current || fixed)state.effects.push(value)
    const stored=JSON.parse(doc.system.portable)
    storedState(doc,stored).effects=[]
    const kind=ruleOf(value)
    const task=['recurring-x','regenerate','erase-x'].includes(kind)&&value.current>0?
      {kind,doc:doc.uuid,label:effectDisplayName(value),group:effectIdentity(value),variable,incoming:magnitude,sources:[previous?.id??value.id]}:undefined
    return {changes:{'system.portable':JSON.stringify(stored),...(schedule&&{['flags.mutts.delayedEffects.-='+schedule]:null})},operations:effectOperations(doc,portableSources(state.effects)),task}
  }
  await commitReceipt(doc,key??crypto.randomUUID(),d.kind+' · '+(variable && d.id.endsWith('.z')?variable:d.label),prepare)
}

export async function recover(doc,receiptId) {
  requireOwner(doc)
  const { state, limits } = currentScope(doc)
  if (locked(doc)) throw new Error('Recovery is locked.')
  if (limits.defeat !== null && state.damage >= limits.defeat) throw new Error('Reduce Damage below the Defeat Threshold first.')
  const stored = JSON.parse(doc.system.portable)
  storedState(doc, stored).defeated = false
  const changes = { 'system.portable': JSON.stringify(stored), ...recoveryFlag(doc,state,{defeated:false}) }
  if (receiptId) changes['flags.mutts.appliedCards.'+receiptId] = true
  await doc.update(changes)
}
