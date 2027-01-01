import {registerCardContent} from './card-content.js'
import {itemHeader, readOnce, withPlayRead} from './play-read.js'
import {canHoldAP} from './combat-phases.js'
import { deleteField } from './field-deletion.js'
import {combatFor,memberFor,memberPlacement} from './encounter.js'
import { withSummons } from '@mutts/core/library/summon-flaws'
import { application as compelApplication, fulfillmentControl } from './compel.js'
import {deploying} from './combat-phases.js'
import {reactionTotals} from '@mutts/core/library/reactions'
import {linkedRolls} from './reaction-events.js'
import {reactionControls,registerResponses,waitingResponse,requireResponses} from './responses.js'
import { isUniversalId, markUniversals, universalStatus } from '@mutts/core/library/universal-improvement'
import { lostRewards } from '@mutts/core/library/rewards'
import { availableSkills, isSharedSkill } from '@mutts/core/library/shared-skills'
import { activationGroups } from '@mutts/core/library/activation'
import { activationPrompt } from './activation.js'
import {flawEvents,effectReview} from './flaw-events.js'
import {displayDeclaredTargets} from './roll-targets.js'
import {delayControl} from './declarations.js'
import {criticalControl,consumeRollModes,reviewedCritical} from './critical.js'
import {resolutionRecipients} from './recipient-request.js'
import { restResult } from './downtime.js'
import { conditionPicker, conditionBinding, conditionOutlook, openConditionDialog } from './condition-picker.js'
import {cardRow,receiptInfo,receiptLine,recordedOnCard} from './card-row.js'
import {promptData,postPrompt} from './prompt-message.js'
import { effectDisclosures } from './effect-disclosures.js'
import {visibleIdentity} from './roll-identity.js'
import {rollExpired,outstanding,staminaAwardIssue} from './roll-status.js'
import {paymentView} from './payment.js'
import { taskControl, locked, enemyLock, settleCancelledFortune } from './effect-actions.js'
import { cumulativeSource, effectIdentity, frozen, ruleOf } from './effect-rules.js'
import { autonomousAmount } from '@mutts/core/library/skill-trackers'
import { autonomousGrant } from './autonomous.js'
import { awardKey, requireTurn, scheduleDelayed, casterCombats, recoveryFlag } from './turns.js'
import { appliedReceipt, commitReceipt, stableId } from './card-receipt.js'
import {isZone,zoneSources,reduceZone,occupantEffects} from './environment.js'
import { livePlay, matchesBinding, portableSources } from './conditions.js'
import { staminaActionPoints } from './dice.ts'
import { displayEffectGroups, effectsPage, groupsOf } from './effect-panel.js'
import { effectOperations, documentUpdate } from './cleanup.js'
import {independentEntry,recoveryRemoved,relocate} from './zone-position.js'
import { sceneRecipients, watchSceneRecipients } from './scene-recipients.js'
import { resolutionView } from './resolution.js'
import { resourceView, rollView } from './chat-card.js'
import { applyDefeatThreshold, emptyEntityPlay, recoveryBlock } from '@mutts/core/domain/play'
import { packLockKey } from '@mutts/core/domain/sheet'
import { effectDisplayName } from '@mutts/core/domain/bound-name'
import { effectiveThresholds, isEffectActive, modifiedTotal, sheetUniversalTotal, skillBase } from '@mutts/core/library/skill-totals'
import { canActWhileDefeated } from '@mutts/core/library/passive-conditions'
import { hasAutonomousTag } from '@mutts/core/library/skill-trackers'
import {boonMagnitude} from '@mutts/core/library/skill-payment'
import { skillCost } from '@mutts/core/library/build-cost'
import { findLinkedTag } from '@mutts/core/library/reference'
import { permanentSources, resolveSkillTarget, skillTargets } from '@mutts/core/library/automatic-play'
import { sameCondition, receipt } from './magnitude.ts'
import { actorRecord, catalog, exportActor, readItem, reference } from './exchange.ts'
import { button, choose, el, field, promptActions, sheetDialog, showDialog, normalizeNumbers } from './controls.js'

const { Hooks } = globalThis
const pin = { packId: catalog.id, contentVersion: catalog.contentVersion, rulesRevision: catalog.rulesRevision }
const catalogKey = packLockKey(pin)
export function adjusted(base, skill, effects, context = 'ordinary',ignored) {
  if(ignored?.size)effects=effects.filter(e=>!ignored.has(e.id))
  const unerring=skill.tags?.some(tag=>findLinkedTag(reference,tag)?.id==='unique.unerring')
  return modifiedTotal(base,skill,unerring?effects.filter(e=>e.kind!=='Bane'):effects,catalogKey,context)
}

// SRD 50 · Untrained Skill Rolls. No Skill, Function or Tag bindings.
export function untrainedValue(effects) {
  return {base:25,...adjusted(25,{id:''},effects),profile:{fn:'Untrained',tags:[],targetIds:[]}}
}

export function actorBackup(actor) {
  return exportActor(actor)
}

export function gameplayBackup(actor, amend, encounter) {
  const build = () => projectGameplay(actor, amend, encounter)
  return amend || encounter ? build() : readOnce(actor, build)
}

function projectGameplay(actor, amend, encounter) {
  const record = actorRecord(actor)
  amend?.(record)
  const combat=encounter??combatFor(actor)
  const placement=combat && memberPlacement(memberFor(actor,actor.token,combat),combat)
  const children=placement && !recoveryRemoved(actor,combat) ? {...placement.children} : undefined
  if(children)for(const item of actor.items){
    if(item.type==='skill' && item.system.portable && recoveryRemoved(item,combat))children[itemHeader(item).id]=null
  }
  record.play=withSummons(record.play,record.sheet,children)
  const zones=Array.from(globalThis.game?.actors??[]).filter(isZone)
  let itemIds
  function environmentalSources(independent){
    if(!zones.length)return []
    if(!independent)return occupantEffects(actor.uuid,zones,encounter?.scene,encounter)
    itemIds??=new Map(Array.from(actor.items).filter(i=>i.type==='skill').map(i=>[itemHeader(i).id,i.uuid]))
    return occupantEffects(itemIds.get(independent.id),zones,encounter?.scene,encounter)
  }
  record.play=livePlay(record,(state,item)=>thresholds(actor,record,state,item),
    (source,item)=>adjusted(100,{id:'health',universal:true,tags:item?.tags},[{...source,eligibility:undefined}]).modifiers.length>0,environmentalSources)
  return {characters:[record]}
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
  const limits=effectiveThresholds(state, adjusted(base, { id: 'health', universal: true, tags: independent?.tags }, state.effects),
    independent ? undefined : adjusted(sheetUniversalTotal(sheet, 'stamina'), { id: 'stamina', universal: true }, state.effects),
    independent ? undefined : sheet)
  if(independent)limits.ap=autonomousAmount(reference,independent)||null
  return limits
}

