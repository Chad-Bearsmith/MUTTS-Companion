import {allowsStunt,stuntCost,stuntDialog} from './stunting.js'
import {tagDisplayName} from '@mutts/core/domain/bound-name'
import {tagChips,tagLabels} from './skill-tags.js'
import {snapshotIdentity} from './roll-identity.js'
import { preparePayment, postDeploymentRoll } from './payment.js'
import { fortuneReview } from './fortune.js'
import { activeTurn, casterCombats, awardKey, requireTurn } from './turns.js'
import { stableId } from './card-receipt.js'
import { el, button, choose, field, promptActions, sheetDialog, showDialog } from './controls.js'

import { setImprovement } from './play.js'
import { rollView } from './chat-card.js'
import { reverseDie, resolveRoll } from './dice.ts'

export async function evaluateSkillRoll(inputs) {
  const roll = await new globalThis.Roll('1d100').evaluate()
  const snapshot = {
    ...inputs, die:roll.total, reverse:reverseDie(roll.total),
    ...resolveRoll(roll.total,inputs.total,inputs.mode),
    floor:inputs.total-inputs.base-inputs.modifiers.reduce((sum,m)=>sum+m.amount,0)-inputs.difficulty-inputs.stunt,
  }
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
  return {speaker,content:rollView(snapshot).outerHTML,flags:{mutts:{rolledSkill:snapshot.name,rollCard:snapshot}}}
}

