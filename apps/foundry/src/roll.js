import { el, button, choose, field, sheetDialog } from './controls.js'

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

export function cardData(snapshot,speaker) {
  return {speaker,content:rollView(snapshot).outerHTML,flags:{mutts:{rolledSkill:snapshot.name,rollCard:snapshot}}}
}

export function rollDialog(actor, name, inspect, untrained = false) {
  const dialog = sheetDialog(untrained ? name : 'Roll '+name)
  const context = !untrained && choose(dialog,'Context',[['ordinary','Ordinary'],['other-target','Targeting others']])
  if (untrained) dialog.append(el('p','Skill Total 25'))
  const difficulty = field(dialog,'Difficulty Modifier',0,'number')
  difficulty.removeAttribute('min')
  const combat = ['Action','Reaction'].includes(inspect('ordinary').profile?.fn)
  const stunt = combat && field(dialog,'Skill Stunting penalty (positive amount)',0,'number')
  const mode = choose(dialog,'Roll mode',[['ordinary','Ordinary'],['advantage','Advantage'],['disadvantage','Disadvantage']])
  const preview = el('p')
  preview.className = 'breakdown'
  function values() {
    const value = inspect(context?.value ?? 'ordinary')
    const delta = difficulty.valueAsNumber
    const total = value.total === null ? null : value.total + delta - (stunt ? stunt.valueAsNumber : 0)
    const lines = value.modifiers.map(m => m.name + ' ' + m.amount + ' (' + m.sources.join(', ') + ')')
    return { ...value,total, summary: ['Base ' + (value.base ?? '—'), ...lines, 'Difficulty ' + (Number.isFinite(delta) ? delta : '—'), ...(stunt?.valueAsNumber ? ['Skill Stunting −'+stunt.valueAsNumber] : []), 'Adjusted ' + (Number.isSafeInteger(total) ? total : '—')].join(' · ') }
  }
  dialog.oninput = () => { preview.textContent = values().summary }
  dialog.oninput()
  const submit = button('Roll d100',async () => {
    const { total,base,modifiers,profile } = values()
    if (stunt && (!stunt.validity.valid || !Number.isSafeInteger(stunt.valueAsNumber))) throw new Error('Enter a whole, non-negative penalty.')
    if (!Number.isSafeInteger(total)) throw new Error('A Skill Total and whole-number difficulty are required.')
    const inputs = {
      name, base, total, modifiers, fn:'Untrained', tags:[], effects:[], ...profile,
      mode:mode.value, context:context?.selectedOptions?.[0].text ?? 'Ordinary',
      difficulty:difficulty.valueAsNumber, stunt:stunt ? -stunt.valueAsNumber : 0,
    }
    const {roll,snapshot} = await evaluateSkillRoll(inputs)
    await roll.toMessage(cardData(snapshot,globalThis.ChatMessage.getSpeaker({actor})))
    dialog.close()
  })
  submit.className = 'primary'
  dialog.append(preview,submit)
  document.body.append(dialog)
  dialog.onclose = () => dialog.remove()
  dialog.showModal()
}
