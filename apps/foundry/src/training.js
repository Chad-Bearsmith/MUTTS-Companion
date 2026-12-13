import { trainingActivities, improvementResult } from '@mutts/core/library/training'
import { syncAutomaticPlay } from '@mutts/core/library/automatic-play'
import { applyAwards, trainingOptions } from './progression.js'
import { appendSkillUpdates, effectOperations, documentUpdate } from './cleanup.js'
import { actorSource, reference, catalog } from './exchange.ts'
import { actorBackup } from './play.js'
import { stableId } from './card-history.js'
import { button, choose, el, sheetDialog, showDialog } from './controls.js'

// Skill Advancement → Extended Downtime. Each payment, award and chat receipt
// commits together. A second client reviewing the same revision uses the same ID.
async function train(actor, original, key, revision) {
  const verify = () => {
    if (!actor.isOwner || actor.type !== 'character' || actor.getFlag('mutts','trainingRevision') !== revision ||
        JSON.stringify(actorBackup(actor).characters[0]) !== original)
      throw new Error('The sheet changed. Reopen Training to review the new cost.')
  }
  verify()
  const next = JSON.parse(original)
  const row = trainingOptions(next.sheet,next.play,true).find(r => r.key === key)
  if (!row || row.problem || !row.price || row.price > (next.play.wealth ?? 0)) throw new Error('Check the Skill and available Wealth.')
  const id = await stableId(actor.uuid + '/training/' + (revision ?? 'first'))
  const roll = await new globalThis.Roll('1d100').evaluate()
  const result = {...row,...improvementResult(roll.total,row.target)}
  next.play.wealth -= row.price
  applyAwards([result])
  next.play = syncAutomaticPlay(next.play,next.sheet,reference,[],catalog)
  const source = actorSource(next)
  const ops = [documentUpdate(actor,{'system.portable':source.system.portable,'flags.mutts.trainingRevision':id}),
    ...effectOperations(actor,next.play.root.effects)]
  appendSkillUpdates(ops,actor,source)
  const n = trainingActivities(row.before)
  const description = result.outcome+' · D100 '+roll.total+' against '+row.target+' · BP '+row.before+' → '+(row.before+result.bp)+
    ' · '+row.price+'¤ paid · '+n+(n===1?' activity':' activities')
  const card = el('article')
  card.className = 'mutts-chat training-receipt'
  card.append(el('small','Extended Downtime'),el('h3',row.label+' · +'+result.bp+' BP'),el('p',description))
  ops.push({action:'create',documentName:'ChatMessage',keepId:true,data:[{_id:id,speaker:globalThis.ChatMessage.getSpeaker({actor}),
    rolls:[roll.toJSON()],content:card.outerHTML}]})
  verify()
  await globalThis.foundry.documents.modifyBatch(ops)
  return {description,title:row.label+' · +'+result.bp+' BP'}
}

export function trainingDialog(actor) {
  if (!actor.isOwner || actor.type !== 'character') return
  const dialog = sheetDialog('Train Skill',actor.name+' · Extended Downtime')
  const history = el('div'), content = el('div')
  dialog.append(content)
  function draw(key) {
    const revision = actor.getFlag('mutts','trainingRevision')
    const current = actorBackup(actor).characters[0]
    const original = JSON.stringify(current)
    const balance = current.play.wealth ?? 0
    const rows = trainingOptions(current.sheet,current.play,true).filter(r => !r.problem && r.price)
    content.replaceChildren()
    if (!rows.length) { content.append(el('p','Check Build Points and Tag costs before Training.')); return }
    const select = choose(content,'Skill',rows.map(r => [r.key,r.label]))
    if (rows.some(r => r.key === key)) select.value = key
    const stats = el('div'), price = el('div'), actions = el('footer')
    stats.className = 'training-stats'
    price.className = 'pool'
    actions.className = 'actions'
    const pay = button('Pay & Roll Improvement',async () => {
      const selected = select.value
      select.disabled = true
      try {
        const result = await train(actor,original,selected,revision)
        const receipt = el('details')
        receipt.open = true
        receipt.append(el('summary',result.title),el('p',result.description))
        for (const entry of history.children) entry.open = false
        history.prepend(receipt)
        draw(selected)
      } finally { select.disabled = false }
    })
    pay.className = 'primary'
    actions.append(button('Done',() => dialog.close()),pay)
    content.append(stats,price,el('p','Costs update after each Improvement. Session marks stay unchanged.'),history,actions)
    select.onchange = () => {
      const row = rows.find(r => r.key === select.value)
      stats.replaceChildren()
      for (const [label,value] of [['Build Points',row.before],['Skill Total',row.target],['Activities',trainingActivities(row.before)]]) {
        const cell = el('div')
        cell.append(el('small',label),el('strong',value))
        stats.append(cell)
      }
      price.replaceChildren(el('span','Training Cost · Wealth '+balance+' → '+(balance-row.price)),el('strong',row.price+'¤'))
      pay.disabled = row.price > balance
    }
    select.onchange()
  }
  draw()
  return showDialog(dialog)
}
