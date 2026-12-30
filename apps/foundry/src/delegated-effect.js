// SRD · Targeting, Reactions, Final Degrees of Success and Remove.
// The roller identifies the pending effect. Only the active GM reads the target,
// computes the result and runs the ordinary receipt-backed application.
import { reactionTotals } from '@mutts/core/library/reactions'
import { appliedReceipt, commitReceipt } from './card-receipt.js'
import { departed } from './combat-recipients.js'
import { resolveRoll } from './dice.ts'
import { groupsOf } from './effect-panel.js'
import { effectResult, finishEffect, movementResult } from './effect-result.js'
import { zone } from './movement.js'
import { linkedRolls } from './reaction-events.js'
import { recipientValue } from './recipient-values.js'
import { groupKey, removalId, removalOptions } from './removal.js'
import { requireResponses, waitingResponse } from './responses.js'
import { rollBasis } from './roll-basis.js'
import { fixed, zoneOf } from './zone-position.js'

export function storedTotals(message, key) {
  const rows = message.getFlag('mutts', 'reactionValues')
  const totals = reactionTotals(linkedRolls(message), key)
  const sum = (kind) => totals[kind] + recipientValue(rows?.shared?.[kind] ?? 0, rows?.[key]?.[kind] ?? 0)
  return { opposing: sum('opposing'), support: sum('support') }
}

// Older cards may not have the original receipt or enough information to
// reproduce the declaration. Their normal GM review remains available.
export async function paidDeclaration(message, roll, source) {
  const key = message.id + (roll.funding ? '_payment' : '_declaration')
  const receipts = source.getFlag('mutts', 'cardReceipts')
  const receipt = receipts?.[key]
  if (!receipt?.rollBasis) return false
  const result = resolveRoll(roll.die, roll.total, roll.mode)
  const criticalKey = message.id + '_critical'
  if (
    !appliedReceipt(source, key) ||
    receipt.recipient !== source.uuid ||
    (roll.funding && !roll.costReceipt) ||
    roll.name !== message.getFlag('mutts', 'rolledSkill') ||
    !Number.isSafeInteger(roll.die) ||
    roll.die < 1 ||
    roll.die > 100 ||
    message.rolls?.[0]?.total !== roll.die ||
    receipt.rollBasis !== (await rollBasis(roll)) ||
    result.degrees !== roll.degrees ||
    result.critical !== roll.critical ||
    (roll.critical
      ? !roll.criticalChoice ||
        !appliedReceipt(source, criticalKey) ||
        receipts[criticalKey]?.criticalChoice !== roll.criticalChoice
      : !!roll.criticalChoice)
  )
    throw new Error('The original Skill declaration changed.')
  return true
}

export async function delegateEffect(
  { message, roll, token, doc, key, source, assertCurrent },
  intent,
  scope,
  open,
) {
  const { index, pick, destination } = intent
  const effect = roll.effects[index]
  if (!Number.isInteger(index) || !effect || !doc.isOwner || departed(roll, key, doc, token.uuid))
    return 'stale'
  if (doc.type === 'environment' && effect.action !== 'remove') return 'stale'
  if (!(await paidDeclaration(message, roll, source))) return 'review'
  if (
    !['damage', 'heal', 'move', 'degrees', 'remove'].includes(effect.action) &&
    !effect.action.startsWith('condition.')
  )
    return 'review'
  if (
    roll.reachable &&
    roll.effects.some((e) => e.action === 'moveTo') &&
    !appliedReceipt(doc, message.id + '_reachable')
  )
    return 'review'

  let selection
  if (effect.action === 'remove') {
    const ids = roll.removals?.[key]?.[index] ?? message.getFlag('mutts', 'removals')?.[key]?.[index]
    if (!Array.isArray(ids)) return 'review'
    if (typeof pick !== 'string' || !/^[0-9a-f]{16}$/.test(pick) || !ids.includes(pick)) return 'stale'
    for (const group of removalOptions(doc, effect, scope) ?? []) {
      if ((await removalId(message, key, groupKey(group))) === pick) {
        selection = groupKey(group)
        break
      }
    }
  } else if (pick != null) return 'stale'
  const receipt = message.id + '_' + index + (pick ? '_' + pick : '')
  if (appliedReceipt(doc, receipt)) return 'applied'
  function snapshot() {
    assertCurrent()
    const currentPicks = roll.removals?.[key]?.[index] ?? message.getFlag('mutts', 'removals')?.[key]?.[index]
    if (pick && !currentPicks?.includes(pick)) throw new Error('The removal choice changed.')
    const totals = storedTotals(message, key)
    if (
      totals.opposing !== intent.opposing ||
      totals.support !== intent.support ||
      appliedReceipt(doc, message.id + '_blocked') ||
      departed(roll, key, doc, token.uuid) ||
      linkedRolls(message).some((link) => link.pending) ||
      waitingResponse(message)
    )
      throw new Error('Review the pending result.')
    const groups = groupsOf(scope(doc).state.effects)
    const removed = pick && removalOptions(doc, effect, scope)?.find((g) => groupKey(g) === selection)
    if (pick && !removed) return null
    const calc = effectResult(roll, effect, doc, groups, totals, removed)
    if (!calc.result) throw new Error('Invalid effect.')
    if (effect.action === 'move' && calc.result.degrees >= 0 && calc.critical !== 'failure') {
      const from = zoneOf(token) ?? null
      const to = calc.result.degrees === 0 ? (from ?? 0) : destination
      if (
        from !== intent.from ||
        !Number.isInteger(to) ||
        (from ? !zone(to) : to < 0 || to > 4) ||
        (fixed(doc) && to !== (from ?? 0))
      )
        throw new Error('Review the destination.')
      Object.assign(calc, movementResult(calc, groups, { from, destination: to, token: token.uuid }))
      if (calc.move.prevented === undefined) throw new Error('Invalid movement.')
    }
    return calc
  }
  await requireResponses(message)
  const calc = snapshot()
  const reviewed = JSON.stringify(calc)
  const validate = () => {
    if (reviewed !== JSON.stringify(snapshot())) throw new Error('The recipient changed.')
  }
  if (!calc) {
    // Interpose keeps the original choice binding. Never substitute another group.
    await commitReceipt(doc, receipt, 'Failed', () => {
      validate()
      return {
        changes: {},
        value: 'Failed',
        details: 'Selected condition unavailable · No reduction',
        review: () => ({ effectOutcome: 'failure' }),
      }
    })
  } else {
    const result = await finishEffect(open, {
      message,
      roll,
      effect,
      index,
      doc,
      calc,
      validate,
      removalId: pick,
      selection,
      delegated: true,
    })
    if (result === 'review') return 'review'
  }
  return appliedReceipt(doc, receipt) ? 'applied' : 'stale'
}