export function currentScope(doc, change, encounter) {
  if(isZone(doc))return {state:{effects:zoneSources(doc)},limits:{}}
  const item = doc.documentName === 'Item'
  const independent = item ? independentEntry(doc) : undefined
  const record = gameplayBackup(item ? doc.actor : doc,change && (raw=>{
    if(independent && !raw.play.independent.some(s=>s.id===independent.id))
      raw.play.independent.push({id:independent.id,state:emptyEntityPlay(null)})
    Object.assign(scope(raw,independent),change)
  }),encounter).characters[0]
  const state = scope(record, independent)
  return { record, state, independent, limits: thresholds(doc, record, state, independent) }
}

// A subordinate acts through its parent even when no AP are spent.
// Keep the child's own condition checks separate from the parent's Defeat.
export function defeatIssue({record, state, independent}, entry, stamina=false) {
  if (state.defeated && stamina) return 'Cannot roll Stamina while Defeated.'
  const parentBlocked = independent && record.play.root.defeated && !hasAutonomousTag(reference, independent)
  if (!state.defeated && !parentBlocked) return
  if (entry && canActWhileDefeated(entry, reference)) return
  if (parentBlocked) return 'Cannot act while the parent is Defeated.'
  return entry?.function === 'Reaction' ? 'Cannot react while Defeated.' : 'Cannot act while Defeated.'
}

export function withDamage(doc,damage,encounter){
  const {state,limits}=currentScope(doc,{damage},encounter)
  return applyDefeatThreshold(state,limits.defeat,doc.type==='enemy'||locked(doc))
}

export function storedState(doc, stored) {
  if (doc.documentName === 'Actor') return stored.play.root
  if (!stored.session) {
    const orders = [...doc.actor.items].map(i => JSON.parse(i.system.portable).session?.order ?? -1)
    stored.session = { order: Math.max(-1, ...orders) + 1, state: emptyEntityPlay(null) }
  }
  return stored.session.state
}

// Health, manual recovery and Resuscitate must commit any mid-turn
// Autonomous grant together with the recovered state, including zero healing.
export function recoveryChanges(doc,before,stored){
  const after=storedState(doc,stored)
  const flags=doc.documentName==='Item' && before.defeated && !after.defeated
    ? autonomousGrant(doc,after) : recoveryFlag(doc,before,after)
  return {...flags,'system.portable':JSON.stringify(stored)}
}

const resourceNames = { damage: 'Damage', ap: 'Action Points' }

// SRD · Recover and Resuscitate. A zero success can remove Defeated
// without a Damage change. Preserve the same recovery locks as positive healing.
export function rollResuscitates(roll,outcome){
  return roll?.resuscitate && outcome==='Success · 0'
}
export function resuscitateAtZero(doc){
  requireOwner(doc)
  const scope=currentScope(doc),{state,limits}=scope
  if(!state.defeated||limits.defeat==null||state.damage>=limits.defeat||locked(doc,scope))return {}
  const stored=JSON.parse(doc.system.portable)
  const target=storedState(doc,stored)
  target.defeated=false
  return recoveryChanges(doc,state,stored)
}

export async function applyResource(doc, resource, delta, cardId, receiptValue=true, validate, review, damageLabel, resuscitate=false) {
  requireOwner(doc)
  if (!Object.hasOwn(resourceNames, resource) || !Number.isSafeInteger(delta) || !delta) throw new Error('Choose a non-zero whole number.')
  if (cardId && appliedReceipt(doc,cardId)) throw new Error('This card was already applied.')
  function prepare() {
    validate?.()
    const { state, limits } = currentScope(doc)
    if(resource==='ap' && delta>0 && deploying(doc))throw new Error('Action Points stay at 0 during Deployment.')
    if(resource==='ap' && !canHoldAP(doc))throw new Error('Action Points are available only in combat.')
    if (state[resource] === null || (resource === 'ap' && state.defeated && delta > 0)) throw new Error('AP is unavailable for this recipient.')
    if (resource === 'damage' && delta < 0 && locked(doc)) throw new Error('Damage Recovery is locked.')
    const next = Math.max(0, state[resource] + delta)
    if (!Number.isSafeInteger(next)) throw new Error('Amount out of range.')
    const result = resource==='damage' ? withDamage(doc,next) : applyDefeatThreshold({ ...state, ap:next }, limits.defeat,true)
    const stored = JSON.parse(doc.system.portable)
    const target = storedState(doc, stored)
    if(resource==='damage' && delta<0 && resuscitate && limits.defeat!=null && next<limits.defeat)result.defeated=false
    Object.assign(target, { ap: result.ap, damage: result.damage, defeated: result.defeated })
    const update = { ...enemyLock(doc,state,result),...recoveryChanges(doc,state,stored) }
    const balance=resourceNames[resource]+' '+state[resource]+' → '+result[resource]
    const details=damageLabel?delta+' '+damageLabel+' · '+balance:balance
    return {changes:update,value:receiptValue,review,details}
  }
  if(cardId)await commitReceipt(doc,cardId,resourceNames[resource]+' '+(delta>0?'+':'')+delta,prepare)
  else await doc.update(prepare().changes)
}

export function conditionGroups(effects) {
  return displayEffectGroups(effects.filter(isEffectActive)).map(({ first, name, sources, value }) => ({
    sourceId:first.id, kind:first.kind, tone:first.kind.toLowerCase(), name, current:value,
    sourceCount:sources.length+' source'+(sources.length === 1 ? '' : 's'),
    source:sources.map(e => e.source).join(' · '),
  }))
}

