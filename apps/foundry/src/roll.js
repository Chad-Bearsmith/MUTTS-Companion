import {withPlayRead} from './play-read.js'
import {checkDeployment,combatFor} from './encounter.js'
import {trackedSelections} from './combat-recipients.js'
import {declareCompulsion,needsCompulsion} from '@mutts/core/library/compulsion'
import {deploying} from './combat-phases.js'
import {eventScope,reactionTargets,freezeTrigger} from './reaction-events.js'
import {eventTags,relevantEvent} from '@mutts/core/library/reactions'
import {reactionToken} from './scene-recipients.js'
import {removed} from './zone-position.js'
import {reactionFunding} from './reaction-preview.js'
import {ignoreRestrictions,ignoreSummary} from '@mutts/core/library/skill-availability'
import {availability} from './skill-controls.js'
import {definitions,tagInstance} from './tag-editor.js'
import {removalDeclaration} from './removal.js'
import {reference} from './exchange.ts'
import {skillRestriction} from '@mutts/core/library/passive-conditions'
import {untrainedValue,currentScope,defeatIssue,previewBoonCosts} from './play.js'
import {rollTargets} from './roll-targets.js'
import {selectionId} from './card-history.js'
import {snapshotUses} from './flaw-events.js'
import {activeEntry,rollTiming,tagChoices,ignorePenalty,tagId} from './declarations.js'
import {nextModes} from './critical.js'
import { downtimeDialog } from './downtime.js'
import {allowsStunt,damageDeclaration,stuntCost,stuntDialog,stuntIssue} from './stunting.js'
import {tagDisplayName} from '@mutts/core/domain/bound-name'
import {entryTags,tagChips,tagLabels} from './skill-tags.js'
import {snapshotIdentity} from './roll-identity.js'
import { fundingChoice, postPaidRoll } from './skill-debit.js'
import { canFund, preparePayment } from './payment.js'
import { fortuneReview, displayMode } from './fortune.js'
import { activeTurn, casterEncounter, casterCombats, awardKey, requireTurn } from './turns.js'
import { stableId } from './card-receipt.js'
import { el, field, button, choose, difficultyField, promptActions, sheetDialog, showDialog } from './controls.js'

import { checkCosts, setImprovement } from './play.js'
import { rollView } from './chat-card.js'
import { reverseDie, resolveRoll } from './dice.ts'

export async function evaluateSkillRoll(inputs) {
  const usedNextModes=inputs.usedNextModes??[]
  const validate=()=>{if(JSON.stringify(usedNextModes)!==JSON.stringify(nextModes(globalThis.fromUuidSync?.(inputs.roller)).ids))throw new Error('Next-roll modifiers changed. Review the roll again.')}
  validate()
  const roll = await new globalThis.Roll('1d100').evaluate()
  validate()
  const snapshot = {
    ...inputs, usedNextModes, die:roll.total, reverse:reverseDie(roll.total),
    ...resolveRoll(roll.total,inputs.total,inputs.mode),
    floor:inputs.total-inputs.base-inputs.modifiers.reduce((sum,m)=>sum+m.amount,0)-inputs.difficulty-inputs.stunt,
  }
  snapshot.flawUses=await snapshotUses(globalThis.fromUuidSync?.(inputs.roller),snapshot)
  return {roll,snapshot}
}

export async function markCritical(document,snapshot) {
  if(snapshot.critical && snapshot.skillId && document.isOwner && snapshot.improvement==='Unmarked'){
    const name=snapshot.skillName??(snapshot.skillId==='stamina'?'Stamina':snapshot.name)
    await setImprovement(document,{id:snapshot.skillId,name},'pending')
    snapshot.improvement='Marked'
  }
}

export function cardData(snapshot,speaker,roller) {
  snapshot.identity=snapshotIdentity(roller,speaker.alias)
  return {speaker,content:rollView(snapshot).outerHTML,flags:{mutts:{rolledSkill:snapshot.name,rollCard:snapshot,...(snapshot.declaredTargets?.length && {selectedRecipients:Object.fromEntries(snapshot.declaredTargets.map(k=>[k,true]))})}}}
}

export function rollUntrained(roller) {
  return rollDialog(roller.actor??roller,'Untrained Skill Roll',()=>untrainedValue(currentScope(roller).state.effects),true,roller)
}

