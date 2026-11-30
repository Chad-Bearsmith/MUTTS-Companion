import { el, button, choose, field, sheetDialog } from './controls.js'

import { resolveRoll } from './dice.ts'

export function rollDialog(actor, name, inspect, untrained = false) {
  const dialog = sheetDialog(untrained ? name : 'Roll '+name)
  const context = !untrained && choose(dialog,'Context',[['ordinary','Ordinary'],['other-target','Targeting others'],['initiative','Initiative']])
  if (untrained) dialog.append(el('p','Skill Total 25'))
  const difficulty = field(dialog,'Difficulty Modifier',0,'number')
  difficulty.removeAttribute('min')
  const mode = choose(dialog,'Roll mode',[['ordinary','Ordinary'],['advantage','Advantage'],['disadvantage','Disadvantage']])
  const preview = el('p')
  preview.className = 'breakdown'
  function values() {
    const value = inspect(context?.value ?? 'ordinary')
    const delta = difficulty.valueAsNumber
    const total = value.total === null ? null : value.total + delta
    const lines = value.modifiers.map(m => m.name + ' ' + m.amount + ' (' + m.sources.join(', ') + ')')
    return { total, summary: ['Base ' + (value.base ?? '—'), ...lines, 'Difficulty ' + (Number.isFinite(delta) ? delta : '—'), 'Adjusted ' + (Number.isSafeInteger(total) ? total : '—')].join(' · ') }
  }
  dialog.oninput = () => { preview.textContent = values().summary }
  dialog.oninput()
  const submit = button('Roll d100',async () => {
    const { total, summary } = values()
    if (!Number.isSafeInteger(total)) throw new Error('A Skill Total and whole-number difficulty are required.')
    const roll = await new globalThis.Roll('1d100').evaluate()
    const { used, critical, degrees } = resolveRoll(roll.total,total,mode.value)
    const outcome = degrees < 0 ? 'Failure' : 'Success'
    const card = el('article')
    card.append(el('h3',name),el('strong',(critical ? 'Critical ' : '') + outcome),
      el('p',`d100 ${roll.total} · ${mode.selectedOptions[0].text} · Result ${used}`),
      el('p',Math.abs(degrees) + ' Degrees of ' + outcome),el('small',summary))
    await roll.toMessage({ speaker: globalThis.ChatMessage.getSpeaker({actor}), content: card.outerHTML, flags:{mutts:{rolledSkill:name}} })
    dialog.close()
  })
  submit.className = 'primary'
  dialog.append(preview,submit)
  document.body.append(dialog)
  dialog.onclose = () => dialog.remove()
  dialog.showModal()
}