export async function setImprovement(doc,skill,status,shared=false) {
  requireOwner(doc)
  if((doc.actor ?? doc).type==='enemy')return
  const stored = JSON.parse(doc.system.portable)
  const state = storedState(doc,stored)
  if(shared){
    const current=gameplayBackup(doc).characters[0].sheet.skills.find(s=>s.id===skill.id)
    if(!current || !isSharedSkill(current) || current.function==='Passive' ||
        current.tags.some(t=>findLinkedTag(reference,t)?.id.endsWith('.no-improvement')) ||
        state.improvement.some(m=>m.skillId===skill.id && m.status==='resolved'))
      throw new Error('This shared Skill is no longer available for Improvement.')
    skill=current
  }
  if(doc.documentName==='Actor' && isUniversalId(skill.id)){
    if(universalStatus(state.improvement)==='resolved')return
    state.improvement=markUniversals(state.improvement,status==='pending')
  }else{
    if(status==='pending' && state.improvement.some(m=>m.skillId===skill.id))return
    state.improvement = state.improvement.filter(m => m.skillId !== skill.id)
    if (status) state.improvement.push({skillId:skill.id,name:skill.name,status})
  }
  await doc.update({'system.portable':JSON.stringify(stored)})
}

export async function applyRollEffect(effect,amount,index,row,review){
  const {message,roll:r}=review
  const rolled=message.getFlag('mutts','rolledSkill')
  const {notes}=review
  const {uuid,outcome}=review
  review={...review,notes:resolvedEffect=>effectReview(globalThis.fromUuidSync(uuid),{...effect,...resolvedEffect},outcome,notes)}
  let key=message.id+'_'+index
  if(review.removalId)key+='_'+review.removalId
  else if(effect?.action==='remove' && r.multiremoval)key+='_'+await stableId(review.selection)
  if(review.outcome && !(effect.action==='move' && review.outcome==='Success · 0')){
    const doc=globalThis.fromUuidSync(uuid)
    await commitReceipt(doc,key,outcome,()=>{
      review.validate()
      const changes=effect.action==='heal' && rollResuscitates(review.roll,outcome) ? resuscitateAtZero(doc) : {}
      const details=review.removed?review.removed.name+' · '+outcome:outcome
      return {changes,value:outcome,details:details+(changes['system.portable']?' · Recovered from Defeat':''),review:review.notes}
    })
    return
  }
  if(effect?.action==='degrees'){
    const doc=globalThis.fromUuidSync(review.uuid)
    await commitReceipt(doc,key,effect.label,()=>{review.validate();return {changes:{},details:'Final DoS '+amount,review:()=>({...review.notes(),reactionValue:amount})}})
    return
  }
  if(effect.action==='move' || effect.action==='moveTo'){
    const doc=globalThis.fromUuidSync(uuid),to=effect.action==='moveTo'
    const mover=to?globalThis.fromUuidSync(review.roller):doc
    const {attempted,prevented,moved,end}=review.move
    const movement=to?mover.name+' → '+doc.name+' · Zone '+review.start+' toward '+review.end+' · Ends in Zone '+end:doc.name+' · Move'
    const details=movement+' · '+attempted+' attempted · '+prevented+' prevented · '+moved+' moved'+(to?' · Move To trigger: '+mover.name+' is initiator and target.':'')
    await commitReceipt(doc,key,effect.label,()=>{
      review.validate()
      if(!mover?.isOwner)throw new Error('A GM or owner of the mover must confirm movement.')
      const group=groupsOf(currentScope(mover).state.effects).find(g=>effectIdentity(g.first)===review.immobile)
      const reduction=prevented?conditionReduction(mover,group,prevented,true):{changes:{},operations:[]}
      if(!to&&moved&&end){
        const token=globalThis.fromUuidSync(review.move.token)
        if(!token)throw new Error('Movement target unavailable. Review the recipient.')
        relocate(mover,end,reduction.changes,reduction.operations,undefined,token)
      }
      if(doc!==mover){
        reduction.operations.push(documentUpdate(mover,reduction.changes))
        reduction.changes={}
      }
      return {...reduction,details:details+(end?' · Zone '+end:'')+(reduction.details?' · '+reduction.details:''),review:review.notes}
    },prevented?mover.uuid:doc.uuid)
    return
  }
  return resolveFromRoll(rolled,effect,amount,key,row,review)
}

