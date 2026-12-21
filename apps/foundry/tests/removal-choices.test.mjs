// SRD 40–41 · Selections. A visible token gives the roller a limited choice
// list, without granting Observer access or changing their resolution rights.
import test from 'node:test'
import assert from 'node:assert/strict'
import { removalChoices, removalOptions, removalDeclaration } from '../src/removal.js'
import { sceneRecipients } from '../src/scene-recipients.js'

const remove = { action: 'remove' }
const enemy = { uuid: 'Actor.enemy', name: 'Private actor', isOwner: false, testUserPermission: () => false }
const token = {
  uuid: 'Scene.s.Token.t',
  name: 'Sentinel',
  object: { isVisible: true },
  actor: enemy,
  getFlag: () => null,
}
const doc = { uuid: token.uuid, isOwner: false }
globalThis.game = { user: { isGM: false } }
globalThis.canvas = { scene: { tokens: [token] } }
const effects = ['Blind', 'Fatigue', 'Hidden', 'Disabled', 'Zero', 'Environment'].map((name, i) => ({
  name,
  kind: i === 2 ? 'Boon' : 'Bane',
  source: 'Private source',
  id: 'source-' + i,
  active: i !== 3,
  current: i === 4 ? 0 : 5 + i,
  environment: i === 5,
}))
const scope = (actor) => {
  assert.equal(actor, enemy)
  return { state: { effects } }
}

test('Visible Enemy choices honor kind, binding and eligibility without exposing sources or an Actor', () => {
  const [row] = sceneRecipients()
  assert.deepEqual(row.doc, doc)
  assert.equal(row.observed, undefined)
  assert.equal(removalOptions(doc, remove, scope), undefined)
  const list = removalChoices(doc, remove, scope)
  assert.deepEqual(
    list.map((g) => [g.name, g.kind, g.value]),
    [
      ['Blind', 'Bane', 5],
      ['Fatigue', 'Bane', 6],
      ['Hidden', 'Boon', 7],
    ],
  )
  assert.doesNotMatch(JSON.stringify(list), /Private|source-|Actor\.enemy/)
  assert.deepEqual(removalChoices(doc, { ...remove, removeKind: 'Boon' }, scope), list.slice(2))
  assert.deepEqual(
    removalChoices(doc, { ...remove, binding: { name: 'Blind', kind: 'Bane' } }, scope),
    list.slice(0, 1),
  )
  assert.equal(removalChoices(doc, { action: 'damage' }, scope), undefined)
})

test('Hidden, off-scene, unseen and non-interactable targets give no choices', () => {
  const blocked = () => assert.fail('Read an unavailable target')
  for (const changes of [
    { hidden: true },
    { object: { isVisible: false } },
    { uuid: 'Scene.b.Token.t' },
    { actor: { type: 'environment', system: { interactible: false } } },
    { actor: null },
  ]) {
    globalThis.canvas.scene.tokens = [{ ...token, ...changes }]
    assert.equal(removalChoices(doc, remove, blocked), undefined)
  }
  globalThis.canvas.scene.tokens = [token]
  assert.equal(removalChoices(enemy, remove, blocked), undefined)
})

test('Deferred selections do not inspect conditions, and missing data cannot become an empty declaration', async () => {
  globalThis.document = { createElement: () => ({ append() {}, replaceChildren() {} }) }
  const picker = removalDeclaration({ uuid: 'Actor.hero' }, () => assert.fail('Read deferred conditions'))
  const profile = { effects: [remove] }
  const targets = [{ target: 'missing', doc: { uuid: 'missing' }, label: 'Unknown' }]
  picker.render(profile, targets, true)
  assert.equal(picker.unavailable, false)
  assert.deepEqual(await picker.snapshot('msg', [], []), {})
  picker.render(profile, targets, false)
  assert.equal(picker.unavailable, true)
  await assert.rejects(picker.snapshot('msg', targets, ['key']), /targets/)
})
