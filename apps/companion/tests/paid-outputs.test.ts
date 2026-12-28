import test from 'node:test'
import assert from 'node:assert/strict'
import { emptyPlay } from '@mutts/core/domain/play'
import { isPlayState } from '@mutts/core/domain/play-validation'
import { emptySheet, type Skill, type ManualTag } from '@mutts/core/domain/sheet'
import { acceptsEvent, eventTags, linkKind } from '@mutts/core/library/reactions'
import { effectTagTarget } from '@mutts/core/library/skill-totals'
import { tag } from './activation-fixture.ts'
import { resolveCorePlay } from '../src/library/core.ts'
import { paySkill } from '../src/library/skill-use.ts'
import { conditionGroups } from '../src/library/condition-groups.ts'
import { prepareCombatUse, resolveUse, missingOutput, previewUse } from '../src/library/fdos.ts'
import { evaluateRoll } from '../src/library/rolls.ts'
import { fresh } from '../src/library/stunting.ts'

const id = () => crypto.randomUUID()
const skill = (name: string, ...tags: ManualTag[]): Skill => ({
  id: id(),
  name,
  function: 'Action',
  description: '',
  buildPoints: null,
  total: 60,
  tags,
})
function receipt(s: Skill, round?: number, key = id()) {
  const sheet = { ...emptySheet(), skills: [s] },
    play = emptyPlay()
  play.root.ap = 2
  const targets = [key]
  const prepared = prepareCombatUse(s, fresh(), '', 60, targets)
  const paid = paySkill(
    play,
    prepared.skill,
    undefined,
    'ap',
    'parent',
    prepared.combat,
    undefined,
    id(),
    round,
    'Ordinary',
    { sheet, entry: { mode: 'Ordinary', raw: 35 }, base: 60, ignored: [] },
    targets,
  )
  const saved = JSON.parse(JSON.stringify(paid))
  assert(isPlayState(saved, sheet))
  const use = saved.root.skillUses![0]
  const recipient = {
    key,
    name: 'Target',
    sheet: {
      id: key,
      name: 'Target',
      revision: 1,
      createdAt: '',
      updatedAt: '',
      sheet: emptySheet(),
      play: emptyPlay(),
    },
  }
  const input = { target: key, mode: 'apply' as const, bindings: {}, fdos: 25 }
  return { saved, use, recipient, input, sheet }
}

test('Reaction Skills · standalone Self Only retains the output through reload without a second payment', () => {
  for (const key of ['effect.support', 'opposition.defend', 'opposition.oppose']) {
    const s = skill('Echo', tag('trigger.on-all'), tag(key), tag('range.self-only'))
    s.function = 'Reaction'
    const { use, saved, recipient, input } = receipt(s)
    assert.equal(linkKind(use.eventTags), key === 'effect.support' ? 'support' : 'opposing')
    assert(!missingOutput(use))
    const done = resolveUse(use, recipient, recipient.key, input).acknowledge(saved)
    assert.equal(done.root.ap, 1)
    const result = done.root.skillUses![0]
    assert.equal(result.combat?.resolved?.[0].link, 25)
    assert.throws(() => resolveUse(result, recipient, recipient.key, input), /pending/)
  }
})

test('Delayed N X · only missing older outputs allow a manual receipt, once, for the paid recipient', () => {
  const s = skill(
    'Echo',
    tag('effect.bolster'),
    { ...tag('boon.delayed-n-x', { N: '1', X: 'Regenerate' }), nestedTag: tag('boon.regenerate') },
    tag('range.self-only'),
  )
  const { saved, sheet, use, recipient, input } = receipt(s)
  const manual = { ...input, legacyResult: 'Success' as const }
  assert.throws(() => resolveUse(use, recipient, recipient.key, manual), /saved Skill output/)
  use.options = []
  delete use.combat!.delays
  const old = JSON.parse(JSON.stringify(saved))
  assert(isPlayState(old, sheet))
  const pending = resolveCorePlay(old, sheet).root.skillUses![0]
  assert(missingOutput(pending))
  assert.throws(() => resolveUse(pending, recipient, recipient.key, { ...manual, target: id() }), /pending/)
  assert.throws(() => resolveUse(pending, recipient, recipient.key, input), /original result/)
  const resolved = resolveUse(pending, recipient, recipient.key, manual)
  assert(!resolved.apply)
  const done = resolved.acknowledge(old)
  assert(isPlayState(done, sheet))
  assert.equal(done.root.ap, 1)
  assert.match(done.root.skillUses![0].result!.detail!, /Manual result · Success/)
  assert.throws(() => resolveUse(done.root.skillUses![0], recipient, recipient.key, manual), /pending/)
})