function resolveFromRoll(name, proposal, estimate, cardKey, row, review) {
  const dialog = sheetDialog(proposal?'Apply '+proposal.label.replace(/^(Boon|Bane) · /,''):'Resolve '+name,proposal?name:undefined)
  const recipients=()=>review?.delegated?[{doc:review.doc,label:review.doc.name}]:resolutionRecipients(review?.roll,review?.message)
  const choices=recipients().map(r=>[r.doc.uuid,r.label])
  const target = choose(dialog,'Recipient',[['','Choose a Scene Token'],...choices])
  if(review?.uuid)target.value=review.uuid
  if(proposal || review?.uuid)target.disabled=true
  const recipient=()=>recipients().find(r=>r.doc.uuid===target.value)?.doc
  if(target.disabled){
    const line=el('div','Recipient');line.className='pool';line.append(el('b',target.selectedOptions[0]?.text??''));dialog.append(line);target.parentElement.hidden=true
  }
  const actions=[...(!review?.roll?.declaredDamageId?[['damage','Damage']]:[]),['heal','Reduce Damage'],['ap','Action Points'],['recover','Recover'],['Bane','Bane'],['Boon','Boon']]
  const action=choose(dialog,'Effect Type',actions)
  action.parentElement.hidden=Boolean(proposal)
  const pickerSlot=el('div');dialog.append(pickerSlot)
  let definition=proposal && catalog.conditions.find(c=>c.id===proposal.action)
  const actionId=()=>proposal?.action??definition?.id??action.value
  const combats=proposal?.delay?casterCombats(review.roller):[]
  const manualDelay=proposal?.delay && !combats.length
  if(manualDelay)dialog.append(el('p','No active turn clock. Confirm at the table when the '+proposal.delay+' turn delay has elapsed.'))
  const encounter=proposal?.delay && !manualDelay && choose(dialog,'Caster’s Combat',[
    ...(combats.length===1?[]:[['','Choose an Encounter']]),
    ...combats.map(c=>[c.id,(c.scene?.name??'Global Combat')+' · Round '+c.round+' · '+c.id.slice(-4)])])
  if(encounter&&combats.length===1)encounter.parentElement.hidden=true
  const amount = field(dialog,proposal?.action.startsWith('condition.')?'Magnitude':proposal?'Amount to Apply':'Amount',estimate ?? 1,'number')
  amount.removeAttribute('min')
  amount.readOnly=Boolean(proposal)
  const details=el('details');details.append(el('summary','Application Details'));dialog.append(details)
  const source = field(details,'Effect Source',name)
  const duration = choose(details,'Duration',[['temporary','Temporary'],['static','Static']])
  const bindingPanel=el('div');dialog.append(bindingPanel)
  let readBinding=()=>({}),fixedTarget
  const outlookPanel=el('div');dialog.append(outlookPanel)
  const outlook=conditionOutlook(outlookPanel)
  let lastOutlook
  function application(){
    if(!definition)return null
    return {definitionId:definition.id,source:source.value.trim(),magnitude:amount.valueAsNumber,
      fixed:duration.value==='static',cumulative:proposal?.cumulative,...readBinding()}
  }
  function refreshOutlook(){
    if(!definition || !recipient()?.isOwner || proposal)return
    let model=null
    try{model=conditionProjection(recipient(),application()).preview}catch{ /* Missing input. */ }
    outlook(model);lastOutlook=JSON.stringify(model)
  }
  for(const input of [source,duration,amount,bindingPanel])input.addEventListener('input',refreshOutlook)
  function receiptKey() {
    if (!cardKey) return undefined
    return proposal ? cardKey : cardKey+'_'+actionId().replaceAll('.','_')
  }
  function targets(doc){
    if(!doc?.testUserPermission(globalThis.game.user,'OBSERVER'))return []
    const entry=doc.documentName==='Item'?readItem(doc).entry:undefined
    return skillTargets(availableSkills(gameplayBackup(doc.actor??doc).characters[0].sheet.skills,entry),entry)
  }
  function definedTarget(doc){
    if(!proposal?.variable || !(proposal.bindingDefinition || /(?:boost|hinder)-x$/.test(proposal.action)))return
    if(proposal.boundTarget && !proposal.boundTarget.endsWith('/function.universal'))return proposal.boundTarget
    return resolveSkillTarget(proposal.variable,targets(doc),proposal.bindingDefinition??proposal.action)
  }
  function update(){
    const type=definition,doc=recipient()
    const awaiting=!proposal && ['Bane','Boon'].includes(action.value) && !type
    fixedTarget=type && definedTarget(doc)
    const controller=proposal?.controller && globalThis.fromUuidSync(review.roller)
    const targetsForDoc=type?targets(doc):[]
    const effects=type && doc?.testUserPermission(globalThis.game.user,'OBSERVER')?currentScope(doc).state.effects:[]
    readBinding=conditionBinding(bindingPanel,type,targetsForDoc,effects,{
      target:controller?.uuid??fixedTarget,variable:controller?.name??proposal?.variable,
      needsTarget:type?.id==='condition.bane.controlled-by-x' && !controller || type && (proposal?.bindingDefinition || /(?:boost|hinder)-x$/.test(type.id)) && !fixedTarget
    })
    details.hidden=!type
    amount.parentElement.hidden=awaiting || actionId()==='recover'
    amount.parentElement.firstChild.textContent=type?'Magnitude':actionId()==='ap'?'Action Points':'Amount'
    const receiptId=receiptKey(),applied=receiptId && appliedReceipt(doc,receiptId)
    submit.disabled=awaiting || !doc?.isOwner || Boolean(applied)
    const scheduled=doc?.getFlag('mutts','delayedEffects')?.[receiptId]
    submit.textContent=scheduled?'Already Scheduled':applied?'Already applied to '+doc.name:manualDelay?'Apply at Declared Time':proposal?.delay?'Schedule Condition':type?'Apply '+type.kind:'Apply to Recipient'
    outlookPanel.hidden=!type || Boolean(proposal) || !doc?.isOwner
    refreshOutlook()
  }
  action.onchange=()=>{
    definition=null
    pickerSlot.replaceChildren()
    if(action.value==='Bane'||action.value==='Boon'){
      const picker=conditionPicker(pickerSlot,action.value,def=>{definition=def;update()})
      picker.querySelector('input').focus()
    }
    update()
  }
  target.onchange=update
  async function applyReviewed(){
    if(!proposal && actionId()==='damage' && review?.roll?.declaredDamageId)throw new Error('Use the declared Damage section on this card.')
    const receiptId = receiptKey()
    const doc = recipient()
    function validate(){
      if(!doc || recipient()?.uuid!==doc.uuid)throw new Error('Choose a visible token in the current scene.')
      if(fixedTarget && definedTarget(doc)!==fixedTarget)throw new Error('The binding changed. Review the effect again.')
      if(definition && !proposal && JSON.stringify(conditionProjection(doc,application()).preview)!==lastOutlook){
        refreshOutlook();throw new Error('Sources changed. Review the current Magnitude.')
      }
      try {review?.validate?.()}catch(error){dialog.close();throw error}
    }
    validate()
    requireOwner(doc)
    if (receiptId && appliedReceipt(doc,receiptId)) throw new Error('Already applied to this recipient.')
    const n = amount.valueAsNumber
    const notes=review?.notes
    if(isZone(doc)){
      if(actionId()!=='remove')throw new Error('Select a participant for this effect.')
      await commitReceipt(doc,receiptId,proposal.label,()=>{validate();return {...reduceZone(doc,review.removed,n),review:notes}})
    }else if(actionId()==='remove')await reduceCondition(doc,review.removed,n,receiptId,validate,undefined,review.notes)
    else if (actionId() === 'recover') await recover(doc,receiptId,validate)
    else if (['damage','heal','ap'].includes(actionId())) {
      if (actionId() !== 'ap' && n < 1) throw new Error('Enter a positive whole Damage amount.')
      await applyResource(doc,actionId() === 'ap' ? 'ap' : 'damage',actionId() === 'heal' ? -n : n,receiptId,true,validate,notes,proposal?.action==='damage'?proposal.label:undefined,actionId()==='heal' && review?.roll?.resuscitate)
    } else {
      const data=application()
      if(!data)throw new Error('Choose a condition.')
      if(data.definitionId==='condition.bane.controlled-by-x' && !(proposal?.controller && globalThis.fromUuidSync(review.roller)?.uuid===data.target) && !sceneRecipients().some(r=>r.doc.uuid===data.target))
        throw new Error('Choose a visible controller.')
      if(proposal?.delay && !manualDelay)await scheduleDelayed(doc,review.roller,proposal.delay,data,receiptId,validate,encounter.value,notes)
      else await applyCondition(doc,data,receiptId,validate,notes)
      await enforceThreshold(doc)
    }
    if (row && !cardKey)row.append(el('small','Applied to '+doc.name))
    row?.closest('[data-scene-recipients]')?.dispatchEvent(new globalThis.Event('mutts-recipients-changed'))
    dialog.close()
  }
  const submit=button('Apply to Recipient',applyReviewed)
  dialog.dataset.sceneRecipients=''
  dialog.addEventListener('mutts-recipients-changed',()=>{
    const selected=target.value
    const visible=resolutionRecipients(review?.roll,review?.message)
    target.replaceChildren(new Option('Choose a Scene Token',''),...visible.map(r=>new Option(r.label,r.doc.uuid)))
    target.value=visible.some(r=>r.doc.uuid===selected)?selected:''
    if(!target.value || !recipient()?.isOwner){
      submit.disabled=true
      if(!proposal)update()
    }
  })
  update()
  dialog.append(promptActions(dialog,submit))
  // Ask for a binding or encounter only when the proposed effect needs it.
  if(review?.direct && proposal && (!proposal.delay||combats.length===1) && bindingPanel.hidden && !submit.disabled && amount.valueAsNumber>0){
    return applyReviewed()
  }
  if(review?.delegated)return 'review'
  document.body.append(dialog)
  dialog.onclose = () => dialog.remove()
  dialog.showModal()
}

