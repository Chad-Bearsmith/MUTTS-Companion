import { sceneRecipients } from './scene-recipients.js'
import { selectionId } from './card-history.js'
import { rollExpired } from './roll-status.js'

// SRD · Reaction Skills. Resolve only public token identities that this user
// can see. Store a message reference, never a list of private token UUIDs.
export async function reactionEvent(message, rows = sceneRecipients()) {
  if (!message?.visible || !message.isContentVisible) return
  if (message.speaker?.scene && message.speaker.scene !== globalThis.canvas?.scene?.id) return
  const { movement, rollCard: roll } = message.flags?.mutts ?? {}
  if (!movement && (!roll?.declaredTargets?.length || rollExpired(roll))) return
  const tokens = rows.filter((r) => r.token)
  const matches = (r, id) => r.token === id || r.aliasTokens?.includes(id)
  const origin = tokens.find((r) =>
    movement
      ? matches(r, movement.token)
      : matches(r, roll.roller) ||
        r.doc.uuid === roll.roller ||
        globalThis.fromUuidSync(r.token)?.actor?.uuid === roll.roller ||
        globalThis.fromUuidSync(r.token)?.flags?.mutts?.independentItem === roll.roller,
  )
  if (!origin) return
  if (movement)
    return {
      source: origin.token,
      recipients: [origin.token],
      label: origin.label + ' · Move ' + movement.from + ' → ' + movement.end,
    }
  const declared = new Set(roll.declaredTargets)
  const recipients = []
  for (const r of tokens) {
    const ids = [r.token, ...(r.aliasTokens ?? [])]
    if (r === origin) ids.push(roll.roller)
    for (const id of ids)
      if (declared.has(await selectionId(message, id))) {
        recipients.push(r.token)
        break
      }
  }
  if (recipients.length !== declared.size) return
  return {
    source: origin.token,
    recipients,
    label:
      origin.label +
      ' · ' +
      roll.name +
      ' → ' +
      tokens
        .filter((r) => recipients.includes(r.token))
        .map((r) => r.label)
        .join(', '),
  }
}

export async function recentEvents() {
  const rows = sceneRecipients()
  const messages = Array.from(globalThis.game.messages ?? [])
    .reverse()
    .filter(
      (m) =>
        m.visible &&
        m.isContentVisible &&
        (m.flags?.mutts?.movement || m.flags?.mutts?.rollCard?.declaredTargets?.length),
    )
    .slice(0, 12)
  const list = await Promise.all(
    messages.map(async (message) => ({ id: message.id, event: await reactionEvent(message, rows) })),
  )
  return new Map(list.filter((x) => x.event).map((x) => [x.id, x.event]))
}
