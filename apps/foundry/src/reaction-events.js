import { acceptsEvent } from '@mutts/core/library/reactions'
import { tokenFor } from './zone-position.js'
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
  if (roll?.delay && !roll.delay.released) return
  const tokens = rows.filter((r) => r.token).flatMap(r => [
    r, ...(r.aliasTokens ?? []).map(token => ({ ...r, token, label: globalThis.fromUuidSync?.(token)?.name ?? r.label })),
  ])
  const origin = tokens.find((r) =>
    movement
      ? r.token === movement.token
      : r.token === roll.roller ||
        r.doc.uuid === roll.roller ||
        globalThis.fromUuidSync?.(r.token)?.actor?.uuid === roll.roller ||
        globalThis.fromUuidSync?.(r.token)?.flags?.mutts?.independentItem === roll.roller,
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
    const ids = [r.token]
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

// Scope new events to the encounter in which they occurred. A delayed
// declaration retains its original participants after the round has changed.
export function eventScope() {
  const c = globalThis.game?.combat
  return c?.started ? c.id + '/' + c.round : 'table'
}

export function eligibleEvent(message, event, roller, skill) {
  if (!event || !skill) return false
  const { movement, rollCard: roll } = message.flags.mutts
  const scope = movement?.eventScope ?? roll?.eventScope
  if (scope && scope !== eventScope()) return false
  const ownToken = tokenFor(roller)?.uuid ?? roller.uuid
  const isSelf = id => {
    const t = globalThis.fromUuidSync?.(id)
    return id === ownToken || (t?.flags?.mutts?.independentItem ?? t?.actor?.uuid) === roller.uuid
  }
  const self = [event.source, ...event.recipients].find(isSelf) ?? ownToken
  const keys = movement ? ['move','other'] : roll.eventTags ?? [roll.fn?.toLowerCase()]
  if (!acceptsEvent(skill, self, event, roll?.skillId, keys)) return false
  return !Array.from(globalThis.game.messages).some(m => {
    const used = m.flags?.mutts?.rollCard
    return used?.roller === roller.uuid && used.skillId === skill.id && used.triggerMessage === message.id
  })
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
    .filter(m => (m.flags.mutts.movement ?? m.flags.mutts.rollCard).eventScope === eventScope())
    .slice(0, 24)
  const list = await Promise.all(
    messages.map(async (message) => ({ id: message.id, event: await reactionEvent(message, rows) })),
  )
  return new Map(list.filter((x) => x.event).map((x) => [x.id, x.event]))
}
