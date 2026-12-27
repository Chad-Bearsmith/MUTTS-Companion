import {finishReactionWindow} from './responses.js'
// Combat Rules · Deployment, start/end of turn, Action Point Threshold.
// Review the outgoing combatant before allowing the native tracker to move.
import { activationPrompt, placementOf } from './activation.js'
import { phaseAt } from './combat-phases.js'
import { button, el, sheetDialog } from './controls.js'
import { currentScope, storedState } from './play.js'
import { documentUpdate } from './cleanup.js'
import { disableReductions, entities, prepareEffectTask, priorityGroups } from './effect-actions.js'
import { numberTag } from './effect-rules.js'
import { readItem } from './exchange.ts'
import { openCardPrompt } from './card-prompt.js'
import { unresolved } from './skill-controls.js'
import { rollExpired } from './roll-status.js'

export function activeEntities(c) {
  const children = placementOf(c)?.children
  return entities(c.actor).filter((d) => d === c.actor || children?.[readItem(d).entry.id] !== null)
}
export async function refreshTurn(c) {
  const automatic = [],
    ops = []
  for (const doc of activeEntities(c)) {
    const { state } = currentScope(doc)
    const raw = JSON.parse(doc.system.portable),
      target = storedState(doc, raw)
    const n = doc !== c.actor && numberTag(readItem(doc).entry.tags, 'independent.autonomous-n')
    const reset = state.trackers.filter((t) => t.automatic && t.scope === 'Turn' && t.count !== t.resetTo)
    if (n && !state.defeated && state.ap !== null) {
      target.ap = n
      automatic.push(doc.name + ' · Autonomous ' + n + ' · ' + n + ' AP')
    }
    if (reset.length) {
      target.trackers = state.trackers.map((t) => (reset.includes(t) ? { ...t, count: t.resetTo } : t))
      for (const t of reset) automatic.push(t.skillName + ' · ' + t.resetTo + ' Free refreshed')
    }
    if (reset.length || (target.ap !== state.ap && n))
      ops.push(documentUpdate(doc, { 'system.portable': JSON.stringify(raw) }))
  }
  if (ops.length) await globalThis.foundry.documents.modifyBatch(ops)
  return automatic
}

