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

export function cardData(snapshot,speaker) {
  return {speaker,content:rollView(snapshot).outerHTML,flags:{mutts:{rolledSkill:snapshot.name,rollCard:snapshot}}}
}

export function rollDialog(actor, name, inspect, untrained = false, markTarget=actor) {
  const dialog = sheetDialog(untrained ? name : 'Roll '+name)
  const form=el('form')
  dialog.append(form)
  const context = !untrained && choose(form,'Context',[['ordinary','Ordinary'],['other-target','Targeting Others']])
  const difficulty = field(form,'Difficulty Modifier',0,'number')
  difficulty.removeAttribute('min')
  const combat = ['Action','Reaction'].includes(inspect('ordinary').profile?.fn)
  const stunt = combat && field(form,'Skill Stunting Penalty',0,'number')
  const mode = choose(form,'Roll Mode',[['ordinary','Ordinary'],['advantage','Advantage'],['disadvantage','Disadvantage']])
  const detail=el('details'),summary=el('summary','Adjusted Skill Total'),figure=el('b'),rows=el('div')
  summary.className='pool'
  summary.title='Modifier Breakdown'
  summary.append(figure);detail.append(summary,rows)
  function values() {
    const value = inspect(context?.value ?? 'ordinary')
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
      name, base, total, modifiers, fn:'Untrained', tags:[], effects:[], ...profile,
      mode:mode.value, context:context?.selectedOptions?.[0].text ?? 'Ordinary',
      difficulty:difficulty.valueAsNumber, stunt:stunt ? -stunt.valueAsNumber : 0,
    }
    const {roll,snapshot} = await evaluateSkillRoll(inputs)
    if(!untrained && snapshot.fn==='Universal' && snapshot.skillId==='stamina')snapshot.apRecipient=actor.uuid
    if(!untrained)await markCritical(markTarget,snapshot)
    await roll.toMessage(cardData(snapshot,globalThis.ChatMessage.getSpeaker({actor})))
    dialog.close()
  })
  submit.className = 'primary'
  const actions=el('div')
  actions.className='actions'
  actions.append(submit);form.append(detail,actions)
  form.onsubmit=event=>{event.preventDefault();submit.click()}
  showDialog(dialog)
}
