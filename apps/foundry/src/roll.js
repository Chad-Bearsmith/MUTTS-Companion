import {snapshotIdentity} from './roll-identity.js'
import { preparePayment, postDeploymentRoll } from './payment.js'
import { fortuneReview } from './fortune.js'
import { activeTurn, casterCombats, awardKey, requireTurn } from './turns.js'
import { stableId } from './card-receipt.js'
import { el, button, choose, field, sheetDialog, showDialog } from './controls.js'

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
  const dialog = sheetDialog(untrained ? name : 'Roll '+name)
  const form=el('form')
  dialog.append(form)
  const profile=untrained?null:inspect('ordinary').profile
  const stamina=profile?.fn==='Universal' && profile.skillId==='stamina'
  const offeredTurn=stamina && (requestedTurn??activeTurn(actor))
  const options=[['ordinary','Ordinary'],['other-target','Targeting Others']]
  if(offeredTurn)options.unshift(['turn','Turn Action Points'])
  const context=!untrained && choose(form,'Context',options)
  if(deployment)form.append(el('p','Deployment · 0 AP. Confirming this roll uses this Skill’s free Deployment use.'))
  const difficulty = field(form,'Difficulty Modifier',0,'number')
  difficulty.removeAttribute('min')
  const combat = ['Action','Reaction'].includes(inspect('ordinary').profile?.fn)
  const stunt = combat && field(form,'Skill Stunting Penalty',0,'number')
  const mode = choose(form,'Roll Mode',[['ordinary','Ordinary'],['advantage','Advantage'],['disadvantage','Disadvantage']])
  const fortunes=fortuneReview(roller,profile??{fn:'Untrained'},mode,form)
  const detail=el('details'),summary=el('summary','Adjusted Skill Total'),figure=el('b'),rows=el('div')
  summary.className='pool'
  summary.title='Modifier Breakdown'
  summary.append(figure);detail.append(summary,rows)
  function values() {
    const value = inspect(context?.value==='other-target'?'other-target':'ordinary')
    const delta = Number(difficulty.value) - Number(stunt?.value || 0)
    return {...value,contextTotal:value.total,total:value.total == null ? null : value.total+delta}
  }
  function preview() {
    const {base,total,contextTotal,modifiers}=values()
    figure.textContent=Number.isSafeInteger(total)?total:'—'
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
    line('Difficulty Modifier',Number(difficulty.value))
    if(stunt)line('Skill Stunting Penalty',-Number(stunt.value))
  }
  form.oninput=preview
  preview()
  const submit = button('Roll D100',async () => {
    if(!form.reportValidity())return
    const { total,base,modifiers,profile } = values()
    if (stunt && (!stunt.validity.valid || !Number.isSafeInteger(stunt.valueAsNumber))) throw new Error('Enter a whole, non-negative penalty.')
    if (!Number.isSafeInteger(total)) throw new Error('A Skill Total and whole-number difficulty are required.')
    const inputs = {
      fortune:fortunes(),roller:roller.uuid, name, base, total, modifiers, fn:'Untrained', tags:[], effects:[], ...profile,
      mode:mode.value, context:context?.selectedOptions?.[0].text ?? 'Ordinary',
      difficulty:difficulty.valueAsNumber, stunt:stunt ? -stunt.valueAsNumber : 0,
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
  submit.className = 'primary'
  const actions=el('div')
  actions.className='actions'
  actions.append(submit);form.append(detail,actions)
  form.onsubmit=event=>{event.preventDefault();submit.click()}
  showDialog(dialog)
}
