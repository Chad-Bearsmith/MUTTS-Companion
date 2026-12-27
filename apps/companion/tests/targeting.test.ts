import test from 'node:test'
import assert from 'node:assert/strict'
import { emptyPlay } from '@mutts/core/domain/play'
import type { Skill } from '@mutts/core/domain/sheet'
import { targeting } from '@mutts/core/library/targeting'
import { tag } from './activation-fixture.ts'
import { acceptsEvent, eventTags } from '@mutts/core/library/reactions'
import { paySkill } from '../src/library/skill-use.ts'
import { isPlayState } from '@mutts/core/domain/play-validation'
import { example } from './activation-fixture.ts'
import { reactionEvents } from '../src/shared/targets.ts'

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

const counter = (...ids:string[]): Skill => ({
  id:crypto.randomUUID(), name:'Counter', description:'', buildPoints:100, total:50,
  function:'Reaction', tags:ids.map(id=>tag(id)),
})

test('Reaction Skills · automatic selection needs a trigger and respects its participants', () => {
  const skill=counter('trigger.on-move','restriction.automatic')
  const manual=targeting(skill,source,rows)
  assert.deepEqual(manual.expand([]),[])
  assert.equal(manual.problem(['friend','near']),'')
  const trigger={source:'near',recipients:['near']}
  assert.deepEqual(targeting(skill,source,rows,false,trigger).expand([]),['near'])
})

test('Trigger Tags · type, initiator, recipient and self-trigger are independent checks', () => {
  const move={source:'me',recipients:['me']}
  const event={source:'near',recipients:['me']}
  const s=counter('trigger.on-reaction','restriction.reactive')
  assert.equal(acceptsEvent(s,'me',move,undefined,['other','move']),false)
  assert.equal(acceptsEvent(s,'me',event,undefined,['other','move']),false)
  assert.equal(acceptsEvent(s,'me',event,s.id,eventTags(s)),true)
  const self=counter('trigger.on-action','trigger.on-reaction','restriction.self-active')
  assert.equal(acceptsEvent(self,'me',move,self.id,eventTags(self)),false)
  assert.equal(acceptsEvent(self,'me',move,'other',['action']),true)
  assert.equal(acceptsEvent(self,'me',event,'other',['action']),false)
  for (const [id, expected] of [['if-targeted',true],['if-not-targeted',false]] as const) {
    assert.equal(acceptsEvent(counter('trigger.on-all','restriction.'+id),'me',event,'other',['action']),expected)
  }
})

test('Reaction Skills · one payment per Skill and recorded event even after another receipt replaces it', () => {
  const actor=example(),skill=counter('trigger.on-move','effect.move','range.any')
  actor.sheet.skills.push(skill)
  const row={...actor,review:{lastMove:{round:3,revision:1}}}
  const [move]=reactionEvents([row],3,skill,row.id)
  const pay=(id:string)=>paySkill(row.play,skill,undefined,'ap','parent',undefined,undefined,
    crypto.randomUUID(),3,'Ordinary',undefined,[row.id],move.trigger,id)
  row.play=pay(move.id)
  assert.deepEqual(reactionEvents([row],3,skill,row.id),[])
  row.play=pay('another')
  assert.equal(isPlayState(row.play,row.sheet),true)
  assert.throws(()=>pay(move.id),/trigger/)
  assert.equal(row.play.root.ap,1)
})

test('Environmental Zones · any covered Zone at an exact allowed distance qualifies', () => {
  const skill={function:'Action',tags:[tag('effect.remove-bane'),tag('range.distance-1')]} as Skill
  const from={key:'me',zone:4}
  const check=(coverage:number[])=>targeting(skill,from,[{key:'ground',zone:3,coverage}]).problem(['ground'])
  assert.equal(check([2]),'Out of Range')
  assert.equal(check([4]),'Out of Range')
  assert.equal(check([2,3]),'')
  assert.equal(check([5]),'')
})
