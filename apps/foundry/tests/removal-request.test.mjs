// SRD editions 40–41 · Selections. Check the authority boundary on both clients.
import test from 'node:test'
import assert from 'node:assert/strict'
import { privateRecipients, requestRemovals } from '../src/removal-request.js'
import { selectionId } from '../src/card-history.js'
import { removalDeclaration, removalId } from '../src/removal.js'

const id = 'A0123456789abcde'
const roller = 'Actor.hero'
const token = 'Scene.s.Token.enemy'
const player = { id: 'p', active: true, viewedScene: 's' }
const roll = {
  roller,
  name: 'Cleanse',
  multiremoval: true,
  effects: [{ action: 'heal' }, { action: 'remove', removeKind: 'Bane' }],
}

test('Private declarations require the active GM, roller ownership and distinct visible scene tokens', () => {
  const actor = { documentName: 'Actor', testUserPermission: (u) => u === player }
  const doc = { uuid: 'Actor.enemy', testUserPermission: () => false }
  const t = { name: 'Sentinel', uuid: token, actor: doc, getFlag: () => null }
  const tokens = new Set([t, { ...t, uuid: 'Scene.s.Token.alias' }])
  const game = (globalThis.game = {
    user: { isActiveGM: true },
    scenes: new Map([['s', { tokens }]]),
    messages: new Map(),
  })
  globalThis.fromUuidSync = (uuid) => (uuid === roller ? actor : undefined)
  const request = { ...roll, id, tokens: [token], effects: [null, roll.effects[1]] }
  const review = (patch) => privateRecipients({ ...request, ...patch }, player)
  assert.equal(review().targets[0].doc, doc)
  for (const patch of [
    { roller: 'Actor.notMine' },
    { tokens: [token, token] },
    { tokens: [token, 'Scene.s.Token.alias'] },
    { tokens: ['Scene.other.Token.enemy'] },
    { effects: [{ action: 'heal' }] },
    { tokens: [] },
  ])
    assert.throws(() => review(patch))
  t.hidden = true
  assert.throws(() => review())
  t.hidden = false
  game.user.isActiveGM = false
  assert.throws(() => review())
  game.user.isActiveGM = true
  doc.testUserPermission = () => true
  assert.throws(() => review())
  doc.testUserPermission = () => false
  game.messages.set(id, {})
  assert.throws(() => review())
})

test('A GM must confirm every private row, including empty selections, before the player proceeds', async () => {
  const dialog = new globalThis.EventTarget()
  dialog.open = true
  const users = {}
  globalThis.game = { users }
  const request = () => requestRemovals(id, roll, [token], dialog)
  await assert.rejects(request(), /online/)
  const key = await selectionId({ id }, token)
  const choice = await removalId({ id }, key, 'Blind')
  let response = null
  users.activeGM = {
    id: 'gm',
    query: async (_, data) => {
      assert.deepEqual(data.effects, [null, roll.effects[1]])
      assert.deepEqual(data.tokens, [token])
      return response
    },
  }
  await assert.rejects(request(), /cancelled/)
  for (response of [{}, { [key]: { 0: [choice] } }, { [key]: { 1: ['Blind'] } }])
    await assert.rejects(request())
  for (response of [{ [key]: { 1: [] } }, { [key]: { 1: [choice] } }])
    assert.deepEqual(await request(), response)
  dialog.open = false
  assert.equal(await request(), undefined)
})

test('Delay · only on-use declarations request private targets, once per token', () => {
  globalThis.document = { createElement: () => ({ append() {}, replaceChildren() {} }) }
  globalThis.game = { user: player }
  const picker = removalDeclaration({ uuid: roller }, () => assert.fail('Read private conditions'))
  const targets = [{ target: token, doc: { uuid: token, isOwner: false } }]
  const profile = { effects: [...roll.effects, { action: 'remove', removeKind: 'Boon' }] }
  picker.render(profile, targets, false)
  assert.deepEqual(picker.privateTargets, [token])
  picker.render(profile, targets, true)
  assert.deepEqual(picker.privateTargets, [])
  picker.render(profile, [], false)
  assert.deepEqual(picker.privateTargets, [])
})