export function rollDialog(actor, name, inspect, untrained = false, markTarget=actor, requestedTurn, roller=markTarget,recovery,deployment) {
  const {entry:initialEntry,profile}=inspect('ordinary')
  const dialog=sheetDialog(name,[roller.name,profile?.fn && profile.fn+' Skill'].filter(Boolean).join(' · '))
  const form=el('form')
  dialog.append(form)
  if(initialEntry)form.append(tagChips(initialEntry.function,tagLabels(initialEntry)))
  const fields=el('div');fields.className='prompt-fields';form.append(fields)
  const stamina=profile?.fn==='Universal' && profile.skillId==='stamina'
  const offeredTurn=stamina && (requestedTurn??activeTurn(actor))
  const options=[['ordinary','Ordinary'],['other-target','Targeting Others']]
  if(offeredTurn)options.unshift(['turn','Turn Action Points'])
  const context=!untrained && choose(fields,'Context',options)
  if(deployment)form.append(el('p','Deployment · 0 AP. Confirming this roll uses this Skill’s free Deployment use.'))
  const detail=el('details');detail.className='prompt-modifiers'
  detail.append(el('summary','Roll Modifiers'))
  const difficulty = field(detail,'Difficulty Modifier',0,'number')
  difficulty.removeAttribute('min')
  let temporary=[],damageId=''
  const combat=allowsStunt(initialEntry)
  const stuntLabels=el('div'),damageArea=el('div'),fortuneArea=el('div')
  const rollContext=()=>context?.value==='other-target'?'other-target':'ordinary'
  if(combat){
    const edit=button('Choose Stunt Tags…',()=>{
      const live=inspect(rollContext()).entry
      if(!allowsStunt(live))throw new Error('This Skill cannot be Stunted.')
      stuntDialog(live,temporary,tags=>{
        const total=inspect(rollContext(),tags).total
        return total==null?null:total+Number(difficulty.value)
      },tags=>{
        temporary=tags
        edit.textContent=tags.length?'Edit Stunt Tags…':'Choose Stunt Tags…'
        stuntLabels.replaceChildren(tagChips(null,tagLabels({function:live.function,tags})));stuntLabels.hidden=!tags.length
        damageArea.replaceChildren();damageId=''
        const damage=[...live.tags,...tags].filter(t=>t.category==='Damage')
        if(tags.length && damage.length>1){
          const choice=choose(damageArea,'Damage Tag for This Roll',[['','Choose a Damage Tag'],...damage.map(t=>[t.id,tagDisplayName(t)])])
          choice.required=true
          choice.onchange=()=>{damageId=choice.value;reviewFortune();preview()}
        }
        reviewFortune();preview()
      },roller.name)
    })
    const row=el('div');row.className='prompt-row';row.append(el('h3','Skill Stunting'),edit)
    stuntLabels.hidden=true;stuntLabels.className='prompt-stunt-tags';form.append(row,stuntLabels,damageArea)
  }
  const mode = choose(fields,'Roll Mode',[['ordinary','Ordinary'],['advantage','Advantage'],['disadvantage','Disadvantage']])
  form.append(fortuneArea)
  let fortunes,manualMode=false
  mode.onchange=()=>{manualMode=true}
  function reviewFortune(){
    const previous=mode.value
    fortuneArea.replaceChildren()
    fortunes=fortuneReview(roller,inspect(rollContext(),temporary,damageId).profile??profile??{fn:'Untrained'},mode,fortuneArea)
    if(manualMode)mode.value=previous
  }
  reviewFortune()
  const rows=el('div');rows.className='prompt-summary';rows.setAttribute('aria-live','polite')
  function values() {
    const value = inspect(rollContext(),temporary,damageId)
    const penalty=temporary.length?stuntCost(value.entry,temporary)?.penalty:0
    const delta = Number(difficulty.value) - (penalty??NaN)
    return {...value,penalty,contextTotal:value.total,total:value.total == null ? null : value.total+delta}
  }
  function preview() {
    const {base,total,contextTotal,modifiers,penalty}=values()
    rows.replaceChildren()
    function line(label,amount,sources) {
      const row=el('div'),text=el('span',label)
      row.className='pool'
      if(sources?.length)text.append(el('small',' · '+sources.join(', ')))
      row.append(text,el('b',amount??'—'));rows.append(row)
    }
    line('Base Skill Total',base)
    for(const m of modifiers)line(m.name,m.amount,m.sources)
    const floor=contextTotal-base-modifiers.reduce((n,m)=>n+m.amount,0)
    if(base!=null && floor)line('Universal Minimum',floor)
    if(Number(difficulty.value))line('Difficulty Modifier',Number(difficulty.value))
    if(combat)line('Skill Stunting Penalty',penalty==null?'—':-penalty)
    line('Adjusted Skill Total',Number.isSafeInteger(total)?total:'—')
    rows.lastChild.classList.add('prompt-total')
  }
  form.oninput=preview
  preview()
  const submit = button('Roll D100',async () => {
    if(!form.reportValidity())return
    const { total,base,modifiers,profile,entry,penalty } = values()
    const damage=temporary.length?[...entry.tags,...temporary].filter(t=>t.category==='Damage'):[]
    if((damageId && !damage.some(t=>t.id===damageId)) || (damage.length>1 && !damageId))throw new Error('Review the Damage Tag for this roll in Skill Stunting.')
    if (!Number.isSafeInteger(total)) throw new Error('A Skill Total and whole-number difficulty are required.')
    const inputs = {
      fortune:fortunes(),roller:roller.uuid, name, base, total, modifiers, fn:'Untrained', tags:[], effects:[], ...profile,
      mode:mode.value, context:context?.selectedOptions?.[0].text ?? 'Ordinary',
      difficulty:difficulty.valueAsNumber, stunt:-penalty,
      ...(temporary.length && {displayTags:tagLabels(entry),stuntTags:tagLabels({function:entry.function,tags:temporary}),
        declaredDamage:damageId && tagDisplayName([...entry.tags,...temporary].find(t=>t.id===damageId))}),
    }
    if(temporary.length){
      const freeIds=new Set(temporary.map(tag=>'auto:'+entry.id+'/'+tag.id))
      inputs.stuntFreeUse=inputs.costs.some(c=>c.freeUse&&freeIds.has(c.counter))
      inputs.costs=inputs.costs.filter(c=>!(c.freeUse&&freeIds.has(c.counter)))
    }
    const turn=context?.value==='turn' && offeredTurn
    if(deployment)deployment.validate()
    const key=deployment?.claim ?? recovery?.key ?? (turn && awardKey(turn))
    const id=key && await stableId(key+'/roll')
    if(recovery){
      recovery.validate()
      if(globalThis.game.messages.has(id))throw new Error('Health has already been rolled for this turn.')
    }
    if(turn){
      requireTurn(turn)
      if(actor.getFlag('mutts','appliedCards')?.[awardKey(turn)] || globalThis.game.messages.has(id))throw new Error('Stamina has already been rolled for this turn.')
    }
    const {roll,snapshot} = await evaluateSkillRoll(inputs)
    if(stamina && (turn || (!offeredTurn && !activeTurn(actor))))snapshot.apRecipient=actor.uuid
    else if(stamina)snapshot.skipAP=true
    const combats=turn || recovery || untrained ? [] : deployment ? [deployment.combat] : casterCombats(roller.uuid)
    await preparePayment(snapshot,combats)
    if(snapshot.costs?.length)snapshot.costRecipient=markTarget.uuid
    const speaker=globalThis.ChatMessage.getSpeaker({actor,...(roller.documentName==='Item' && {alias:roller.name})})
    if(turn||recovery||deployment){
      const combatant=turn?requireTurn(turn):(deployment??recovery).validate()
      if(turn)snapshot.apTurn=turn
      if(recovery)snapshot.healthTurn={...recovery.turn,doc:roller.uuid,key:recovery.key}
      const data=await roll.toMessage({...cardData(snapshot,speaker,roller),_id:id},{create:false,...(combatant?.hidden && {messageMode:'gm'})})
      const message=deployment?await postDeploymentRoll(roller,snapshot,id,data,deployment.combat.id):await globalThis.ChatMessage.create({...data,_id:id},{keepId:true})
      if(message && snapshot.critical && snapshot.improvement==='Unmarked'){
        await markCritical(markTarget,snapshot)
        await message.update({'flags.mutts.rollCard.improvement':snapshot.improvement,content:rollView(snapshot).outerHTML})
      }
    }else{
      if(!untrained)await markCritical(markTarget,snapshot)
      await roll.toMessage(cardData(snapshot,speaker,roller))
    }
    dialog.close()
  })
  form.append(detail,rows,promptActions(dialog,submit))
  form.onsubmit=event=>{event.preventDefault();submit.click()}
  showDialog(dialog)
}