export function checkCosts(doc,costs,skillId,scope){
  if(!costs?.length && !skillId)return
  const {state,record}=scope??currentScope(doc)
  const skills=availableSkills(record.sheet.skills,doc.documentName==='Item'?readItem(doc).entry:undefined,reference)
  if(lostRewards(reference,skills,state).has(skillId))throw new Error('This Reward is expended.')
  checkStateCosts(state,costs)
}

export function checkStateCosts(state,costs){
  for(const cost of costs){
    if(cost.manual)throw new Error('Review the cost binding for '+cost.label+' before rolling.')
    if(cost.kind==='counter' && !state.trackers.some(t=>t.id===cost.counter && t.count>0))
      throw new Error('No '+cost.counterLabel+' remaining.')
  }
  for(const row of previewBoonCosts(state.effects,costs))if(row.issue)throw new Error(row.issue)
}

// Use N X · the effective total loses the bonus of every source spent down to zero.
function boonCharge(effects,cost){
  const name=cost.binding.name
  const sources=effects.filter(e=>!e.environment&&matchesBinding(e,cost.binding)&&isEffectActive(e))
  const [group,...others]=conditionGroups(sources)
  const before=group?.current??0
  if(!group || others.length || before<cost.amount)
    return {name,before,issue:'Insufficient active '+name+' Magnitude.'}
  return {name,sources,before,after:boonMagnitude(sources,cost.amount)}
}

export function previewBoonCosts(effects,costs){
  const totals=new Map()
  for(const cost of costs){
    if(cost.kind!=='boon'||cost.manual)continue
    const name=cost.binding.name.toLowerCase()
    totals.set(name,{...cost,amount:(totals.get(name)?.amount??0)+cost.amount})
  }
  return Array.from(totals.values(),cost=>{
    const {name,before,after,issue}=boonCharge(effects,cost)
    return {name,before,after,issue}
  })
}

// Immediate payment and older unpaid cards must report the same change.
export function debitBoon(effects,cost) {
  const {sources,before,after,issue}=boonCharge(effects,cost)
  if(issue)throw new Error(issue)
  for(const source of sources)source.current=Math.max(0,source.current-cost.amount)
  return {sources,before,after}
}

function costSection(message,r) {
  const pane=el('div')
  const user=globalThis.fromUuidSync(r.costRecipient)
  for(const [index,cost] of r.costs.entries()){
    const doc=user?.documentName==='Item' && cost.kind==='ap' && currentScope(user).state.ap===null ? user.actor : user
    const key=message.id+'_cost_'+index
    const applied=[user,user?.actor].some(owner=>owner?.getFlag('mutts','appliedCards')?.[key]) || recordedOnCard(message,key)
    const {node,body:row,update}=cardRow(key,cost.label,applied)
    row.append(el('small',doc?.visible?doc.name:'Skill user'))
    if(applied && doc?.isOwner)row.append(receiptLine(doc,key))
    if(applied || !doc?.isOwner || cost.manual)row.append(el('strong',cost.label+(applied?' · Applied':cost.manual?' · Review Binding':'')))
    else {
      const use=button(cost.label,async()=>{
        await commitReceipt(doc,key,cost.label,()=>{
          if([user,user.actor].some(owner=>appliedReceipt(owner,key)))throw new Error('Already applied.')
          if(cost.kind==='ap' && user.documentName==='Item' && (currentScope(user).state.ap===null)!==(doc===user.actor))
            throw new Error('The AP pool changed. Reopen this card to review the recipient.')
          const {state}=currentScope(doc)
          const stored=JSON.parse(doc.system.portable), target=storedState(doc,stored)
          let operations=[],details
          if(cost.kind==='boon'){
            const {sources,before,after}=debitBoon(state.effects,cost)
            details=cost.binding.name+' Magnitude '+before+' → '+after
            operations=effectOperations(doc,portableSources(state.effects.filter(e=>!sources.includes(e)||e.static||e.current)))
            target.effects=[]
          }else if(cost.kind==='damage'){
            const damage=state.damage+cost.amount
            if(!Number.isSafeInteger(damage))throw new Error('Damage out of range.')
            const next=withDamage(doc,damage)
            details='Damage Value '+state.damage+' → '+next.damage
            Object.assign(target,{damage:next.damage,ap:next.ap,defeated:next.defeated})
          }else if(cost.kind==='ap'){
            if(state.ap===null || state.ap<cost.amount)throw new Error('Insufficient Action Points.')
            target.ap=state.ap-cost.amount
            details='Action Points '+state.ap+' → '+target.ap
          }else if(cost.kind==='counter'){
            const tracker=state.trackers.find(t=>t.id===cost.counter)
            if(!tracker?.count)throw new Error('No uses remaining.')
            details=tracker.name+' '+tracker.count+' → '+(tracker.count-1)
            tracker.count--
            target.trackers=state.trackers
          }else throw new Error('Unknown cost.')
          return {changes:{'system.portable':JSON.stringify(stored)},operations,details}
        },user.uuid)
        update(true);use.replaceWith(receiptLine(doc,key))
      })
      row.append(use)
    }
    pane.append(node)
  }
  return pane
}