for (const [kind, name] of [
  ['bane', 'Blind'],
  ['boon', 'Regenerate'],
]) {
  test('Cumulative ' + name + ' adds the full amount and preserves Static sources', () => {
    for (const cumulative of [false, true]) {
      const inner = tag(kind + '.' + name.toLowerCase())
      const s = skill(
        'Pulse',
        tag(kind === 'bane' ? 'effect.attack' : 'effect.bolster'),
        cumulative ? { ...tag(kind + '.cumulative-x', { X: name }), nestedTag: inner } : inner,
      )
      const { recipient } = receipt(s, 3)
      const apply = () => {
        const { use, input } = receipt(s, 3, recipient.key)
        recipient.sheet.play = resolveUse(use, recipient, 'caster', input).apply!(recipient.sheet.play)
        return conditionGroups(recipient.sheet.play.root.effects)[0].magnitude
      }
      assert.equal(apply(), 5)
      assert.equal(apply(), cumulative ? 10 : 6)
      if (!cumulative) continue
      const fixed = {
        ...recipient.sheet.play.root.effects[0],
        id: id(),
        static: true,
        current: 8,
        baseline: 8,
      }
      recipient.sheet.play.root.effects = [fixed]
      assert.equal(apply(), 13)
      assert.equal(apply(), 18)
      assert.equal(fixed.current, 8)
    }
  })
  test(
    'Trigger Tags · On ' + name + ' matches the specified Tag once across current and older wrappers',
    () => {
      const inner = tag(kind + '.' + name.toLowerCase())
      const reaction = skill('React', tag('trigger.on-x', { X: name }))
      reaction.function = 'Reaction'
      for (const wrap of ['delayed-n-x', 'cumulative-x']) {
        const wrapper = tag(kind + '.' + wrap, { N: '1', X: name })
        for (const t of [wrapper, { ...wrapper, nestedTag: inner }]) {
          const s = skill('Pulse', t, tag('damage.slashing'), tag('damage.fire'))
          const keys = eventTags(s, 'Fire')
          assert(!keys.includes('x:slashing'))
          assert(acceptsEvent(reaction, 'target', { source: 'actor', recipients: ['target'] }, s.id, keys))
          assert.equal(
            eventTags({ ...s, tags: [t, inner] }).filter((k) => k === 'x:' + name.toLowerCase()).length,
            1,
          )
        }
      }
    },
  )
}

test('Fortune and Misfortune X · a Damage Tag keeps its identity even when absent or sharing a Skill name', () => {
  const fire = tag('damage.fire')
  const other = skill('Fire', tag('effect.attack'), tag('damage.slashing'))
  const cut = skill('Cut', tag('effect.attack'), fire)
  for (const boon of [true, false]) {
    const x = tag((boon ? 'boon.fortune' : 'bane.misfortune') + '-x-damage-bane-boon', { X: 'Fire' })
    const { use, recipient, input } = receipt(
      skill('Fate', tag(boon ? 'effect.bolster' : 'effect.attack'), x),
      3,
    )
    assert.equal(use.options[0].target, effectTagTarget(fire))
    for (const skills of [[], [other], [other, cut]]) {
      recipient.sheet.sheet.skills = skills
      const row = previewUse(use, recipient, 'caster', input).results[0]
      assert(!row.needed && !row.field)
      const applied = resolveUse(use, recipient, 'caster', input).apply!(emptyPlay())
      const state = resolveCorePlay(applied, recipient.sheet.sheet).root
      const mode = (s: Skill) => evaluateRoll({ raw: 42, mode: 'Ordinary' }, 60, state, s).mode
      assert.equal(mode(other), 'Ordinary')
      assert.equal(mode(cut), boon ? 'Advantage' : 'Disadvantage')
    }
  }
})
