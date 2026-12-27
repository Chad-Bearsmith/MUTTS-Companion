import test from 'node:test'
import assert from 'node:assert/strict'
import { emptyPlay } from '@mutts/core/domain/play'
import type { Skill } from '@mutts/core/domain/sheet'
import { targeting } from '@mutts/core/library/targeting'
import { tag } from './activation-fixture.ts'

const source = { key: 'me', side: 'red', zone: 1, state: emptyPlay().root }
const rows = [
  source,
  { ...source, key: 'friend' },
  { ...source, key: 'near', zone: 2, side: 'blue' },
  { ...source, key: 'far', zone: 3 },
]
function rules(...tags: Skill['tags']) {
  return targeting({ function: 'Action', tags } as Skill, source, rows)
}
test('Range Tags combine exact distances, include self in 0, and respect restrictions', () => {
  const r = rules(tag('range.distance-2'), tag('range.same-zone'))
  assert.equal(r.problem(['me']), '')
  assert.equal(r.problem(['friend']), '')
  assert.equal(r.problem(['near']), 'Out of Range')
  assert.equal(r.problem(['far']), '')
  assert.ok(r.problem(['friend', 'far']))
  assert.ok(rules(tag('restriction.others')).problem(['me']))
  assert.ok(rules(tag('restriction.if-target-wounded')).problem(['friend']))
  assert.ok(rules(tag('restriction.if-target-not-defeated')).problem(['near']))
})
test('Multiple Targets · zones, subsets, all occupants, optional self and Automatic', () => {
  const multi = rules(tag('unique.multitarget-n', { N: '1' }))
  assert.equal(multi.problem(['friend', 'me']), '')
  assert.ok(multi.problem(['friend', 'near']))
  const blast = tag('unique.explosive-n', { N: '1' })
  assert.deepEqual(rules(blast).expand(['friend']), ['friend'])
  assert.ok(rules(blast).problem(['me']))
  assert.deepEqual(rules(blast, tag('restriction.self-destructive')).expand(['friend']), ['friend', 'me'])
  assert.equal(rules(tag('restriction.automatic')).expand([]).length, 4)
})

test('Reactions use the recorded source and recipients unless Dynamic or Target Self applies', () => {
  const trigger = { source: 'near', recipients: ['friend'] }
  function reaction(...tags: Skill['tags']) {
    return targeting({ function: 'Reaction', tags } as Skill, source, rows, false, trigger)
  }
  assert.equal(reaction().problem(['far']), 'Outside Trigger')
  assert.equal(reaction(tag('restriction.source-only')).problem(['friend']), 'Outside Trigger')
  assert.equal(reaction(tag('restriction.source-only')).problem(['near']), '')
  assert.equal(reaction(tag('restriction.recipient-only')).problem(['near']), 'Outside Trigger')
  assert.equal(reaction(tag('restriction.recipient-only')).problem(['friend']), '')
  assert.equal(reaction(tag('unique.dynamic')).problem(['far']), '')
  assert.equal(reaction(tag('unique.target-self')).problem(['me']), '')
})