export function dueNow(delay, combat, c, when) {
  const count = combat.getFlag('mutts', 'effectClock')?.[c.id]?.count ?? 0
  if (Number.isSafeInteger(delay.due)) return when === 'start' && count >= delay.due
  const label =
    delay.when
      ?.toLowerCase()
      .trim()
      .replace(/^beginning /, 'start ') ?? ''
  if (!label.startsWith(when + ' of ')) return false
  if (label.includes('next') && combat.round <= (delay.round ?? 0)) return false
  if (label.includes('round')) {
    const index = when === 'start' ? 0 : combat.turns.length - 1
    return combat.turn === index && Number(label.match(/round (\d+)/)?.[1] ?? combat.round) <= combat.round
  }
  return label.includes('turn')
}
function pending(c) {
  const ids = new Set(activeEntities(c).map((d) => d.uuid))
  const rows = []
  for (const message of globalThis.game.messages) {
    const roll = message.flags?.mutts?.rollCard
    if (!ids.has(roll?.roller) || !roll.skillId || rollExpired(roll) || !message.isContentVisible) continue
    if (roll.delay && !roll.delay.released && !dueNow(roll.delay, c.parent, c, 'end')) continue
    if (
      roll.delay &&
      !roll.delay.released &&
      (!roll.delay.combat || roll.delay.combat === c.parent.id) &&
      dueNow(roll.delay, c.parent, c, 'end')
    )
      rows.push({ message, roll, due: true })
    else if (unresolved([{ message, roll }]).length) rows.push({ message, roll })
  }
  return rows
}
function preview(c) {
  const { state, limits } = currentScope(c.actor)
  const cap = limits.ap != null && state.ap > limits.ap ? Math.max(0, limits.ap) : undefined
  const conditions = activeEntities(c).map((doc) => {
    const effects = currentScope(doc).state.effects
    const disable = disableReductions(doc)
    const compel = priorityGroups(effects, 'compel-x')
    return { doc, disable, compel }
  })
  const uses = pending(c)
  const snapshot = JSON.stringify([
    state.ap,
    cap,
    conditions.map(({ doc, disable, compel }) => [doc.uuid, disable, compel]),
    uses.map((u) => [u.message.id, u.due]),
  ])
  return { ap: state.ap, cap, conditions, uses, snapshot }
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
  const phase = phaseAt(combat, round)
  if (phase.mode === 'surprise' && !phase.granted?.includes(c.id)) return advance()
  if (phase.mode === 'deployment' && !placementOf(c)) {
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
  if (data.cap === undefined && !data.uses.length && !data.conditions.some((x) => x.disable.length || x.compel.length))
    return move()
  if (reviews.get(combat)?.open) {
    reviews.get(combat).focus()
    return combat
  }
  const dialog = sheetDialog('End of Turn', c.name + ' · Round ' + round)
  dialog.classList.add('mutts-end-turn-prompt')
  const body = el('section'),
    fulfilled = new Set()
  body.className = 'turn-review pr-found pr-stack'
  reviews.set(combat, dialog)
  dialog.append(body)
  function render() {
    body.replaceChildren()
    if (!current()) {
      dialog.close()
      return
    }
    const { cap, ap, conditions, uses, snapshot } = preview(c)
    for (const { message, roll } of uses.filter((u) => u.due))
      pair(
        body,
        'Delayed Skill · ' + roll.name,
        button('Resolve', () => openCardPrompt(message)),
        'pr-box',
      )
    for (const { doc, compel } of conditions) {
      if (!compel.length) continue
      const box = el('div')
      box.className = 'pr-box'
      box.append(
        el('b', (doc === c.actor ? '' : doc.name + ' · ') + compel.map((g) => g.name).join(' / ')),
        el('small', 'Spend at least 1 AP to fulfill this compulsion.'),
      )
      const mark = button(fulfilled.has(doc.uuid) ? '✓ Fulfilled' : 'Mark Fulfilled', () => {
        if (fulfilled.has(doc.uuid)) fulfilled.delete(doc.uuid)
        else fulfilled.add(doc.uuid)
        render()
      })
      if (globalThis.game.user.isGM) box.append(mark)
      body.append(box)
    }
    if (cap !== undefined) {
      const box = el('div')
      box.className = 'pr-box'
      pair(box, 'Action Points', el('strong', ap + ' → ' + cap))
      pair(box, 'Threshold ' + cap, el('small', '−' + (ap - cap) + ' AP'))
      body.append(box)
    }
    for (const { doc, disable } of conditions)
      for (const g of disable) {
        pair(
          body,
          (doc === c.actor ? '' : doc.name + ' · ') + g.name,
          el('strong', g.value + ' → ' + g.next),
          'pr-soft',
        )
      }
    const rest = uses.filter((u) => !u.due)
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
        for (const { doc, disable, compel } of conditions) {
          const set = doc === c.actor ? cap : undefined
          if (!disable.length && !compel.length && set === undefined) continue
          const result = prepareEffectTask(doc, { kind: 'turn-end', cap: set, fulfilled: fulfilled.has(doc.uuid) })
          if (result) operations.push(...result.operations, documentUpdate(doc, result.changes))
        }
        await finishReactionWindow(combat)
        if (operations.length) await globalThis.foundry.documents.modifyBatch(operations)
        dialog.close()
        if (current()) await move(true)
      })
      finish.className = 'primary'
      finish.disabled = uses.some((u) => u.due)
      if (finish.disabled) body.append(el('small', 'Resolve the delayed Skill before advancing.'))
      else {
        const next = combat.turns
          .slice(combat.turn + 1)
          .find(
            (m) =>
              (!combat.settings.skipDefeated || !m.isDefeated) &&
              (phase.mode !== 'surprise' || phase.granted.includes(m.id)),
          )
        body.append(el('small', next ? 'Next Turn · ' + next.name : 'End of Round'))
      }
      actions.append(finish)
    }
    body.append(actions)
  }
  const events = [
    'updateChatMessage',
    'updateCombat',
    'updateActor',
    'updateItem',
    'updateActiveEffect',
    'deleteActiveEffect',
  ]
  const hooks = events.map((event) => [event, globalThis.Hooks.on(event, render)])
  dialog.onclose = () => {
    for (const [event, id] of hooks) globalThis.Hooks.off(event, id)
    dialog.remove()
    reviews.delete(combat)
  }
  document.body.append(dialog)
  dialog.show()
  render()
  return combat
}
