import {withPlayRead} from './play-read.js'
import {needsDeployment} from './encounter.js'
import { counters, reviewCompel } from './compel.js'
import {finishReactionWindow} from './responses.js'
// Combat Rules · Deployment, start/end of turn, Action Point Threshold.
// Review the outgoing combatant before allowing the native tracker to move.
import { activationPrompt, placementOf } from './activation.js'
import { alreadyActed, phaseAt } from './combat-phases.js'
import { button, el, sheetDialog } from './controls.js'
import { currentScope, storedState } from './play.js'
import { documentUpdate } from './cleanup.js'
import { disableReductions, entities, prepareEffectTask } from './effect-actions.js'
import { autonomousGrant } from './autonomous.js'
import { readItem } from './exchange.ts'
import { openCardPrompt } from './card-prompt.js'
import { unresolved } from './skill-controls.js'
import { rollExpired } from './roll-status.js'

export function activeEntities(c) {
  const children = placementOf(c)?.children
  return entities(c.actor).filter((d) => d === c.actor || children?.[readItem(d).entry.id] != null)
}
export function prepareTurnRefresh(c,turn,key) {
  const automatic = [],
    ops = []
  const active=new Set(activeEntities(c))
  for (const doc of entities(c.actor)) {
    const { state } = currentScope(doc)
    const raw = JSON.parse(doc.system.portable),
      target = storedState(doc, raw)
    const previous=target.ap,first=automatic.length
    const grant=doc===c.actor?undefined:autonomousGrant(doc,target,{turn,deployed:active.has(doc)})
    const reset = active.has(doc)?state.trackers.filter((t) => t.automatic && t.scope === 'Turn' && t.count !== t.resetTo):[]
    if(grant)automatic.push(doc.name+' · Autonomous '+(target.ap-(previous??0))+' · '+target.ap+' AP')
    if (reset.length) {
      target.trackers = state.trackers.map((t) => (reset.includes(t) ? { ...t, count: t.resetTo } : t))
      for (const t of reset) automatic.push(t.skillName + ' · ' + t.resetTo + ' Free refreshed')
    }
    if (reset.length || grant || target.ap!==previous)
      ops.push(documentUpdate(doc, {
        'system.portable': JSON.stringify(raw),...grant,
        // Store only this document's latest receipt, alongside its grant.
        // The public Combat clock must not reveal Skill names or balances.
        'flags.mutts.turnRefresh':{key,lines:automatic.slice(first)},
      }))
  }
  return {automatic,ops}
}

export function dueNow(delay, combat, c, when) {
  const count = combat.getFlag('mutts', 'effectClock')?.[c.id]?.count ?? 0
  if (Number.isSafeInteger(delay.due)) return when === 'start' && count >= delay.due
  // Free-form text on legacy [Delay] cards no longer schedules a turn.
  return false
}
function pending(c) {
  const ids = new Set(activeEntities(c).map((d) => d.uuid))
  const rows = []
  for (const message of globalThis.game.messages) {
    const roll = message.flags?.mutts?.rollCard
    if (!ids.has(roll?.roller) || !roll.skillId || rollExpired(roll) || !message.isContentVisible) continue
    if (roll.delay && !roll.delay.released) continue
    if (unresolved([{ message, roll }]).length) rows.push({ message, roll })
  }
  return rows
}
function preview(c) { return withPlayRead(()=>endPreview(c)) }
function endPreview(c) {
  const active = new Set(activeEntities(c))
  const conditions = entities(c.actor).map((doc) => {
    const {state, limits}=currentScope(doc)
    const cap=limits.ap != null && state.ap>limits.ap ? Math.max(0,limits.ap) : undefined
    // An absent Independent only participates in its AP threshold check.
    if(!active.has(doc))return {doc,absent:true,disable:[],compel:[],ap:state.ap,cap}
    const disable = disableReductions(doc)
    const model = reviewCompel(doc)
    return { doc, disable, compel:model.all, model, ap:state.ap, cap }
  })
  const uses = pending(c)
  const snapshot = JSON.stringify([
    conditions.map(({ doc, disable, model, ap, cap }) => [doc.uuid, disable, model?.signature, ap, cap]),
    uses.map((u) => u.message.id),
  ])
  return { conditions, uses, snapshot }
}
const reviews = new WeakMap(),
  running = new WeakSet()