// The prompt and roll card commit the same per-turn receipt.
const awardDrafts=new WeakMap()
export function staminaAward(message,r,surface='roll'){
  const actor=globalThis.fromUuidSync(r.apRecipient)
  const key=r.apTurn?awardKey(r.apTurn):message.id+'_stamina'
  const saved=()=>actor && appliedReceipt(actor,key)
  const {node,body,update}=cardRow(key+'/'+surface,'Action Points',Boolean(saved()))
  node.dataset.staminaAward=key
  if(!saved() && actor?.isOwner)node.dataset.turnPending=''
  const heading=el('div');heading.className='mc-live-values mc-line'
  const amount=el('strong');heading.append(el('span','Action Points'),amount);body.append(heading)
  if(actor?.visible)body.append(el('small',actor.name))
  const success=r.degrees>=0
  const degrees=success?field(body,'Final Degrees of Success',awardDrafts.get(message)??r.degrees,'number'):null
  function result(){
    const totals=reactionTotals(linkedRolls(message),'all')
    const n=Number(degrees?.value??r.degrees)+totals.support-totals.opposing
    const ok=r.critical?success:n>=0
    return {ok,n:r.critical?(success?Math.max(0,n):Math.min(0,n)):n}
  }
  const gain=()=>staminaActionPoints(result().ok,r.critical,result().n)
  if(!success && r.critical)body.append(el('p','Disadvantage on your next Skill Roll.'))
  const apply=button('Apply AP',async()=>{
    if(degrees && !degrees.reportValidity())return
    await requireResponses(message)
    const n=gain()
    await applyResource(actor,'ap',n,key,{degrees:result().n,gain:n},
      ()=>{
        const issue=staminaAwardIssue(actor,message,r,currentScope(actor).state.defeated)
        if(issue)throw new Error(issue)
        if(r.apTurn)requireTurn(r.apTurn)
      },'Final DoS '+result().n)
    if(message.isAuthor||globalThis.game.user.isGM)await message.update({'flags.mutts.rollCard.outcome':result().ok})
    refresh()
  })
  apply.className='primary'
  if(actor?.isOwner)body.append(apply)
  let receipt
  function refresh(){
    const record=saved()
    if(record){
      delete node.dataset.turnPending
      awardDrafts.delete(message)
      if(degrees){degrees.disabled=true;degrees.value=record.degrees??r.degrees}
      apply.remove()
      if(!receipt && actor.isOwner){receipt=receiptLine(actor,key);body.append(receipt)}
    }else if(degrees && awardDrafts.has(message))degrees.value=awardDrafts.get(message)
    const n=record?.gain??gain()
    const state=actor?.isOwner && !record?currentScope(actor).state:null
    const issue=state && staminaAwardIssue(actor,message,r,state.defeated)
    if(state){
      if(degrees)degrees.disabled=!!issue
      apply.hidden=!!issue
      if(issue){
        delete node.dataset.turnPending
        amount.textContent=issue
        update(false,'Unavailable')
        return
      }
      node.dataset.turnPending=''
    }
    const before=state?.ap
    amount.textContent=before!=null?before+' → '+(before+n):'+'+n+' AP'
    const held=waitingResponse(message)||linkedRolls(message).some(l=>l.pending)
    apply.disabled=held
    apply.textContent=held?'Awaiting Reaction':'Apply '+n+' AP'
    update(Boolean(record),record?'Applied':'+'+n+' AP')
  }
  if(degrees)degrees.oninput=()=>{
    awardDrafts.set(message,degrees.value)
    for(const other of document.querySelectorAll('[data-stamina-award]'))other.dispatchEvent(new globalThis.Event('mutts-turn-refresh'))
  }
  node.addEventListener('mutts-turn-refresh',refresh)
  refresh()
  return node
}

// Health can change on a Build edit or a source toggle without changing Damage.
// Reconcile once after the initiating user's update batch, including Independents.
function watchThresholds(){
  const queued=new Set()
  function schedule(actor,userId){
    if(userId!==globalThis.game.user.id || actor?.documentName!=='Actor' || !actor.isOwner || !actor.system?.portable || isZone(actor) || queued.has(actor))return
    queued.add(actor)
    globalThis.requestAnimationFrame(async()=>{
      try{
        if(globalThis.fromUuidSync(actor.uuid)!==actor)return
        await enforceThreshold(actor)
        for(const item of actor.items){
          if(item.type==='skill' && item.system.portable && readItem(item).entry.function==='Independent')await enforceThreshold(item)
        }
      }catch(error){globalThis.ui.notifications.warn(error.message)}
      finally{queued.delete(actor)}
    })
  }
  for(const type of ['Actor','Item','ActiveEffect']){
    const owner=doc=>type==='Actor'?doc:type==='Item'?doc.actor:doc.parent?.actor??doc.parent
    Hooks.on('update'+type,(doc,changes,options,userId)=>{
      if(!options?.muttsThreshold && (type==='ActiveEffect' || changes.system?.portable))schedule(owner(doc),userId)
    })
    if(type==='Actor')continue
    for(const event of ['create','delete'])Hooks.on(event+type,(doc,options,userId)=>{
      if(!doc.getFlag('mutts','receiptGuard'))schedule(owner(doc),userId)
    })
  }
}