export function rollDialog(...args) {
  return withPlayRead(() => buildRollDialog(...args))
}

function buildRollDialog(actor, name, inspectRaw, untrained = false, markTarget=actor, requestedTurn, roller=markTarget,recovery,deployment,initialTrigger,automatic=false,verifyOffer) {
  const omitted=new Set()
  const removals=removalDeclaration(roller,currentScope,preview)
  const {entry:initialEntry,profile}=inspectRaw('ordinary')
  function inspect(context,extra,damageId){
    const value=inspectRaw(context,extra,damageId,omitted,removals.ignored)
    if(!omitted.size)return value
    const full=inspectRaw(context).entry
    const delta=ignorePenalty(full,omitted,extra)
    return delta?{...value,total:value.total==null?null:value.total+delta,modifiers:[...value.modifiers,{name:'Ignore',amount:delta,sources:entryTags(full).filter(t=>t.category==='Restriction'&&omitted.has(t.id)).map(tagDisplayName)}]}:value
  }
  const dialog=sheetDialog(name,[roller.name,!untrained && profile?.fn && profile.fn+' Skill'].filter(Boolean).join(' · '))
  const form=el('form')
  dialog.append(form)
  const chips=el('div')
  if(initialEntry)form.append(chips)
  const fields=el('div');fields.className='prompt-fields';form.append(fields)
  const guidance=el('div')
  form.append(guidance)
  const stamina=profile?.fn==='Universal' && profile.skillId==='stamina'
  const offeredTurn=stamina && (requestedTurn??activeTurn(actor))
  const options=[['ordinary','Standard Skill Roll'],['other-target','Targeting Others']]
  const health=profile?.fn==='Universal' && profile.skillId==='health' || profile?.fn==='Independent'
  if(health && actor.type==='character' && !recovery && !deployment && actor.isOwner)options.push(['rest','Resting'])
  if(offeredTurn)options.unshift(['turn','Turn Action Points'])
  const task=untrained || profile?.fn==='Expertise'
  const context=!task && choose(fields,'Roll Context',options)
  if(health && context)context.onchange=()=>{
    if(context.value!=='rest')return
    try {downtimeDialog(actor,'rest');dialog.close()}
    catch(error){context.value='ordinary';globalThis.ui.notifications.error(error.message)}
  }
  const fixed=el('div')
  fixed.className='roll-value'
  fixed.hidden=true
  fixed.append(el('small','Roll Context'),el('b'))
  fields.append(fixed)
  const fortuneArea=el('div')
  fortuneArea.className='mutts-roll-context'
  form.append(fortuneArea)
  const difficulty = difficultyField(form)
  if(deployment)form.append(el('p','Deployment · 0 AP. Confirming this roll uses this Skill’s free Deployment use.'))
  const detail=el('details');detail.className='prompt-modifiers'
  detail.append(el('summary','Roll Modifiers'))
  const breakdown=el('div')
  breakdown.className='prompt-roll-breakdown'
  detail.append(breakdown)
  let temporary=[],selection
  let damage=damageDeclaration(initialEntry)
  let displayedChoices,displayedValues,rolling=false
  const choiceSignature=options=>JSON.stringify(options.map(t=>[t.id,tagDisplayName(t)]))
  const valueSignature=value=>JSON.stringify([value.base,value.total,value.modifiers,value.penalty,value.profile?.effects,value.profile?.selfTarget,value.profile?.tags,value.boons])
  const combat=allowsStunt(initialEntry)
  const damageArea=el('div')
  const rollContext=()=>['other-target','deferred'].includes(context?.value)?context.value:'ordinary'
  function damageChoices(){
    displayedChoices=choiceSignature(damage.options)
    damageArea.replaceChildren()
    if(initialEntry){
      const entry=inspect(rollContext(),temporary).entry
      const tags=entryTags({...entry,tags:[...entry.tags,...temporary]})
      const row=tagChips(entry.function,tags.map(tagDisplayName))
      tags.forEach((tag,i)=>{
        if(temporary.includes(tag))row.children[row.childElementCount-tags.length+i].classList.add('stunted')
      })
      chips.replaceChildren(row)
    }
    damageArea.hidden=damage.options.length<2
    if(damageArea.hidden)return
    const heading=el('div'), choices=el('div')
    heading.className='prompt-row'
    heading.append(el('h3','Choose Damage'),el('small','Select One Before Rolling'))
    choices.className='mutts-damage-choices'
    choices.setAttribute('role','group');choices.setAttribute('aria-label','Choose Damage')
    for(const tag of damage.options){
      const control=el('button',tagDisplayName(tag))
      if(temporary.some(t=>t.id===tag.id))control.append(el('small','Stunted'))
      control.type='button'
      control.setAttribute('aria-pressed',String(tag.id===damage.selected?.id))
      control.onclick=()=>{
        selection=tag.id;damage.selected=tag
        for(const b of choices.children)b.setAttribute('aria-pressed',String(b===control))
        reviewFortune();preview()
      }
      choices.append(control)
    }
    damageArea.append(heading,choices)
  }
  const timingArea=el('div'),choicesArea=el('div')
  form.append(timingArea,choicesArea)
  const compulsion=field(form,'Compulsion','')
  let timing,timingSignature
  function refreshTiming(entry){
    const relevant=entry?.tags.filter(t=>['unique.delay','restriction.delayed-n','restriction.cooldown-1','restriction.cooldown-2'].includes(tagId(t)))
    const signature=JSON.stringify(relevant??[])
    if(signature===timingSignature)return
    timingSignature=signature;timingArea.replaceChildren()
    timing=rollTiming(timingArea,entry,roller)
  }
  function declare(){
    if(!initialEntry)return
    const full=inspectRaw(rollContext()).entry
    const active=activeEntry(full,omitted,temporary)
    // Removing a temporary permission restores the corresponding printed Tags.
    for(const id of omitted)if(active.tags.some(t=>t.id===id) || !full.tags.some(t=>t.id===id))omitted.delete(id)
    const open=choicesArea.querySelector('details')?.open
    choicesArea.replaceChildren()
    tagChoices(choicesArea,full,omitted,()=>{
      undo=null
      damage=damageDeclaration(inspect(rollContext(),temporary).entry,temporary,selection)
      selection=damage.selected?.id;damageChoices();reviewFortune();preview()
    },temporary)
    if(open && choicesArea.firstChild)choicesArea.firstChild.open=true
  }
  declare()
  form.append(damageArea)
  damageChoices()
  const warning=el('div')
  warning.className='prompt-row availability-warning'
  let undo,edit
  function showStunts(){
    declare()
    if(edit)edit.textContent=temporary.length?'Edit Stunt Tags…':'Choose Stunt Tags…'
    damage=damageDeclaration(inspect(rollContext(),temporary).entry,temporary,selection)
    selection=damage.options.length>1?damage.selected?.id:undefined
    damageChoices();reviewFortune();preview()
  }
  if(combat){
    edit=button('Choose Stunt Tags…',()=>{
      const live=inspect(rollContext(),temporary).entry
      if(!allowsStunt(live))throw new Error('This Skill cannot be Stunted.')
      stuntDialog(live,temporary,tags=>{
        const {options,selected}=damageDeclaration(live,tags,selection)
        if(options.length && !selected)return null
        const total=inspect(rollContext(),tags,selected?.id).total
        return total==null?null:total+Number(difficulty.value)
      },tags=>{
        undo=null;temporary=tags;showStunts()
      },roller.name)
    })
    const row=el('div');row.className='prompt-row';row.append(el('h3','Skill Stunting'),edit)
    form.append(row)
  }
  form.append(warning)
  const mode = choose(fields,'Roll Mode',[['ordinary','Ordinary'],['advantage','Advantage'],['disadvantage','Disadvantage']])
  fields.classList.add('skill-roll-fields')
  let fortunes
  function reviewFortune(){
    fields.querySelector(".mode-summary")?.remove()
    fortuneArea.replaceChildren()
    fortunes=fortuneReview(roller,inspect(rollContext(),temporary,damage.selected?.id??null).profile??profile??{fn:'Untrained'},mode,null,removals.ignored)
    displayMode(mode,fortunes,fortuneArea)
  }
  reviewFortune()
  const rows=el('div');rows.className='prompt-summary';rows.setAttribute('aria-live','polite')
  const totalRow=el('div'),totalNumber=el('b')
  totalRow.className='pool prompt-total'
  totalRow.append(el('span','Adjusted Skill Total'),totalNumber)
  rows.append(totalRow)
  function values() {
    const value = inspect(rollContext(),temporary,damage.selected?.id??null)
    const penalty=temporary.length?stuntCost(value.entry,temporary)?.penalty:0
    const delta = Number(difficulty.value) - (penalty??NaN)
    const costs=value.profile?.costs??[]
    const boons=costs.some(c=>c.kind==='boon')?previewBoonCosts(currentScope(roller).state.effects,costs):[]
    return {...value,boons,penalty,contextTotal:value.total,total:value.total == null ? null : value.total+delta}
  }
  const issueText=el('small')
  issueText.setAttribute('role','status');rows.append(issueText)
  const declarations=rollTargets(roller,preview,deployment,initialEntry?.function,initialTrigger)
  const combined=value=>value.entry && {...value.entry,tags:[...value.entry.tags,...temporary]}
  const deferred=value=>timing.deferTargets?.(combined(value))
  function restrictions(value){
    const entry=combined(value)
    if(!entry?.tags.some(t=>['restriction.cooldown-1','restriction.cooldown-2','restriction.charges','reward.uses','unique.ignore'].includes(tagId(t))))return
    const scope=currentScope(roller)
    const {state,limits}=scope
    const status=availability(roller,entry,state)
    const suggested=declarations.suggested()
    let unmet=ignoreRestrictions(entry,state,()=>limits.defeat)
    if(suggested && entry.tags.some(t=>tagId(t)==='unique.ignore')){
      const offer=reactionFunding(roller,suggested,scope)?.skill ?? suggested
      const kept=new Set(offer.tags.map(t=>t.id))
      unmet=entry.tags.filter(t=>t.category==='Restriction' && !kept.has(t.id) && !status.blockers.includes(t))
    }
    return {...status,unmet:unmet.length,blockers:[...status.blockers,...unmet]}
  }
  function renderRestrictions(value,status){
    warning.replaceChildren()
    warning.hidden=!status?.blockers.length&&!undo
    if(warning.hidden)return
    const ignore=combined(value).tags.some(t=>tagId(t)==='unique.ignore')
    const label=undo?'Undo':!ignore?'Stunt Ignore':status.unmet?'Ignore Restrictions':status.depleted&&status.locked?'Ignore Both':status.locked?'Ignore Cooldown':'Ignore Charges'
    const info=undo?'Ignored for this roll':status.unmet?'Requires Ignore':[status.depleted?'Charges depleted':'',status.locked?'On cooldown until Round '+status.ready:''].filter(Boolean).join(' · ')
    const summary=undo?.summary??(ignore||allowsStunt(initialEntry)?ignoreSummary(initialEntry,status.blockers,ignore,!!temporary.length):'')
    const description=el('span')
    description.append(el('strong',info))
    if(summary)description.append(el('small',summary))
    warning.append(description)
    if(undo || ignore || allowsStunt(initialEntry))warning.append(button(label,()=>{
      if(undo){
        temporary=undo.tags
        omitted.clear()
        for(const id of undo.omitted)omitted.add(id)
        undo=null
      }else{
        undo={tags:temporary,omitted:[...omitted],summary}
        if(!ignore)temporary=[...temporary,tagInstance(definitions.find(t=>t.def.id==='unique.ignore'))]
        for(const t of status.blockers)omitted.add(t.id)
      }
      showStunts()
    }))
  }
  function declarationIssue(value,status=restrictions(value)){
    const entry=combined(value)
    const scope=currentScope(roller)
    const defeated=!health && defeatIssue(scope,entry,stamina)
    if(defeated)return defeated
    if(entry){
      const reason=skillRestriction(entry,scope.state,reference,()=>scope.limits.defeat)
      if(reason)return reason
    }
    const insufficient=value.boons.find(row=>row.issue)
    if(insufficient)return insufficient.issue
    if(status?.expended)return 'This Skill is expended.'
    if(status?.blockers.length)return 'Resolve the restrictions before rolling.'
    if(deployment && !value.profile?.deployment)return 'Include Deployment to use this Skill at the end of Deployment.'
    if(temporary.length || omitted.size)return stuntIssue(inspectRaw(rollContext()).entry,combined(value))
  }
  let removalSignature
  let manualContext=context?.value
  if(context)context.addEventListener('input',()=>{if(!context.disabled)manualContext=context.value})
  function preview() { return withPlayRead(renderPreview) }
  function renderPreview() {
    let value=values()
    refreshTiming(combined(value))
    guidance.replaceChildren()
    if(value.entry?.function==='Reaction'&&!declarations.triggerId()){
      const notes={
        'restriction.if-recipient-x':'Check that the specified condition was applied to the chosen target.',
        'restriction.if-initial-success':'Check the initial success of the trigger roll.',
        'restriction.if-initial-failure':'Check the initial failure of the trigger roll.',
      }
      for(const tag of combined(value).tags)if(notes[tagId(tag)])guidance.append(el('p',notes[tagId(tag)]))
    }
    const required=declarations.render(value.profile,deferred(value),timing.isDelayed?.(combined(value)),combined(value))
    const chooseCompulsion=!deferred(value) && value.profile?.effects?.some(needsCompulsion)
    compulsion.parentElement.hidden=!chooseCompulsion
    const changed=removals.render(value.profile,declarations.targets(),deferred(value))
    removalSignature=removals.signature()
    if(changed){reviewFortune();value=values()}
    if(context){
      const previous=context.value
      const option=context.querySelector('option[value="deferred"]')
      if(required==='deferred' && !option)context.add(new globalThis.Option('Deferred Targets','deferred'))
      if(required!=='deferred')option?.remove()
      context.disabled=Boolean(required)
      context.value=required??manualContext
      context.parentElement.hidden=!!required
      fields.classList.toggle('fixed-context',!!required)
      fixed.hidden=!required
      if(required)fixed.lastElementChild.textContent=required==='ordinary'?'Self':context.selectedOptions[0].text
      if(context.value!==previous){reviewFortune();value=values()}
    }
    rows.querySelectorAll('.boon-cost').forEach(node=>node.remove())
    for(const {name,before,after,issue} of value.boons){
      const row=el('div')
      row.className='pool boon-cost'
      row.append(el('span',name),el('b',before+' → '+(issue?'Insufficient':after)))
      rows.insertBefore(row,issueText)
    }
    displayedValues=valueSignature(value)
    const {base,total,contextTotal,modifiers,penalty}=value
    breakdown.replaceChildren()
    function line(label,amount,sources=[],modifier=false) {
      const row=el('div'),text=el('span',label)
      row.className='pool'
      for(const source of sources)text.append(el('small',source))
      row.append(text,el('b',modifier && amount>0 ? '+'+amount : amount??'—'))
      breakdown.append(row)
    }
    line('Base Skill Total',base)
    for(const m of modifiers)if(m.amount)line(m.name,m.amount,m.sources,true)
    const floor=contextTotal-base-modifiers.reduce((n,m)=>n+m.amount,0)
    if(base!=null && contextTotal!=null && floor)line('Universal Minimum',floor,[],true)
    if(Number(difficulty.value))line('Difficulty Modifier',Number(difficulty.value),[],true)
    if(temporary.length && (penalty==null || penalty))line('Skill Stunting Penalty',penalty==null?'—':-penalty)
    const waiting=damage.options.length>1 && !damage.selected
    const status=restrictions(value)
    renderRestrictions(value,status)
    const issue=declarationIssue(value,status)
    issueText.textContent=issue??'';issueText.hidden=!issue
    submit.disabled=rolling || chooseCompulsion&&!compulsion.value.trim() || declarations.missing() || removals.unavailable || waiting || Boolean(issue) || (temporary.length>0 && penalty==null)
    totalNumber.textContent=!waiting && Number.isSafeInteger(total)?total:'—'
  }
  form.oninput=preview
  const submit=el('button','Roll D100')
  submit.type='submit'
  async function rollReviewed() {
    const encounter=combatFor(roller)
    if(task && encounter?.round===1)throw new Error('Wait until Deployment ends.')
    if(task && encounter && !activeTurn(actor))throw new Error('Wait until your turn.')
    checkDeployment(roller)
    if(removed(roller))throw new Error('Deploy this Independent before rolling.')
    const value=values()
    const { total,base,modifiers,profile,entry,penalty } = value
    const issue=declarationIssue(value)
    if(issue)throw new Error(issue)
    const live=damageDeclaration(entry,temporary,selection)
    if(choiceSignature(live.options)!==displayedChoices || live.options.length && !live.selected){
      selection=undefined;damage=damageDeclaration(entry,temporary)
      damageChoices();reviewFortune();preview()
      throw new Error('Review the current Damage Tags before rolling.')
    }
    if(valueSignature(value)!==displayedValues){
      reviewFortune();preview()
      throw new Error('The Skill changed. Review its current modifiers, total and costs before rolling.')
    }
    if (!Number.isSafeInteger(total)) throw new Error('A Skill Total and whole-number difficulty are required.')
    const shown=entry && entryTags({...entry,tags:[...entry.tags.filter(t=>t.category!=='Damage'),...(live.selected?[live.selected]:[])]})
    const targetsDeferred=deferred(value)
    const declaration=declarations.read(profile,targetsDeferred,timing.isDelayed?.(combined(value)),combined(value))
    if(context && declaration && context.value!==(declaration.context??manualContext)){
      preview()
      throw new Error('The targets changed. Review the Roll Context before rolling.')
    }
    if(removals.render(profile,declarations.targets(),targetsDeferred) || removals.signature()!==removalSignature){
      reviewFortune();preview()
      throw new Error('The available conditions changed. Review your selections.')
    }
    const inputs = {
      ...timing(combined(value)),omittedTags:initialEntry && entryTags(initialEntry).filter(t=>omitted.has(t.id)).map(tagDisplayName),fortune:fortunes(),usedNextModes:fortunes.nextModes,roller:roller.uuid, name, base, total, modifiers, fn:'Untrained', tags:[], effects:[], ...profile,
      mode:fortunes.mode(), context:context?.selectedOptions?.[0].text ?? 'Ordinary',
      difficulty:difficulty.valueAsNumber, stunt:-penalty,
      ...(shown && {displayTags:shown.map(tagDisplayName)}),
      ...(temporary.length && {stuntTags:tagLabels({function:entry.function,tags:temporary.filter(t=>t.category!=='Damage' || t.id===live.selected?.id)})}),
      ...(live.selected && {declaredDamageId:live.selected.id,declaredDamage:tagDisplayName(live.selected),damageIndex:shown.indexOf(live.selected),stuntedDamage:temporary.some(t=>t.id===live.selected.id)}),
    }
    if(!targetsDeferred)inputs.effects=declareCompulsion(inputs.effects,compulsion.value)
    // A custom Damage Tag can have no catalog definition. The player has still
    // declared its type; price and validate its build through the existing rules.
    if(live.selected && !inputs.effects.some(effect=>effect.action==='damage')){
      inputs.effects=[...inputs.effects,{action:'damage',label:inputs.declaredDamage+' Damage',tagName:inputs.declaredDamage}]
    }
    if(temporary.length){
      const freeIds=new Set(temporary.map(tag=>'auto:'+entry.id+'/'+tag.id))
      const free=inputs.costs.find(c=>c.freeUse&&freeIds.has(c.counter))
      if(free)inputs.stuntFreeLimit=free.limit
      inputs.costs=inputs.costs.filter(c=>!(c.freeUse&&freeIds.has(c.counter)))
    }
    const turn=context?.value==='turn' && offeredTurn
    if(deployment)deployment.validate()
    const key=deployment?.claim ?? recovery?.key ?? (turn && awardKey(turn))
    const triggerEvent=await declarations.validateTrigger(declaration)
    const triggerId=declarations.triggerId()
    const id=key?await stableId(key+'/roll'):triggerId?await stableId(JSON.stringify([roller.uuid,entry.id,triggerId])):declaration?.targets.length?globalThis.foundry.utils.randomID():undefined
    if(deployment)inputs.deploymentCombat=deployment.combat.id
    if(triggerId)inputs.triggerMessage=triggerId
    if(task && (encounter || inputs.delay))inputs.eventTags=entry?eventTags(combined(value)):['other']
    if(task && encounter){
      inputs.taskRoll=true
      inputs.eventScope=eventScope(roller)
    }
    if(entry && ['Action','Reaction'].includes(entry.function)){
      inputs.eventTags=eventTags(combined(value),inputs.declaredDamage)
      inputs.eventScope=eventScope(roller)
    }
    if((health||stamina)&&!inputs.rest&&inputs.initiative===undefined){
      inputs.eventScope=eventScope(roller)
      inputs.eventTags=[health?'health':'stamina','other']
    }
    if(targetsDeferred)inputs.deferredTags=combined(value).tags.filter(t=>['Range','Unique','Restriction'].includes(t.category))
    if(declaration){
      inputs.declaredTargets=await Promise.all(declaration.targets.map(r=>selectionId({id},r.target)))
      inputs.combatMembers=trackedSelections(declaration.targets,inputs.declaredTargets)
      const zones=inputs.declaredTargets.filter((_,i)=>declaration.targets[i].environment)
      if(zones.length)inputs.environmentTargets=zones
    }
    if(triggerEvent && targetsDeferred)
      inputs.deferredTrigger=await freezeTrigger({id},relevantEvent(combined(value),triggerEvent))
    if(triggerEvent && declaration){
      // Translate between per-message selection hashes without publishing token UUIDs.
      const parent=globalThis.game.messages.get(triggerId)
      if(declaration.interpose){
        const replacement=reactionToken(roller,triggerEvent)
        if(!replacement||!inputs.eventTags.some(k=>['defend','oppose'].includes(k)))throw new Error('Review Interpose.')
        inputs.interpose=await selectionId(parent,replacement.uuid)
        inputs.interposeToken=replacement.uuid
      }
      if(declaration.role)inputs.reactionRole=declaration.role
      if(declaration.roleOptions)inputs.roleOptions=declaration.roleOptions
      inputs.linkTargets=await reactionTargets(parent,triggerEvent,roller,declaration.targets,inputs.declaredTargets,declaration.role)
    }
    if(inputs.effects.some(e=>e.action==='remove')){
      inputs.removals=await removals.snapshot(id,declaration?.targets??[],inputs.declaredTargets)
    }
    if(recovery){
      recovery.validate()
      if(globalThis.game.messages.has(id))throw new Error('Health has already been rolled for this turn.')
    }
    if(turn){
      requireTurn(turn)
      if(actor.getFlag('mutts','appliedCards')?.[awardKey(turn)] || globalThis.game.messages.has(id))throw new Error('Stamina has already been rolled for this turn.')
    }
    const combats=turn || recovery ? [] : deployment ? [deployment.combat] : casterCombats(roller.uuid)
    const round=casterEncounter(combats)?.round
    if(!deployment && deploying(roller) && (['Action','Reaction','Expertise'].includes(inputs.fn)||stamina))
      throw new Error('Wait until Deployment ends.')
    if(round)inputs.useRound=round
    await preparePayment(inputs,combats)
    if(!canFund(roller,inputs))throw new Error('Insufficient Action Points or free uses for this Skill.')
    checkCosts(roller,inputs.costs,inputs.skillId)
    if(inputs.payment || inputs.costs.length){
      inputs.funding=await fundingChoice(roller,inputs,automatic)
      if(!inputs.funding)return
      if(triggerId)await declarations.validateTrigger(declaration)
      checkCosts(roller,inputs.costs,inputs.skillId)
    }
    // Funding may have opened a second prompt while conditions changed.
    if(value.boons.length && valueSignature(values())!==displayedValues)
      throw new Error('The Skill or Boon cost changed. Review the current values before rolling.')
    const blocked=declarationIssue(value)
    if(blocked)throw new Error(blocked)
    inputs.sceneRevision=(roller.actor??roller).getFlag('mutts','cleanupRevision')??'initial'
    if(!dialog.open&&!automatic)return
    if(combatFor(roller)!==encounter || removed(roller) || task && encounter && !activeTurn(actor) ||
        (inputs.eventScope && inputs.eventScope!==eventScope(roller)))
      throw new Error('Combat participation changed. Review the roll.')
    checkDeployment(roller)
    if(declaration){
      const current=declarations.read(profile,targetsDeferred,timing.isDelayed?.(combined(value)),combined(value))
      if(JSON.stringify(current)!==JSON.stringify(declaration))
        throw new Error('The targets changed. Review the roll.')
    }
    if(verifyOffer)await verifyOffer()
    if(!dialog.open&&!automatic)return
    const {roll,snapshot} = await evaluateSkillRoll(inputs)
    if(encounter)snapshot.encounterId=encounter.id
    else snapshot.previousEncounter=(roller.actor??roller).getFlag('mutts','combatEntry')?.id??null
    if(stamina && encounter && (turn || (!offeredTurn && !activeTurn(actor)))){
      snapshot.apRecipient=actor.uuid
      snapshot.staminaEligible=true
    }else if(stamina)snapshot.skipAP=true
    if(snapshot.critical && !recovery && !snapshot.apRecipient)snapshot.criticalChoiceRequired=true
    if(snapshot.costs?.length)snapshot.costRecipient=roller.uuid
    const speaker=globalThis.ChatMessage.getSpeaker({actor,...(roller.documentName==='Item' && {alias:roller.name})})
    if(turn||recovery||deployment){
      const combatant=turn?requireTurn(turn):(deployment??recovery).validate()
      if(turn)snapshot.apTurn=turn
      if(recovery)snapshot.healthTurn={...recovery.turn,doc:roller.uuid,key:recovery.key}
      const data=await roll.toMessage({...cardData(snapshot,speaker,roller),_id:id},{create:false,...(combatant?.hidden && {messageMode:'gm'})})
      const message=await postPaidRoll(roller,snapshot,id,data)
      if(message && snapshot.critical && snapshot.improvement==='Unmarked'){
        await markCritical(markTarget,snapshot)
        await message.update({'flags.mutts.rollCard.improvement':snapshot.improvement,content:rollView(snapshot).outerHTML})
      }
    }else{
      if(!untrained)await markCritical(markTarget,snapshot)
      const data=cardData(snapshot,speaker,roller)
      if(id || snapshot.funding || targetsDeferred && snapshot.effects?.length){
        const prepared=await roll.toMessage(data,{create:false})
        await postPaidRoll(roller,snapshot,id??globalThis.foundry.utils.randomID(),prepared)
      }else await roll.toMessage(data)
    }
    dialog.close()
  }
  preview()
  form.append(detail,rows)
  form.append(declarations.triggerArea,declarations.area,removals.area,promptActions(dialog,submit))
  form.onsubmit=async event=>{
    event.preventDefault()
    if(submit.disabled || rolling || !form.reportValidity())return
    rolling=true;submit.disabled=true;dialog.dataset.committing='true'
    const fields=[...form.children].filter(node=>node.tagName!=='FOOTER' && !node.inert)
    for(const field of fields)field.inert=true
    try {await rollReviewed()}
    catch(error){globalThis.ui.notifications.error(error.message)}
    finally {
      rolling=false;delete dialog.dataset.committing
      for(const field of fields)field.inert=false
      if(dialog.open)preview()
    }
  }
  if(automatic&&initialTrigger){
    // Use the same target expansion, costs, stale checks and stable card ID
    // as a manual roll. Leave choices which require a ruling with the GM.
    return declarations.ready.then(async()=>{
      if(declarations.triggerId()!==initialTrigger)throw new Error('Review the trigger event.')
      preview()
      if(submit.disabled||!form.checkValidity()){
        const scope=currentScope(roller)
        const entry=inspectRaw(rollContext()).entry
        if(defeatIssue(scope,entry)||skillRestriction(entry,scope.state,reference,()=>scope.limits.defeat))return
        dialog.querySelector('.heading button')?.remove()
        dialog.querySelector('footer.actions button:not(.primary)')?.remove()
        dialog.addEventListener('cancel',event=>event.preventDefault())
        return showDialog(dialog)
      }
      await rollReviewed()
    })
  }
  if(initialEntry && ['Action','Reaction'].includes(initialEntry.function)){
    const hooks=globalThis.Hooks
    const listener=hooks?.on?.('targetToken',user=>{
      if(user===globalThis.game.user && !rolling && dialog.open)preview()
    })
    if(listener!=null)dialog.addEventListener('close',()=>hooks.off('targetToken',listener),{once:true})
  }
  return showDialog(dialog)
}
