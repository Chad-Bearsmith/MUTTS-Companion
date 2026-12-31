import { button, choose, el } from './controls.js'
import { finalDegrees } from './final-degrees.ts'
import { zones } from './movement.js'
import { movement } from './effect-rules.js'
import { requestResolution } from './recipient-request.js'
import { requireResponses } from './responses.js'
import { zoneOf } from './zone-position.js'

// Show only public roll information. A recipient's private modifiers, resources
// and binding choices stay on the applying client.
export function remoteEffect({ message, roll, recipient, index, draft, values, canResolve, picks, notify }) {
  const effect = roll.effects[index]
  const node = el('div')
  node.className = 'mc-action-form compact-result'
  const move = effect.action === 'move'
  const compact = !move && !['remove', 'degrees', 'moveTo'].includes(effect.action)
  const destination = move && choose(node, 'Destination', [])
  const label =
    effect.action === 'degrees'
      ? effect.tagName === 'Support'
        ? 'Record Support'
        : 'Record Opposition'
      : move
        ? 'Confirm Movement'
        : effect.action === 'remove'
          ? 'Apply Removal'
          : 'Confirm'
  const legacy = !roll.sceneRevision
  const needsReview = () => legacy || (roll.interposeToken && !globalThis.fromUuidSync(roll.roller))
  const apply = button(needsReview() ? 'Ask GM to Review' : label, () => (review ? review() : resolve()))
  node.append(apply)
  let review, displayed, from
  const signature = () => JSON.stringify([values(), from, draft.destination, picks])
  function refresh() {
    const gm = globalThis.game.users.activeGM
    apply.textContent = gm ? (needsReview() ? 'Ask GM to Review' : label) : 'Awaiting GM Connection'
    const { opposing, support } = values()
    const result = finalDegrees(
      roll.degrees * (roll.criticalChoice === 'double' ? 2 : 1),
      opposing,
      support,
      roll.critical ? (roll.degrees < 0 ? 'failure' : 'success') : null,
      false,
      roll,
    )
    if (destination) {
      from = zoneOf(globalThis.fromUuidSync(recipient.token)) ?? null
      const max = movement(result?.degrees ?? 0, 0, 0).max
      const choices = from
        ? zones.filter(([z]) => Math.abs(Number(z) - from) <= max)
        : Array.from({ length: Math.min(max, 4) + 1 }, (_, i) => [String(i), i + ' Zones · At the Table'])
      const buttons = [['', 'Choose Destination'], ...choices]
      if (destination.dataset.options !== JSON.stringify(buttons)) {
        destination.dataset.options = JSON.stringify(buttons)
        destination.replaceChildren(...buttons.map(([id, text]) => new Option(text, id)))
        draft.destination = choices.length === 1 ? choices[0][0] : undefined
      }
      destination.value = draft.destination ?? ''
      destination.parentElement.hidden = legacy || !max
    }
    apply.disabled = !gm || !canResolve() || !result || !!(destination && !legacy && !destination.value)
    displayed = signature()
  }
  if (destination)
    destination.onchange = () => {
      draft.destination = destination.value
      notify()
    }
  async function resolve() {
    const expected = displayed
    for (const pick of picks ?? [undefined]) {
      await requireResponses(message)
      if (!canResolve() || expected !== signature()) throw new Error('Review the pending effect.')
      const intent = legacy
        ? undefined
        : { index, pick, ...values(), ...(move && { from, destination: Number(draft.destination) }) }
      if (!(await requestResolution(message, recipient, intent))) return false
    }
    return true
  }
  return {
    node,
    apply,
    refresh,
    resolve,
    compact,
    remote: true,
    valid: () => !apply.disabled,
    signature,
    bind: (fn) => {
      review = fn
    },
    confirm: () => {
      draft.confirmed = displayed
    },
    check: () => draft.confirmed === displayed,
    summary: () => '',
  }
}
