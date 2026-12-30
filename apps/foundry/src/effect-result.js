// Skill Rules · Final Degrees of Success. Owners and the active GM use the
// same recipient-side calculations, including private sources and zero results.
import { finalDegrees } from './final-degrees.ts'
import { recipientAdjustments } from './incoming-degrees.js'
import { effectIdentity, movement, ruleOf } from './effect-rules.js'
import { moveTo } from './movement.js'

export function effectResult(roll, effect, doc, groups, { opposing, support }, removed, initial) {
  const roller = roll.roller ?? roll.costRecipient
  const lines = recipientAdjustments(groups, effect, {
    own: roller ? roller === doc?.uuid : null,
    unreducable: roll.unreducable,
    removed,
  })
  const delta = lines.reduce((n, l) => n + l.amount, support)
  const critical = roll.critical ? (roll.degrees < 0 ? 'failure' : 'success') : null
  initial ??= roll.degrees * (roll.criticalChoice === 'double' ? 2 : 1)
  const condition = effect.action.startsWith('condition.') || effect.action === 'remove'
  const result = finalDegrees(initial, opposing, delta, critical, condition, roll)
  return { removed, lines, delta, result, critical, initial, opposing, support }
}

export function movementResult(calc, groups, { token, from, destination, start, end }) {
  const immobile = groups.find((g) => g.value && ruleOf(g.first) === 'immobile')
  const value = immobile?.value ?? 0
  if (start !== undefined) return { immobile, move: moveTo(start, end, value) }
  const distance =
    destination == null || destination === ''
      ? NaN
      : from
        ? Math.abs(Number(destination) - from)
        : Number(destination)
  const result = movement(calc.result.degrees, distance, value)
  return {
    immobile,
    move: {
      ...result,
      attempted: distance,
      from,
      end: from ? from + Math.sign(Number(destination) - from) * result.moved : undefined,
      token,
    },
  }
}

export function finishEffect(
  open,
  { message, roll, effect, index, row, doc, calc, validate, removalId, selection, start, end, delegated },
) {
  const { critical } = calc
  const degrees = calc.result.degrees
  const failed = degrees < 0 || critical === 'failure'
  const outcome = failed ? 'Failed' : degrees === 0 && effect.action !== 'moveTo' ? 'Success · 0' : undefined
  const signed = (n) => (n > 0 ? '+' + n : String(n))
  const components = calc.lines.map(
    (line) => line.name + ' ' + (line.ignored ? '(Ignored)' : signed(line.amount)),
  )
  if (calc.support) components.push('Support ' + signed(calc.support))
  const initialDegrees = calc.initial
  const notes = [
    'Initial ' + initialDegrees,
    'Opposing ' + calc.opposing,
    'Total Adjustment ' + signed(calc.delta),
    ...(components.length ? [components.join(', ')] : []),
    ...(roll.weak ? ['Weak'] : []),
    ...(roll.minimal ? ['Minimal'] : []),
    'Final DoS ' + degrees,
  ].join(' · ')
  return open(effect, effect.action === 'degrees' ? degrees : calc.result.amount, index, row, {
    direct: true,
    roll,
    message,
    outcome,
    notes,
    uuid: doc.uuid,
    doc,
    roller: roll.roller ?? roll.costRecipient,
    validate,
    removed: calc.removed,
    removalId,
    selection,
    start,
    end,
    delegated,
    move: calc.move,
    immobile: calc.immobile && effectIdentity(calc.immobile.first),
  })
}
