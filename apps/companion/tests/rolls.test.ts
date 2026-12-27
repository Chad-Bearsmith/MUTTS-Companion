import test from 'node:test'
import assert from 'node:assert/strict'
import { emptyPlay, endScene, type Effect } from '@mutts/core/domain/play'
import { isPlayState } from '@mutts/core/domain/play-validation'
import { emptySheet, type Skill } from '@mutts/core/domain/sheet'
import { evaluateRoll, recordRoll, apGain, restDamage, initiativeScore } from '../src/library/rolls.ts'
import { conditionPin, coreReference } from '../src/library/core.ts'
import { makeTag } from '../src/library/stunting.ts'
import { paySkill, skillEffectOptions } from '../src/library/skill-use.ts'
import { prepareCombatUse, previewUse, resolveUse } from '../src/library/fdos.ts'
import { initiativeChange } from '../src/shared/model.ts'

function fortune(kind: Effect['kind'], target?: string): Effect {
  const name = kind === 'Boon' ? 'Fortune' : 'Misfortune'
  return {
    id: crypto.randomUUID(),
    kind,
    name,
    current: 2,
    static: false,
    active: true,
    baseline: null,
    source: 'Spell',
    ...(target && { target }),
    catalog: {
      ...conditionPin,
      definitionId: 'condition.' + kind.toLowerCase() + '.' + name.toLowerCase() + (target ? '-x' : ''),
    },
  }
}
test('Dice Rules and Fortune · a preview never spends a use, cancellation spends both matching effects once', () => {
  const sheet = emptySheet(),
    p = emptyPlay()
  p.root.effects = [fortune('Boon'), fortune('Bane', 'skill:health')]
  const r = evaluateRoll({ raw: 63, mode: 'Ordinary' }, 50, p.root, 'Stamina')
  assert.equal(r.die, 36)
  assert.equal(recordRoll(p, sheet, r, 'Stamina').play.root.effects[0].current, 1)
  assert.equal(p.root.effects[0].current, 2)
  const both = evaluateRoll({ raw: 63, mode: 'Ordinary' }, 50, p.root, 'Health')
  assert.equal(both.die, 63)
  assert.deepEqual(
    recordRoll(p, sheet, both, 'Health').play.root.effects.map((e) => e.current),
    [1, 1],
  )
  for (const raw of [-1, 0, 100.1, 101, NaN])
    assert.equal(evaluateRoll({ raw, mode: 'Ordinary' }, 50, p.root, 'Health').valid, false)
})
test('Start of Turn, Criticals, Rest and Initiative · signed results, AP and shared Universal marks', () => {
  const sheet = emptySheet(),
    p = emptyPlay()
  const roll = (raw: number) => evaluateRoll({ raw, mode: 'Ordinary' }, 50, p.root, 'Stamina')
  assert.deepEqual(
    [25, 24, 33, 51, 100].map((n) => apGain(roll(n))),
    [3, 4, 4, 2, 2],
  )
  assert.deepEqual(
    [35, 33, 51, 55].map((n) => restDamage(roll(n), 28)),
    [13, 0, 28, 33],
  )
  assert.deepEqual(
    [33, 50, 100].map((n) => initiativeScore(roll(n))),
    [34, 0, -100],
  )
  const next = recordRoll(p, sheet, roll(55), 'Stamina', undefined, 'Disadvantage').play
  assert.equal(evaluateRoll({ raw: 18, mode: 'Ordinary' }, 50, next.root, 'Stamina').die, 81)
  assert.deepEqual(
    next.root.improvement.map((m) => m.skillId),
    ['health', 'stamina'],
  )
  assert.ok(isPlayState(next, sheet))
  const locked = { ...next.root, defeated: true, recoveryLocked: true as const }
  assert.ok(isPlayState({ ...next, root: locked }, sheet))
  assert.equal(endScene(locked, false).recoveryLocked, undefined)
  assert.equal(endScene(locked, false).nextMode, undefined)
})
test('Initiative · host recomputes signed dice against the current revision, manual scores spend nothing', () => {
  const sheet = emptySheet(),
    play = emptyPlay()
  sheet.stamina.total = 50
  play.root.effects = [fortune('Boon')]
  const actor = { id: 'a', name: 'A', sheet, play, revision: 5, createdAt: '', updatedAt: '' }
  const entry = { id: 'a', initiative: 14, surprise: false, tie: 0, revision: 5, roll: { raw: 63, mode: 'Ordinary' } }
  assert.equal(initiativeChange(actor, entry)!(play).root.effects[0].current, 1)
  assert.throws(() => initiativeChange(actor, { ...entry, initiative: 15 })!(play))
  assert.throws(() => initiativeChange(actor, { ...entry, revision: 4 }))
  assert.equal(initiativeChange(actor, { ...entry, roll: undefined }), undefined)
})
test('Skill Tags · Hinder Attack is bound before resolution, even on a target without Attack', () => {
  const sheet = emptySheet(),
    play = emptyPlay()
  const skill: Skill = {
    id: crypto.randomUUID(),
    name: 'Dread',
    description: '',
    function: 'Action',
    total: 72,
    buildPoints: 125,
    tags: [
      makeTag(
        coreReference.tags.find((t) => t.id === 'bane.hinder-x-universal-or-category')!,
        { X: 'Attack' },
        crypto.randomUUID(),
      ),
    ],
  }
  sheet.skills = [skill]
  play.root.ap = 3
  const { combat } = prepareCombatUse(skill, { tags: [], omit: [] }, '', 72, ['a', 'b'])
  assert.ok(skillEffectOptions(skill)[0].target?.includes('effect.attack'))
  const paid = paySkill(play, skill, undefined, 'ap', 'parent', combat, undefined, crypto.randomUUID(), 1, 'Ordinary', {
    sheet,
    base: 72,
    entry: { raw: 38, mode: 'Ordinary' },
    ignored: [],
  })
  assert.ok(isPlayState(paid, sheet))
  const saved = paid.root.skillUses![0]
  assert.equal(saved.roll?.degrees, 34)
  const person = {
    key: 'a',
    name: 'Target',
    sheet: { id: 'a', name: 'A', sheet: emptySheet(), revision: 1, createdAt: '', updatedAt: '' },
  }
  const input = { mode: 'apply' as const, target: 'a', fdos: 34, bindings: {}, support: 5, opposing: 5 }
  const { results } = previewUse(saved, person, 'self', input)
  assert.equal(results[0].row.value, 7)
  assert.ok(!results[0].needed && !results[0].field)
  const result = resolveUse(saved, person, 'self', input).acknowledge(paid)
  assert.ok(isPlayState(result, sheet))
  assert.equal(result.root.skillUses![0].combat?.resolved?.[0].support, 5)
  assert.deepEqual(result.root.skillUses![0].combat?.remaining, ['b'])
})

test('Calculated Roll Mode distinguishes a situational choice from Fortune without spending it',()=>{
  const state=emptyPlay().root
  const roll=(mode:string)=>evaluateRoll({raw:63,mode},82,state,'Stamina')
  assert.equal(roll('Advantage').reason,'')
  state.effects=[{...fortune('Boon'),current:5}]
  assert.equal(roll('Ordinary').reason,'From Fortune 5')
  assert.equal(roll('Ordinary').degrees,46)
  assert.equal(roll('Advantage').degrees,46)
  assert.match(roll('Advantage').reason,/doesn’t stack/)
  const cancelled=roll('Disadvantage')
  assert.equal(cancelled.mode,'Ordinary')
  assert.equal(cancelled.degrees,19)
  assert.equal(cancelled.reason,'Disadvantage cancels Advantage from Fortune 5')
  assert.equal(state.effects[0].current,5)
  state.effects.push(fortune('Bane'))
  assert.equal(roll('Advantage').mode,'Ordinary')
  assert.match(roll('Ordinary').reason,/Fortune 5 · Misfortune 2 · Advantage and Disadvantage cancel/)
})
