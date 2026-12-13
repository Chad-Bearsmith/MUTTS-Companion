import { isPlayState } from '@mutts/core/domain/play-validation'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { emptySheet } from '@mutts/core/domain/sheet'
import type { IndependentSkill } from '@mutts/core/domain/sheet'
import { editEntity, emptyPlay, entityPlay } from '@mutts/core/domain/play'
import { coreReference, corePin, conditionPin } from '@mutts/core/library/official-rules'
import { tagSnapshot } from '@mutts/core/library/reference'
import { resolveCorePlay } from '../src/library/core.ts'
import { downtimePlan } from '../src/library/downtime.ts'
import { trainingOptions } from '../src/library/session-improvement.ts'

test('R25/R29 missed Intervals use each Independent’s own modifiers and skip Reset', () => {
  const sheet = emptySheet()
  const ally: IndependentSkill = { id: 'ally', name: 'Ally', function: 'Independent', buildPoints: 70, description: '', total: null, tags: [],
    entity: { flawAllowance: null, flaws: [], skills: [{ id: 'ward', name: 'Ward', function: 'Passive', description: '', buildPoints: 100, magnitude: 20, remainder: 0, tags: [] }] } }
  const reset = coreReference.tags.find(tag => tag.id === 'independent.reset')!
  sheet.skills = [ally, { ...ally, id: 'reset', entity: undefined, tags: [{ id: 'tag', label: 'Reset', category: 'Independent', variables: [],
    reference: { ...corePin, definitionId: reset.id, snapshot: tagSnapshot(reset, '') } }] }]
  const play = editEntity(emptyPlay(), 'ally', s => ({ ...s, effects: [{ id: 'reduce', name: 'Reduce Fatigue', kind: 'Boon', active: true,
    source: 'Charm', static: true, current: 4, baseline: 4, catalog: { ...conditionPin, definitionId: 'condition.boon.reduce-fatigue' } }] }))
  const once = downtimePlan(sheet, play, 'Owner', false)
  const twice = downtimePlan(sheet, once.projected, 'Owner', false)
  assert.deepEqual(twice.rows.map(row => row.interval?.baseline), [20, 12, undefined])
  assert.equal(twice.rows[2].skipped, true)
  const rest = downtimePlan(sheet, twice.projected, 'Owner', true)
  assert.equal(rest.projected.root.effects.length, 0)
  assert.deepEqual(entityPlay(rest.projected, 'ally').effects.map(effect => effect.id), ['reduce'])
  assert.equal(trainingOptions(sheet, play).find(option => option.label === 'Ally · Ward')?.price, 10)
})

test('Training uses invested BP brackets and omits marked, resolved and No Improvement Skills', () => {
  const sheet = emptySheet()
  const play = emptyPlay()
  for (const [bp, price] of [[99, 2], [100, 10], [149, 10], [150, 50], [200, 250]]) {
    sheet.health.buildPoints = bp
    assert.equal(trainingOptions(sheet, play).find(row => row.skillId === 'health')?.price, price)
  }
  const blocked = coreReference.tags.find(tag => tag.id === 'reward-restriction.no-improvement')!
  sheet.skills.push({ id: 'fixed', name: 'Fixed', description: '', function: 'Action', total: 80, buildPoints: 80, tags: [
    { id: 'reward', label: blocked.label, category: 'Restriction', variables: [], reference: {
      ...corePin, definitionId: blocked.id, snapshot: tagSnapshot(blocked, '') } },
  ] })
  play.root.improvement = [{ skillId: 'health', name: 'Health', status: 'pending' }, { skillId: 'stamina', name: 'Stamina', status: 'resolved' }]
  assert.deepEqual(trainingOptions(sheet, play), [])
  sheet.sheetType = 'enemy'
  assert.deepEqual(trainingOptions(sheet, emptyPlay()), [])
})