export function registerCards() {
  watchThresholds()
  registerResponses()
  Hooks.on('createChatMessage',consumeRollModes)
  Hooks.on('createChatMessage',settleCancelledFortune)
  watchSceneRecipients(Hooks)
  registerCardContent(Hooks, (message, element) => {
    const content = element.querySelector('.message-content')
    if (!content || message.isContentVisible === false) return
    const movement=message.getFlag('mutts','movement')
    if(movement&&!movement.cancelled)content.append(reactionControls(message))
    const restriction=message.getFlag('mutts','restrictionAction')
    if(restriction){
      const card=el('article');card.className='mutts-chat'
      card.append(el('strong',restriction.name),el('h3',restriction.title),el('p',restriction.printed.join(' · ')),costSection(message,restriction))
      content.replaceChildren(card)
    }
    const task=promptData(message,'effectTask')
    if(task){
      const card=el('article');card.className='mutts-chat'
      card.append(taskControl(task,message.id+'_event'));content.replaceChildren(card)
    }
    const rolled = message.getFlag('mutts','rolledSkill')
    const snapshot = message.getFlag('mutts','rollCard')
    const r = snapshot && reviewedCritical(message,snapshot)
    if (r && typeof rolled === 'string') {
      const identity=visibleIdentity(r,message)
      const card = rollView(r,identity)
      if(rollExpired(r)){
        card.append(el('small','Resolution Closed'))
        for(const entry of Object.values(message.getFlag('mutts','history')??{}))
          card.append(el('div','✓ '+[entry.label??'Resolved',entry.name,entry.details].filter(Boolean).join(' · ')))
        content.replaceChildren(card)
        return
      }
      displayDeclaredTargets(message,r,card)
      if(identity.name)element.classList.add('mutts-identified-roll')
      if(r.initiative!==undefined){
        const history=cardRow(message.id+'/initiative','Initiative Assigned',true,String(r.initiative))
        history.body.append(el('small','Combat Tracker · '+r.initiative));card.append(history.node)
      }
      if(r.criticalChoiceRequired){
        const group=message.getFlag('mutts','groupRoll')
        const delegated=group?.phase==='result' && r.degrees>=0 && !globalThis.game.user.isGM &&
          group.rows.some(row=>row.actor===group.chosen && row.user===globalThis.game.user.id)
        card.append(criticalControl(message,r,delegated?async choice=>{
          const gm=globalThis.game.users.activeGM
          if(!gm)throw new Error('A GM must be online to record this choice.')
          await gm.query('mutts.participate',{id:message.id,job:'critical',choice})
        }:undefined))
        if(!r.criticalChoice){content.replaceChildren(card);return}
      }
      if(r.costReceipt)card.append(el('div','✓ '+r.costReceipt))
      else if(!r.funding){
        // Older cards keep their per-cost receipts until settled.
        if(r.payment)card.append(paymentView(message,r))
        if(r.costRecipient && r.costs?.length)card.append(costSection(message,r))
      }
      if(outstanding(message,r)){
        const note=el('small','Resolve costs before effects.')
        note.dataset.resolutionPending=''
        card.append(note)
        content.replaceChildren(card)
        return
      }
      for(const [i,task] of (r.fortune??[]).entries()){
        if(globalThis.fromUuidSync(task.doc)?.isOwner)card.append(taskControl(task,message.id+'_fortune_'+i))
      }
      if(r.delay?.noEligibleTargets){
        card.append(el('strong','Failed · No eligible targets.'))
        content.replaceChildren(card)
        return
      }
      if(r.delay && !r.delay.released){card.append(delayControl(message,r));content.replaceChildren(card);return}
      if(r.eventTags)card.append(reactionControls(message))
      if(r.rest){
        card.append(restResult(message,r))
      }else if(r.healthTurn){
        const t=r.healthTurn
        card.append(taskControl({kind:'recovery',combat:t.combat,doc:t.doc,label:'Recovery Result',success:r.degrees>=0,
          critical:r.critical,degrees:r.degrees},t.key,()=>requireTurn(t,true)))
      }else if(r.apRecipient && r.initiative===undefined){
        card.append(staminaAward(message,r))
      }else if (r.initiative === undefined && ((!['Expertise','Untrained'].includes(r.fn) && !r.skipAP) || r.effects.length)) {
        const pane = resolutionView(message,r,currentScope,applyRollEffect)
        card.append(pane)
      }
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
    const entry=cardRow(message.id,resourceNames[data.resource],Boolean(applied))
    if (applied && actor.isOwner)entry.body.append(receiptLine(actor,message.id))
    else if (actor.isOwner) {
      const control=button('Apply '+resourceNames[data.resource],async()=>{
        await applyResource(actor,data.resource,data.delta,message.id)
        entry.update(true);control.replaceWith(receiptLine(actor,message.id))
      })
      entry.body.append(control)
    }
    card.append(entry.node)
  })
}

export async function enforceThreshold(doc,encounter) {
  const scope=currentScope(doc,undefined,encounter)
  const { state, limits } = scope
  const result = applyDefeatThreshold(state, limits.defeat, doc.type==='enemy'||locked(doc,scope))
  if (result.damage === state.damage && result.defeated === state.defeated && result.ap === state.ap) return
  const stored = JSON.parse(doc.system.portable)
  Object.assign(storedState(doc, stored), { damage: result.damage, ap: result.ap, defeated: result.defeated })
  await doc.update({ ...recoveryChanges(doc,state,stored), ...enemyLock(doc,state,result) },{muttsThreshold:true})
}

export function conditionControls(parent, doc, independent) {
  parent.classList.add('mutts-effect-fields')
  const {record,state}=currentScope(doc)
  const original=JSON.stringify(state.effects)
  const initial=JSON.parse(doc.system.portable)
  const legacy=storedState(doc,initial).effects
  async function save(effects,expected=original){
    requireOwner(doc)
    if(expected!==JSON.stringify(currentScope(doc).state.effects))throw new Error('Effect sources changed. Reopen the adjustment.')
    const operations=[]
    // Foundry renders between operations. Avoid exposing the same ID in both stores.
    const changes=compelApplication(doc,currentScope(doc).state.effects,effects)
    if(legacy.length){
      const stored=JSON.parse(doc.system.portable)
      storedState(doc,stored).effects=[]
      changes['system.portable']=JSON.stringify(stored)
    }
    if(Object.keys(changes).length)operations.push(documentUpdate(doc,changes))
    operations.push(...effectOperations(doc,portableSources(effects)))
    if(operations.length)await globalThis.foundry.documents.modifyBatch(operations)
    await enforceThreshold(doc)
  }
  let dialog
  const activations=new Map(activationGroups(record.sheet,record.play,independent).flatMap(g=>
    g.boons.map(e=>[e.id,()=>activationPrompt(doc,g.skill.id,e.id)])))
  effectsPage(parent,{activations,targets:skillTargets(availableSkills(record.sheet.skills,independent),independent),sheet:record.sheet,state,liveEffects:()=>currentScope(doc).state.effects,owner:independent,disclosures:effectDisclosures(globalThis.game.world.id,globalThis.game.user.id,doc.uuid),
    modal:(label,html)=>{dialog=sheetDialog(label,doc.name);dialog.insertAdjacentHTML('beforeend',html);showDialog(dialog)},
    getDialog:()=>dialog,onError:error=>globalThis.ui.notifications.error(error.message),refresh:()=>doc.sheet.render(),
    openApply:kind=>openConditionDialog(kind,doc.name,()=>{
      const scope=currentScope(doc)
      const entry=scope.independent
      const skills=availableSkills(scope.record.sheet.skills,entry)
      return {targets:skillTargets(skills,entry),sources:skills.map(s=>s.name),effects:scope.state.effects}
    },data=>conditionProjection(doc,data).preview,async(data,validate)=>{
      await applyCondition(doc,data,undefined,validate);await enforceThreshold(doc)
    }),
    assist:(task)=>task.kind==='compel-x'?fulfillmentControl(doc,task):taskControl({...task,doc:doc.uuid},crypto.randomUUID(),()=>{},()=>doc.sheet.render()),
    save
  })
  const events=flawEvents(doc)
  if(events)parent.append(events)
  if(legacy.length)parent.append(button('Convert Saved Conditions to Active Effects',()=>save(state.effects)))
}

export function conditionReduction(doc,group,n,movement=false){
  const {state,record}=currentScope(doc)
  const protectedIds=permanentSources(record.sheet,reference,doc.documentName==='Item'?readItem(doc).entry:undefined)
  const sources=state.effects.filter(e=>!e.environment&&sameCondition(e,group.first)&&isEffectActive(e)&&!protectedIds.has(e.id))
  if(!sources.length && !movement)throw new Error('There are no active, reducible sources.')
  const magnitude=effects=>groupsOf(effects).find(g=>sameCondition(g.first,group.first))?.value??0
  const before=magnitude(state.effects)
  for(const source of sources)source.current=Math.max(0,source.current-n)
  const effects=state.effects.filter(e=>e.static||e.current||!sources.includes(e))
  const stored=JSON.parse(doc.system.portable)
  storedState(doc,stored).effects=[]
  return {changes:{'system.portable':JSON.stringify(stored)},operations:effectOperations(doc,portableSources(effects)),details:group.name+' · Magnitude '+before+' → '+magnitude(effects)+(movement?'':' · Reduction '+n)}
}

async function reduceCondition(doc,group,n,key,validate,label,review){
  if(!Number.isSafeInteger(n)||n<1)throw new Error('Enter a positive whole Magnitude reduction.')
  await commitReceipt(doc,key,label??('Reduce '+group.name+' by '+n),()=>{
    validate()
    return {...conditionReduction(doc,group,n),review}
  })
  await enforceThreshold(doc)
}

export function conditionProjection(doc,{definitionId,source,magnitude,fixed,variable,target,cumulative},resolving=false) {
  requireOwner(doc)
  const d = catalog.conditions.find(c => c.id === definitionId)
  if (!d || !Number.isSafeInteger(magnitude) || magnitude < 1 || !source) throw new Error('Choose a condition, source and positive whole Magnitude.')
  if(!/\b[XZ]\b/.test(d.label)){variable=undefined;target=undefined}
  if((d.id.endsWith('.z')||d.label.includes(' X')) && !variable)throw new Error('Enter the name of the '+d.kind+'.')
  const {state}=currentScope(doc)
  const value = receipt({ id: crypto.randomUUID(), name: d.label, kind: d.kind, active: true,
  source, current: magnitude, baseline: fixed ? magnitude : null, static: fixed,
  catalog: { ...pin, definitionId: d.id }, ...(variable && {variable}), ...(target && {target}) },
  state.effects, catalogKey)
  if(frozen(value,state.effects)){
    if(resolving)return {state,value,prevented:true}
    throw new Error('This Boon is inactivated. Its Magnitude is frozen.')
  }
  const effective=()=>groupsOf(state.effects).find(g=>sameCondition(g.first,value))?.value??0
  const before=effective(),activeCount=state.effects.filter(e=>sameCondition(e,value)&&isEffectActive(e)).length
  // Ordinary Compel applications need independent IDs for turn intervals.
  const previous=(cumulative || ruleOf(value)!=='compel-x') && !fixed && value.current>0 && state.effects.find(e=>!e.environment && !e.static && e.active && e.source===value.source && sameCondition(e,value))
  const oldMagnitude=previous?.current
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
  const matching=state.effects.filter(e=>sameCondition(e,value))
  const after=effective()
  const preview={before,after,baseline:value.baseline,rows:matching.map(e=>({source:e.source,static:e.static,current:e.current,active:isEffectActive(e),...(e===previous && {previous:oldMagnitude})})),
    caption:previous?'Update Temporary Source':activeCount?'Add Source · '+activeCount+' Already Active':'First Source'}
  return {state,value,previous,preview}
}

export async function applyCondition(doc,data,key,validate,review) {
  const {source,magnitude,schedule}=data
  const d=catalog.conditions.find(c=>c.id===data.definitionId)
  if(!d)throw new Error('Choose a condition.')
  function prepare(){ return withPlayRead(buildChanges) }
  function buildChanges(){
    validate?.()
    const {state,value,previous,preview,prevented}=conditionProjection(doc,data,!!key)
    const closeSchedule=schedule?{['flags.mutts.delayedEffects.'+schedule]:deleteField()}:{}
    if(prevented){
      // [N On Boon] and [N On X] depend on resolution, even at zero.
      // Inactivate prevents the application and its follow-up task only.
      const name=effectDisplayName(value)
      return {changes:closeSchedule,value:'Prevented',details:name+' · Prevented by Inactivate '+name+' · '+source,
        review:typeof review==='function'?()=>review({conditionName:name}):review}
    }
    const stored=JSON.parse(doc.system.portable)
    storedState(doc,stored).effects=[]
    const kind=ruleOf(value)
    const task=['recurring-x','regenerate','erase-x'].includes(kind)&&value.current>0?
      {kind,doc:doc.uuid,label:effectDisplayName(value),group:effectIdentity(value),variable:value.variable,incoming:magnitude,sources:[previous?.id??value.id]}:undefined
    const compel=kind==='compel-x'?compelApplication(doc,currentScope(doc).state.effects,state.effects):{}
    return {changes:{...compel,'system.portable':JSON.stringify(stored),...closeSchedule},operations:effectOperations(doc,portableSources(state.effects)),task,review:typeof review==='function'?()=>review({conditionName:effectDisplayName(value)}):review,details:effectDisplayName(value)+' · Magnitude '+preview.before+' → '+preview.after+' · '+source}
  }
  const receiptKey=key??crypto.randomUUID()
  await commitReceipt(doc,receiptKey,d.kind+' · '+(data.variable && d.id.endsWith('.z')?data.variable:d.label),prepare)
  const follow=receiptInfo(doc,receiptKey)?.task
  if(!key && follow)await postPrompt(doc,await stableId(doc.uuid+'/'+receiptKey+'/follow'),'effectTask',follow,globalThis.game.user.id)
}

export async function recover(doc,receiptId,validate) {
  requireOwner(doc)
  function prepare(){
    validate?.()
    const scope = currentScope(doc)
    const { state, limits } = scope
    const block = recoveryBlock(state.damage, limits.defeat, locked(doc, scope))
    if (block === 'locked') throw new Error('Recovery is locked.')
    if (block === 'threshold') throw new Error('Reduce Damage below the Defeat Threshold first.')
    const stored = JSON.parse(doc.system.portable)
    const target=storedState(doc,stored)
    target.defeated=false
    const changes = recoveryChanges(doc,state,stored)
    return {changes,details:'Defeated cleared'}
  }
  if(receiptId)await commitReceipt(doc,receiptId,'Recover',prepare)
  else await doc.update(prepare().changes)
}
