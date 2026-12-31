import { delegateEffect } from './delegated-effect.js'
import { requireResponses } from './responses.js'
import { selectionId } from './card-history.js'
import { openCardPrompt } from './card-prompt.js'
import { rollRecipients, targetsSelf, resolutionRoll } from './scene-recipients.js'

import { rollExpired, outstanding } from './roll-status.js'

const query = 'mutts.requestResolution'

export function resolutionRecipients(roll, message, prefer) {
  roll = resolutionRoll(roll, message)
  const rows = rollRecipients(roll, undefined, undefined, undefined, prefer)
  if (!globalThis.game.user.isGM || !message) return rows
  const included = new Set()
  // A GM may be viewing a different scene from the requester.
  for (const uuid of Object.values(message.getFlag('mutts', 'requestedTokens') ?? {})) {
    const token = globalThis.fromUuidSync(uuid)
    if (token?.documentName !== 'Token' || !token.parent?.tokens.has(token.id)) continue
    const row = rollRecipients(roll, { scene: { tokens: [token] } }, true).find((r) => r.token === uuid)
    if (!row || included.has(row.doc.uuid)) continue
    const index = rows.findIndex((r) => r.doc.uuid === row.doc.uuid)
    if (index < 0) rows.push(row)
    else rows[index] = row
    included.add(row.doc.uuid)
  }
  return rows
}

// A linked Actor can have several tokens. If the selected one goes away,
// leave the effect pending until the table resolves the missing recipient.
export function resolutionRecipient(roll, message, uuid, tokenId) {
  return resolutionRecipients(roll, message, (id) => id === tokenId).find(
    (r) => r.doc.uuid === uuid && (!tokenId || r.token === tokenId),
  )
}

export function declarationLocked(roll, gm, correction) {
  return !!roll.declaredTargets?.length && !(gm && correction)
}

export async function requestResolution(message, row, intent) {
  const gm = globalThis.game.users.activeGM
  if (!gm) throw new Error('Awaiting GM connection. Retry when the GM reconnects.')
  if (
    !row.token ||
    !rollRecipients(
      resolutionRoll(message.getFlag('mutts', 'rollCard'), message),
      undefined,
      undefined,
      undefined,
      (id) => id === row.token,
    ).some((r) => r.token === row.token)
  )
    throw new Error('Select a visible token in the current scene.')
  const result = await gm.query(query, { message: message.id, token: row.token, intent })
  if (result === 'review' || result === true) return false
  if (result !== 'applied') throw new Error('The roll or recipient changed. Review the current card.')
  return true
}

// Deleting an unlinked token also deletes its synthetic Actor and payment
// receipt. The surviving world Actor can authorize a request for GM review
// only. Never use a different token or its receipts to apply the effect.
async function missingInterposer(message, roll, scene) {
  const { game } = globalThis
  const id = message.speaker?.actor
  const uuid = roll.interposeToken
  const parent = game.messages.get(roll.triggerMessage)
  if (!id || !parent || roll.fn !== 'Reaction' ||
      !roll.eventTags?.includes('x:interpose') ||
      !roll.eventTags.some(tag => tag === 'defend' || tag === 'oppose') ||
      !uuid?.startsWith('Scene.' + scene.id + '.Token.') ||
      roll.roller !== uuid + '.Actor.' + id ||
      roll.interpose !== await selectionId(parent, uuid)) return
  const actor = game.actors.get(id)
  if (!actor) return
  return () => game.actors.get(id) === actor && game.messages.get(parent.id) === parent &&
    !globalThis.fromUuidSync(uuid) && actor.testUserPermission(message.author, 'OWNER')
}

// Resolve only the requesting author's existing selection. Recheck both
// permissions and live identities when the receipt is committed.
export async function resolutionContext(data, user) {
  const { game } = globalThis
  const message = game.messages.get(data?.message)
  const roll = resolutionRoll(message?.getFlag('mutts', 'rollCard'), message)
  const token = typeof data?.token === 'string' && globalThis.fromUuidSync(data.token)
  const source = roll?.roller && globalThis.fromUuidSync(roll.roller)
  const invalid = () => {
    throw new Error('This resolution is unavailable.')
  }
  if (!roll || token?.documentName !== 'Token' || targetsSelf(roll)) invalid()
  const reviewOnly = !source && await missingInterposer(message, roll, token.parent)
  if (!source && !reviewOnly) invalid()
  const key = await selectionId(message, token.uuid)
  const original = JSON.stringify(roll)
  const recipient = () =>
    rollRecipients(roll, { scene: { tokens: [token] } }, true).find((r) => r.token === token.uuid)?.doc
  const doc = recipient()
  function assertCurrent() {
    if (
      !game.user.isActiveGM ||
      !user?.active ||
      !doc ||
      !doc.isOwner ||
      game.messages.get(message.id) !== message ||
      message.author?.id !== user.id ||
      (message.speaker?.scene && message.speaker.scene !== token.parent.id) ||
      message.blind ||
      !message.visible ||
      !message.isContentVisible ||
      globalThis.fromUuidSync(roll.roller) !== source ||
      (reviewOnly ? !reviewOnly() : !source.testUserPermission(user, 'OWNER')) ||
      (source?.actor && !source.actor.testUserPermission(user, 'OWNER')) ||
      token.hidden ||
      user.viewedScene !== token.parent.id ||
      token.parent.tokens.get(token.id) !== token ||
      recipient() !== doc ||
      !message.getFlag('mutts', 'selectedRecipients')?.[key] ||
      original !== JSON.stringify(resolutionRoll(message.getFlag('mutts', 'rollCard'), message)) ||
      rollExpired(roll) ||
      outstanding(message, roll) ||
      (roll.criticalChoiceRequired && !roll.criticalChoice) ||
      (roll.delay && (!roll.delay.released || roll.delay.noEligibleTargets)) ||
      (roll.reachable && roll.declaredZones && !roll.declaredZones[key])
    )
      invalid()
  }
  assertCurrent()
  return { message, roll, token, doc, key, source, assertCurrent }
}

async function adjudicate(context) {
  const { message, token, assertCurrent } = context
  await requireResponses(message)
  assertCurrent()
  const key = token.parent.id + '_' + token.id
  if (!message.getFlag('mutts', 'requestedTokens')?.[key])
    await message.setFlag('mutts', 'requestedTokens.' + key, token.uuid)
  await openCardPrompt(message)
  return 'review'
}

export function registerRecipientRequests(scope, open) {
  const queues = new Map()
  globalThis.CONFIG.queries[query] = async (data, { user }) => {
    const id = data?.message
    const prior = queues.get(id)
    const job = Promise.resolve(prior)
      .then(async () => {
        const context = await resolutionContext(data, user)
        const { intent } = data
        // Old clients, unresolved private bindings and ambiguous declarations
        // still need someone with access to the original document.
        if (!context.source || !intent || context.token.parent.id !== globalThis.canvas?.scene?.id) return adjudicate(context)
        const result = await delegateEffect(context, intent, scope, open)
        return result === 'review' ? adjudicate(context) : result
      })
      .catch(() => {
        // Never send document errors or private condition names to the caller.
        return 'stale'
      })
    queues.set(id, job)
    try {
      return await job
    } finally {
      if (queues.get(id) === job) queues.delete(id)
    }
  }
}
