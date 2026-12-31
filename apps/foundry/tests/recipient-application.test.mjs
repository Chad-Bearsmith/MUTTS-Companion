import { conditionPin } from '@mutts/core/library/official-rules'
// Skill Rules · Reaction Skills, Targeting, Final Degrees of Success and Remove.
import assert from 'node:assert/strict'
import test from 'node:test'
import { selectionId } from '../src/card-history.js'
import { registerRecipientRequests, resolutionContext } from '../src/recipient-request.js'
import { rollBasis } from '../src/roll-basis.js'
import { effectResult, movementResult } from '../src/effect-result.js'

async function fixture(effect = { action: 'damage', label: 'Fire Damage' }, degrees = 52) {
  const user = { id: 'attacker', active: true, viewedScene: 'scene' }
  const token = {
    documentName: 'Token',
    id: 't',
    uuid: 'Scene.scene.Token.t',
    flags: { mutts: { zone: 2 } },
    getFlag: () => undefined,
  }
  const scene = { id: 'scene', tokens: new Map([[token.id, token]]) }
  token.parent = scene
  const owner = {
    documentName: 'Actor',
    uuid: 'Actor.pc',
    flags: {},
    getFlag: (_, k) => owner.flags[k],
    testUserPermission: (u) => u === user,
  }
  const doc = {
    documentName: 'Actor',
    type: 'enemy',
    uuid: 'Actor.enemy',
    name: 'Secret Actor',
    isOwner: true,
    flags: { appliedCards: {} },
    getFlag: (_, k) => doc.flags[k],
  }
  token.actor = doc
  const key = await selectionId({ id: 'card' }, token.uuid)
  const roll = {
    roller: owner.uuid,
    die: 31,
    total: degrees + 31,
    degrees,
    critical: false,
    mode: 'ordinary',
    name: 'Strike',
    fn: 'Action',
    skillId: 'skill',
    sceneRevision: 'initial',
    funding: { id: 'ap' },
    costReceipt: '1 AP',
    declaredTargets: [key],
    effects: [{ label: 'Test', ...effect }],
  }
  const flags = { rollCard: roll, rolledSkill: roll.name, selectedRecipients: { [key]: true } }
  const message = {
    id: 'card',
    flags: { mutts: flags },
    visible: true,
    isContentVisible: true,
    author: user,
    rolls: [{ total: roll.die }],
    getFlag: (_, k) => flags[k],
  }
  owner.flags.appliedCards = { card_payment: true }
  owner.flags.cardReceipts = { card_payment: { recipient: owner.uuid, rollBasis: await rollBasis(roll) } }
  const game = { user: { isActiveGM: true, isGM: true }, messages: new Map([[message.id, message]]) }
  Object.assign(globalThis, {
    game,
    canvas: { scene: { ...scene, tokens: [token] } },
    CONFIG: { queries: {} },
    fromUuidSync: (id) => [owner, doc, token].find((d) => d.uuid === id),
  })
  const applications = []
  registerRecipientRequests(
    () => ({ state: { effects: [] } }),
    async (e, amount, index, row, review) => {
      await Promise.resolve()
      review.validate()
      applications.push({ action: e.action, amount, outcome: review.outcome, move: review.move })
      doc.flags.appliedCards['card_' + index] = true
    },
  )
  const send = (fields = {}, caller = user) =>
    globalThis.CONFIG.queries['mutts.requestResolution'](
      { message: message.id, token: token.uuid, intent: { index: 0, support: 0, opposing: 0, ...fields } },
      { user: caller },
    )
  return { send, user, flags, applications, doc, owner, roll, game, token, key, scene, message }
}

test('The GM derives amounts from the paid card, including failed and zero effects, once per recipient', async () => {
  for (const [action, degrees, amount, outcome] of [
    ['damage', 52, 52],
    ['heal', 25, 25],
    ['degrees', 16, 16],
    ['condition.bane.blind', 24, 5],
    ['condition.boon.regenerate', 31, 7],
    ['heal', 0, 0, 'Success · 0'],
    ['damage', -3, 0, 'Failed'],
  ]) {
    const { send, applications } = await fixture({ action }, degrees)
    const result = await Promise.all([send({ action: 'ap', amount: 999 }), send()])
    assert.deepEqual(result, ['applied', 'applied'])
    assert.deepEqual(applications, [{ action, amount, outcome, move: undefined }])
  }
})

test('Private applications require the author, ownership, active GM, visible selection and settled costs', async () => {
  for (const change of [
    (f) => (f.game.user.isActiveGM = false),
    (f) => (f.user.active = false),
    (f) => (f.token.hidden = true),
    (f) => (f.user.viewedScene = 'elsewhere'),
    (f) => f.scene.tokens.clear(),
    (f) => (f.owner.testUserPermission = () => false),
    (f) => (f.message.author = { id: 'someone else' }),
    (f) => (f.message.blind = true),
    (f) => (f.message.isContentVisible = false),
    (f) => (f.flags.selectedRecipients[f.key] = false),
    (f) => (f.roll.delay = { released: false }),
    (f) => (f.roll.criticalChoiceRequired = true),
    (f) => delete f.roll.costReceipt,
    (f) => (f.owner.flags.cleanupRevision = 2),
    (f) => (f.owner.flags.appliedCards.card_payment = false),
    (f) => (f.roll.effects[0].action = 'heal'),
    (f) => (f.message.rolls[0].total = 20),
    (f) => (f.flags.reactionValues = { shared: { opposing: 5 } }),
  ]) {
    const f = await fixture()
    change(f)
    assert.equal(await f.send(), 'stale')
    assert.equal(f.applications.length, 0)
  }
})