function pair(parent, name, content, cls = '') {
  const line = el('div')
  line.className = 'pr-pair ' + cls
  line.append(el('b', name), content)
  parent.append(line)
  return line
}
export async function reviewAdvance(combat, advance, startPending) {
  // Core calls nextRound from nextTurn on the last combatant.
  if (running.has(combat)) return advance()
  const c = combat.combatant,
    round = combat.round
  if (!combat.started || !c?.actor?.system?.portable || c.token?.getFlag('mutts', 'independentItem')) return advance()
  if (alreadyActed(combat, c, round)) return advance()
  const phase = phaseAt(combat, round)
  if (phase.mode === 'surprise' && !phase.granted?.includes(c.id)) return advance()
  if ((phase.mode === 'deployment' || needsDeployment(c)) && !placementOf(c)) {
    if (c.actor.isOwner && !document.querySelector('dialog.boon-prompt[open]'))
      activationPrompt(c.actor, undefined, undefined, c)
    return combat
  }
  if (phase.mode !== 'deployment' && (await startPending(combat, c, round))) return combat
  const current = () => combat.started && combat.combatant === c && combat.round === round
  if (!current()) return combat
  async function move(checked=false) {
    if(!checked&&phase.mode!=='deployment')await finishReactionWindow(combat)
    running.add(combat)
    try {
      return await advance()
    } finally {
      running.delete(combat)
    }
  }
  if (!c.actor.isOwner) return combat
  // The last placement still goes through advanceDeploymentRound for free
  // [Deployment] Skills. Ordinary pending rolls and turn effects do not apply.
  if (phase.mode === 'deployment') return move()
  const data = preview(c)
  if (!data.uses.length && !data.conditions.some((x) => x.cap!==undefined || x.disable.length || x.compel.length))
    return move()
  if (reviews.get(combat)?.open) {
    reviews.get(combat).focus()
    return combat
  }
  const dialog = sheetDialog('End of Turn', c.name + ' · Round ' + round)
  dialog.classList.add('mutts-end-turn-prompt')
  const body = el('section'),
    drafts = new Map()
  body.className = 'turn-review pr-found pr-stack'
  reviews.set(combat, dialog)
  dialog.append(body)
  function render(initial) {
    body.replaceChildren()
    if (!current()) {
      dialog.close()
      return
    }
    const { conditions, uses, snapshot } = initial ?? preview(c)
    for (const { doc, compel, model } of conditions)
      if (compel.length) counters(body, doc, model, drafts, doc === c.actor ? '' : doc.name)
    for (const {doc,ap,cap} of conditions) if (cap !== undefined) {
      const box = el('div')
      box.className = 'pr-box'
      pair(box, doc===c.actor?'Action Points':doc.name+' · Autonomous AP', el('strong', ap + ' → ' + cap))
      pair(box, 'Threshold ' + cap, el('small', '−' + (ap - cap) + ' AP'))
      body.append(box)
    }
    for (const { doc, disable } of conditions)
      for (const g of disable) {
        pair(
          body,
          (doc === c.actor ? '' : doc.name + ' · ') + g.name,
          el('strong', g.value !== g.next ? g.value + ' → ' + g.next :
            g.reduced.map(e=>e.source+' '+e.current+' → '+(e.current-1)).join(' · ')),
          'pr-soft',
        )
      }
    const rest = uses
    if (rest.length) {
      const list = el('div')
      list.hidden = true
      for (const { roll, message } of rest)
        pair(
          list,
          roll.name,
          button('Review', () => openCardPrompt(message)),
        )
      pair(
        body,
        rest.length + ' Unresolved Skill Use' + (rest.length === 1 ? '' : 's'),
        button('Review', () => {
          list.hidden = !list.hidden
        }),
      )
      body.append(list)
    }
    const actions = el('div')
    actions.className = 'pr-controls pr-footer'
    const gm = globalThis.game.user.isGM
    actions.append(button(gm ? 'Cancel' : 'Close', () => dialog.close()))
    if (!gm) body.append(el('small', 'Only the GM can advance the turn.'))
    else {
      const finish = button('End Turn', async () => {
        if (!current() || preview(c).snapshot !== snapshot) {
          render()
          return
        }
        const operations = []
        for (const { doc, disable, compel, cap:set, absent } of conditions) {
          if (!disable.length && !compel.length && set === undefined) continue
          if(absent){
            const data=JSON.parse(doc.system.portable)
            storedState(doc,data).ap=set
            operations.push(documentUpdate(doc,{'system.portable':JSON.stringify(data)}))
            continue
          }
          const result = prepareEffectTask(doc, { kind: 'turn-end', cap: set, counts: compel.length ? drafts.get(doc.uuid)?.counts : undefined })
          if (result) operations.push(...result.operations, documentUpdate(doc, result.changes))
        }
        await finishReactionWindow(combat)
        if (operations.length) await globalThis.foundry.documents.modifyBatch(operations)
        dialog.close()
        if (current()) await move(true)
      })
      finish.className = 'primary'
      const next = combat.turns
        .slice(combat.turn + 1)
        .find(
          (m) =>
            (!combat.settings.skipDefeated || !m.isDefeated) &&
            (phase.mode !== 'surprise' || phase.granted.includes(m.id)),
        )
      body.append(el('small', next ? 'Next Turn · ' + next.name : 'End of Round'))
      actions.append(finish)
    }
    body.append(actions)
  }
  const events = [
    'updateChatMessage',
    'updateCombat',
    'updateActor',
    'updateItem',
    'createActiveEffect',
    'updateActiveEffect',
    'deleteActiveEffect',
  ]
  const hooks = events.map((event) => [event, globalThis.Hooks.on(event, () => render())])
  dialog.onclose = () => {
    for (const [event, id] of hooks) globalThis.Hooks.off(event, id)
    dialog.remove()
    reviews.delete(combat)
  }
  document.body.append(dialog)
  dialog.show()
  render(data)
  return combat
}