test('Rest clears temporary and Flaw-sourced Fatigue before Health, including at zero Damage', () => {
  const sheet = emptySheet()
  sheet.health.buildPoints = 60
  sheet.flaws.push({ id: 'tired', name: 'Tired', description: '', flawPoints: null, magnitude: 5, tags: [],
    bane: { id: 'tired-tag', label: 'Fatigue', category: 'Bane', variables: [], cost: null } })
  const saved = emptyPlay()
  saved.notes = 'Before the journey'
  saved.root.effects.push({ id: 'trail', name: 'Fatigue', kind: 'Bane', source: 'Trail', active: true, static: false, current: 3, baseline: null })
  const current = resolveCorePlay(saved, sheet)
  assert.equal(current.root.effects.find(effect => effect.automatic)?.current, 5)
  const result = downtimePlan(sheet, current, 'Owner', true)
  assert.equal(result.rows[0].health, 60)
  assert.equal(result.rows[0].damage, 0)
  assert.deepEqual(result.projected.root.effects.map(effect => [effect.source, effect.current, effect.baseline]), [['Tired', 0, 5]])
  assert.equal(result.projected.notes, saved.notes)
})

test('R25 missed Intervals keep one portable Fatigue source through Build and exchange', () => {
  const sheet = emptySheet()
  const once = downtimePlan(sheet, emptyPlay(), 'Owner', false).projected
  assert.ok(isPlayState(once, sheet))
  const twice = downtimePlan(sheet, once, 'Owner', false).projected
  assert.equal(twice.root.effects.length, 1)
  assert.equal(twice.root.effects[0].id, once.root.effects[0].id)
  assert.ok(isPlayState(twice, sheet))
  once.root.effects[0].id = 'downtime:missed-rest:character'
  const repaired = downtimePlan(sheet, once, 'Owner', false).projected
  assert.ok(isPlayState(repaired, sheet))
  assert.equal(repaired.root.effects[0].baseline, 20)
})

test('Extended Downtime trains repeatedly across price brackets, independently of session marks', async () => {
  const {trainingActivities,improvementResult} = await import('@mutts/core/library/training')
  const {payForTraining,applyAward} = await import('../src/library/session-improvement.ts')
  const sheet = emptySheet(), play = emptyPlay()
  sheet.health.buildPoints = 99
  play.wealth = 12
  play.root.improvement.push({name:'Health',skillId:'health',status:'pending'})
  for (const [bp,activities] of [[99,1],[100,2],[149,2],[150,10],[200,50]]) assert.equal(trainingActivities(bp),activities)
  const first = trainingOptions(sheet,play,true).find(r=>r.skillId==='health')!
  const paid = payForTraining(sheet,play,[first],true)
  applyAward(sheet,'','health',improvementResult(99,99).bp)
  assert.throws(()=>payForTraining(sheet,paid,[first],true))
  const next = trainingOptions(sheet,paid,true).find(r=>r.skillId==='health')!
  assert.equal(next.before,102)
  const after = payForTraining(sheet,paid,[next],true)
  assert.equal(after.wealth,0)
  assert.deepEqual(after.root.improvement,play.root.improvement)
  assert.throws(()=>payForTraining(sheet,after,[next],true))
  assert.throws(()=>improvementResult(101,99))
})

test('Compel and Controlled ties allow a choice and reduce every active unprotected source for that Bane', async () => {
  const {priorityChoices,fulfillPriority} = await import('../src/library/priority.ts')
  const effects = ['Stay','Go','Move','Control'].map((variable,i)=>({
    id:variable,name:'Bane',kind:'Bane' as const,current:i===2?1:3,baseline:null,active:true,static:false,source:'Test',variable,
    catalog:{...conditionPin,definitionId:i===3?'condition.bane.controlled-by-x':'condition.bane.compel-x'}
  }))
  const [first,other] = priorityChoices(effects)
  assert.equal(first.choices.length,2)
  assert.equal(other.choices.length,1)
  const next=fulfillPriority(effects,first.choices[1].key,new Set(['Stay']))
  assert.deepEqual(next.map(e=>e.current),[3,2,3])
  assert.equal(fulfillPriority(next,first.choices[1].key,new Set()),next)
})