test('Movement uses the current Zone and legal distance, and respects Immobile', async () => {
  const f = await fixture({ action: 'move' }, 28)
  assert.equal(await f.send({ from: 1, destination: 2 }), 'stale')
  assert.equal(await f.send({ from: 2, destination: 5 }), 'stale')
  assert.equal(await f.send({ from: 2, destination: 4 }), 'applied')
  assert.equal(f.applications[0].move.end, 4)
  const calc = effectResult(f.roll, f.roll.effects[0], f.doc, [], { opposing: 0, support: 0 })
  const immobile = {
    first: {
      kind: 'Bane',
      active: true,
      catalog: { ...conditionPin, definitionId: 'condition.bane.immobile' },
    },
    value: 1,
  }
  const { move } = movementResult(calc, [immobile], { token: f.token.uuid, from: 2, destination: 4 })
  assert.equal(move.end, 3)
})

test('Out-of-combat declarations can resolve without an AP payment and stay bound to their die', async () => {
  const f = await fixture()
  delete f.roll.funding
  delete f.roll.costReceipt
  f.owner.flags.appliedCards = { card_declaration: true }
  f.owner.flags.cardReceipts = {
    card_declaration: { recipient: f.owner.uuid, rollBasis: await rollBasis(f.roll) },
  }
  assert.equal(await f.send(), 'applied')
  assert.equal(f.applications[0].amount, 52)
  assert.equal(f.owner.flags.appliedCards.card_payment, undefined)
})

test('Critical results require the original choice and its receipt, including No Effort', async () => {
  const f = await fixture()
  Object.assign(f.roll, {
    die: 22,
    total: 74,
    critical: true,
    criticalChoiceRequired: true,
    criticalChoice: 'double',
  })
  f.message.rolls[0].total = 22
  f.owner.flags.cardReceipts.card_payment.rollBasis = await rollBasis(f.roll)
  assert.equal(await f.send(), 'stale')
  f.owner.flags.appliedCards.card_critical = true
  f.owner.flags.cardReceipts.card_critical = { recipient: f.owner.uuid, criticalChoice: 'free' }
  assert.equal(await f.send(), 'stale')
  f.roll.criticalChoice = 'free'
  assert.equal(await f.send(), 'applied')
  assert.equal(f.applications[0].amount, 52)
})

test('A pending confirmation rechecks the target and adjustments immediately before applying', async () => {
  for (const change of [
    (f) => (f.game.user.isActiveGM = false),
    (f) => (f.token.hidden = true),
    (f) => (f.token.actor = { ...f.doc }),
    (f) => (f.flags.selectedRecipients[f.key] = false),
    (f) => (f.flags.reactionValues = { [f.key]: { support: 2 } }),
  ]) {
    const f = await fixture()
    registerRecipientRequests(
      () => ({ state: { effects: [] } }),
      async (_effect, _amount, _index, _row, review) => {
        change(f)
        review.validate()
        f.applications.push(true)
      },
    )
    assert.equal(await f.send(), 'stale')
    assert.deepEqual(f.applications, [])
  }
})

test('GM uses the linked values on the message, rejecting old totals and unselected Remove picks', async () => {
  const f = await fixture()
  f.flags.reactionValues = { shared: { opposing: 20 }, [f.key]: { opposing: -5, support: 4 } }
  assert.equal(await f.send(), 'stale')
  assert.equal(await f.send({ opposing: 15, support: 4 }), 'applied')
  assert.equal(f.applications[0].amount, 41)
  const r = await fixture({ action: 'remove' })
  r.roll.removals = { [r.key]: { 0: ['abcdef1234567890'] } }
  assert.equal(await r.send({ pick: '0000000000000000' }), 'stale')
  assert.deepEqual(r.applications, [])
})

test('Private history distinguishes failure without copying recipient or modifier data', async () => {
  const { applicationHistory } = await import('../src/resolution.js')
  const f = await fixture()
  f.game.actors = []
  f.flags.history = {
    a: { key: 'card_0', selectionIds: [f.key], effectOutcome: 'failure' },
    b: { key: 'card_1', selectionIds: [f.key], effectOutcome: 'success' },
  }
  const rows = applicationHistory(f.message, [])
  assert.deepEqual(
    rows.map((h) => h.info.label),
    ['Failed', 'Resolved'],
  )
  assert.ok(rows.every((h) => !h.info.details && !h.info.name && !h.info.review))
  assert.equal(f.flags.history.a.label, undefined)
})

// Reaction Skills · an absent unlinked interposer has no payment document.
// Only request review of the existing selection from its original author.
test('A deleted synthetic interposer can request GM review without substituting the base Actor', async()=>{
  const f=await fixture({action:'degrees',tagName:'Oppose'})
  const parent={id:'parent'}
  f.game.messages.set(parent.id,parent)
  f.game.actors=new Map([['pc',f.owner]])
  f.message.speaker={scene:'scene',actor:'pc'}
  const uuid='Scene.scene.Token.guard'
  Object.assign(f.roll,{fn:'Reaction',roller:uuid+'.Actor.pc',interposeToken:uuid,
    eventTags:['oppose','x:interpose'],triggerMessage:parent.id,interpose:await selectionId(parent,uuid)})
  const context=()=>resolutionContext({message:f.message.id,token:f.token.uuid},f.user)
  const review=await context()
  assert.equal(review.source,undefined)
  review.assertCurrent()
  f.game.actors.delete('pc')
  assert.throws(review.assertCurrent)
  f.game.actors.set('pc',f.owner)
  f.owner.testUserPermission=()=>false
  await assert.rejects(context)
  f.owner.testUserPermission=()=>true
  f.roll.interpose='different'
  await assert.rejects(context)
  assert.equal(await f.send(),'stale')
  assert.deepEqual(f.applications,[])
})
