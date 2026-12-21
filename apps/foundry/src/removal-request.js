// SRD · Selections. The active GM reads private conditions. Only message-specific
// selection IDs cross back to the roller, using the same format as visible picks.
import { selectionId } from './card-history.js'
import { button, el, promptActions, sheetDialog } from './controls.js'
import { currentScope } from './play.js'
import { removalDeclaration } from './removal.js'
import { sceneRecipients } from './scene-recipients.js'

const query = 'mutts.declareRemovals'
const timeout = 120000
const unavailable = 'The removal request is no longer available.'
const pending = new Map()

export async function requestRemovals(id, roll, tokens, dialog) {
  const gm = globalThis.game.users.activeGM
  if (!gm) throw new Error('A GM must be online to confirm private selections.')
  const { roller, name, automatic, multiremoval } = roll
  const effects = roll.effects.map((e) => (e.action === 'remove' ? e : null))
  const cancel = () => gm.query(query, { cancel: id }).catch(() => {})
  dialog.addEventListener('close', cancel, { once: true })
  try {
    const picks = await gm.query(
      query,
      { id, roller, name, tokens, effects, automatic, multiremoval },
      { timeout },
    )
    if (!dialog.open) return
    if (!picks) throw new Error('GM selection cancelled. Review the targets and try again.')
    if (globalThis.game.users.activeGM?.id !== gm.id) throw new Error(unavailable)
    const result = {}
    const keys = await Promise.all(tokens.map((token) => selectionId({ id }, token)))
    for (const key of keys) {
      result[key] = {}
      effects.forEach((effect, index) => {
        if (!effect) return
        const ids = picks[key]?.[index]
        if (
          !Array.isArray(ids) ||
          ids.some((v) => typeof v !== 'string' || !/^[a-f0-9]{16}$/.test(v)) ||
          new Set(ids).size !== ids.length ||
          (!automatic && (!multiremoval || effect.binding) && ids.length > 1)
        )
          throw new Error(unavailable)
        result[key][index] = ids
      })
    }
    return result
  } finally {
    dialog.removeEventListener('close', cancel)
  }
}

export function privateRecipients(data, user) {
  const { game, fromUuidSync } = globalThis
  const roller = typeof data?.roller === 'string' && fromUuidSync(data.roller)
  const scene = game.scenes.get(user?.viewedScene)
  if (
    !game.user.isActiveGM ||
    !user?.active ||
    !scene ||
    typeof data?.name !== 'string' ||
    [data.automatic, data.multiremoval].some((v) => v !== undefined && typeof v !== 'boolean') ||
    !['Actor', 'Item'].includes(roller?.documentName) ||
    !roller.testUserPermission(user, 'OWNER') ||
    !/^[a-zA-Z0-9]{16}$/.test(data.id) ||
    game.messages.has(data.id) ||
    !Array.isArray(data.tokens) ||
    !data.tokens.length ||
    data.tokens.length > scene.tokens.size ||
    !Array.isArray(data.effects) ||
    !data.effects.some((e) => e?.action === 'remove') ||
    data.effects.some(
      (e) =>
        e !== null &&
        (e.action !== 'remove' ||
          ![undefined, 'Bane', 'Boon'].includes(e.removeKind) ||
          (e.binding && typeof e.binding.name !== 'string')),
    )
  )
    throw new Error(unavailable)
  const selected = new Set(data.tokens)
  const tokens = Array.from(scene.tokens).filter((t) => selected.has(t.uuid) && !t.hidden)
  const rows = sceneRecipients({ scene: { tokens } }, true, fromUuidSync, undefined, true)
  if (rows.length !== data.tokens.length || rows.some((r) => r.doc.testUserPermission(user, 'OBSERVER')))
    throw new Error(unavailable)
  return { roller, targets: rows.map((r) => ({ ...r, target: r.token })) }
}

async function review(data, user, scope) {
  const { roller, targets } = privateRecipients(data, user)
  const dialog = sheetDialog('Select Conditions', user.name + ' · ' + roller.name + ' · ' + data.name)
  const declaration = removalDeclaration(roller, scope, draw)
  function draw() {
    declaration.render(data, targets, false)
  }
  draw()
  const keys = Promise.all(targets.map((t) => selectionId(data, t.target)))
  let result = null
  const confirm = button('Confirm Selections', async () => {
    const before = declaration.signature()
    const picks = await declaration.snapshot(data.id, targets, await keys)
    try {
      const current = privateRecipients(data, user).targets
      if (
        current.some(
          (r, i) =>
            r.target !== targets[i].target ||
            r.doc.uuid !== targets[i].doc.uuid ||
            r.label !== targets[i].label,
        )
      )
        throw new Error(unavailable)
      declaration.render(data, current, false)
    } catch (error) {
      dialog.close()
      throw error
    }
    if (before !== declaration.signature()) {
      throw new Error('Conditions changed. Review the current selections.')
    }
    result = picks
    dialog.close()
  })
  if (targets.length === 1) dialog.append(el('strong', targets[0].label))
  dialog.append(
    declaration.area,
    el('small', 'Confirming locks these selections and rolls the Skill for ' + user.name + '.'),
    promptActions(dialog, confirm),
  )
  const key = user.id + '/' + data.id
  pending.get(key)?.close()
  pending.set(key, dialog)
  const timer = globalThis.setTimeout(() => dialog.close(), timeout - 1000)
  try {
    document.body.append(dialog)
    dialog.show()
    await new Promise((resolve) => dialog.addEventListener('close', resolve, { once: true }))
    return result
  } finally {
    globalThis.clearTimeout(timer)
    if (pending.get(key) === dialog) pending.delete(key)
    dialog.remove()
  }
}

export function registerRemovalRequests(scope = currentScope) {
  globalThis.CONFIG.queries[query] = async (data, { user }) => {
    if (data?.cancel) {
      pending.get(user.id + '/' + data.cancel)?.close()
      return null
    }
    try {
      return await review(data, user, scope)
    } catch {
      // Foundry forwards thrown messages to the requester. Never send document errors.
      throw new Error(unavailable)
    }
  }
}
