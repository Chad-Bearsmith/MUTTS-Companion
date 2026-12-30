import test from 'node:test'
import assert from 'node:assert/strict'
import { emptyPlay } from '@mutts/core/domain/play'
import { isPlayState } from '@mutts/core/domain/play-validation'
import { emptySheet, type Skill, type ManualTag } from '@mutts/core/domain/sheet'
import { acceptsEvent, eventTags, linkKinds } from '@mutts/core/library/reactions'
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
  const prepared = prepareCombatUse(s, fresh(), s.tags.find(t=>t.category==='Damage')?.id ?? '', 60, targets)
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
    assert.deepEqual(linkKinds(use.eventTags), [key === 'effect.support' ? 'support' : 'opposing'])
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

import { readTextEntry } from '@mutts/core/library/text-entry'
import { relevantEvent } from '@mutts/core/library/reactions'
import { applyScheduled } from '../src/library/fdos.ts'

function imported(label:string, reaction=false) {
  const text='60 Echo '+(reaction?'[Reaction]':'[Action]')+' ['+label+']'
  const parsed=readTextEntry({text},1,new Map(),id,{})!
  assert.deepEqual(parsed.notes,[])
  return parsed.entry.tags[0]
}

test('Cumulative X and Delayed N X · both orders keep the trigger, timing and full amount',()=>{
  for(const [kind,name] of [['boon','Regenerate'],['bane','Blind']]){
    const ability=tag(kind==='boon'?'effect.bolster':'effect.attack')
    for(const text of ['Cumulative Delayed 1 '+name,'Delayed 1 Cumulative '+name]){
      const outer=imported(text)
      assert.ok(outer.nestedTag?.nestedTag)
      const s=skill('Pulse',ability,outer)
      const {saved,use,recipient,input,sheet}=receipt(s,3)
      const reaction=skill('React',imported('On '+name,true))
      reaction.function='Reaction'
      const keys=eventTags(s)
      assert.equal(keys.filter(k=>k==='x:'+name.toLowerCase()).length,1)
      assert.ok(acceptsEvent(reaction,'target',{source:'actor',recipients:['target']},s.id,keys))
      assert.equal(saved.root.ap,1)
      assert.ok(!use.result)
      const op=resolveUse(use,recipient,'caster',input)
      const done=op.acknowledge(saved)
      assert(isPlayState(done,sheet))
      assert.equal(done.root.ap,1)
      const combat=done.root.skillUses![0].combat!
      assert.equal(combat.scheduled!.length,1)
      const {effect,turnsLeft}=combat.scheduled![0]
      assert.equal(turnsLeft,1)
      assert.equal(effect.current,5)
      assert.ok(combat.cumulative!.includes(effect.id))
      const state=op.apply!(recipient.sheet.play).root
      assert.equal(state.effects.length,0)
      assert.equal(applyScheduled(state,effect,true).effects[0].current,5)
      state.effects.push({...effect,id:id()})
      assert.equal(conditionGroups(applyScheduled(state,effect,true).effects)[0].magnitude,10)
    }
  }
})

test('Tag Variables · TXT links On X, and unspecified N filters both eligibility and outcomes',()=>{
  for(const [template,actual,other] of [
    ['Use N Boost','Use 5 Boost','Use 5 Regenerate'],
    ['Exhausting N','Exhausting 2','Exhausting 3'],
    ['Delayed N Regenerate','Delayed 2 Regenerate','Delayed 2 Blind'],
    ['Cumulative Delayed N Regenerate','Cumulative Delayed 2 Regenerate','Cumulative Delayed 1 Regenerate'],
  ]){
    const s=skill('Pulse',imported(actual))
    const keys=eventTags(s)
    const event={source:'a',recipients:['b','c'],effects:[
      {keys:['x:'+actual.toLowerCase()],target:'b',failed:false},
      {keys:['x:other'],target:'c',failed:true},
    ],outcomes:{success:['b'],failure:['c']}}
    for(const x of [template,actual]){
      const reaction=skill('React',imported('On '+x,true))
      reaction.function='Reaction'
      assert.equal(reaction.tags[0].reference?.definitionId,'trigger.on-x')
      assert.ok(acceptsEvent(reaction,'b',event,s.id,keys),x)
      assert.deepEqual(relevantEvent(reaction,event).outcomes,{success:['b'],failure:[]})
    }
    const wrong=skill('Other',tag('trigger.on-x',{X:other}))
    assert.equal(acceptsEvent(wrong,'b',event,s.id,keys),false)
  }
  for (const text of ['On My Custom Thing','On Use N X']) {
    const manual=readTextEntry({text:'60 Echo [Reaction] ['+text+']'},1,new Map(),id,{})!
    assert.equal(manual.entry.tags[0].reference,undefined)
  }
})

test('Fortune and Misfortune · a parameterized Tag survives TXT and payment without selecting a namesake',()=>{
  for(const boon of [true,false])for(const name of ['Boost Attack','Delayed 1 Regenerate','Delayed N Regenerate','Cumulative Delayed N Regenerate']){
    const t=imported((boon?'Fortune ':'Misfortune ')+name)
    const {recipient,input,use}=receipt(skill('Fate',tag(boon?'effect.bolster':'effect.attack'),t),3)
    const unrelated=skill(name,tag('effect.attack'),tag('damage.slashing'))
    recipient.sheet.sheet.skills=[unrelated]
    const state=resolveUse(use,recipient,'caster',input).apply!(emptyPlay()).root
    const mode=(s:Skill)=>evaluateRoll({raw:42,mode:'Ordinary'},60,state,s).mode
    assert.equal(mode(unrelated),'Ordinary')
    assert.equal(mode(skill('Actual',imported(name.replace(' N ',' 1 ')))),boon?'Advantage':'Disadvantage')
    if(name==='Delayed 1 Regenerate')assert.equal(mode(skill('Other',imported('Delayed 2 Regenerate'))),'Ordinary')
  }
})

import { coreReference, conditionPin } from '../src/library/core.ts'
import { skillWarnings } from '@mutts/core/library/build-warnings'
import { skillCost, tagNeedsValue } from '@mutts/core/library/build-cost'

test('Owner review · preserve a repeated modifier without double pricing or silently stacking it',()=>{
  for(const label of ['Delayed 1 Delayed 2 Regenerate','Cumulative Delayed 2 Cumulative Regenerate']){
    const t=imported(label)
    const s=skill('Echo',tag('effect.bolster'),t,tag('range.self'))
    assert.ok(skillWarnings(coreReference,s).some(w=>w.includes('Review repeated')))
    assert.equal(skillCost(coreReference,s).lines.find(l=>l.id===t.id)?.amount,null)
    assert.ok(t.nestedTag?.nestedTag)
  }
  const t=imported('Delayed 1 Cumulative Regenerate')
  const s=skill('Echo',tag('effect.bolster'),t,tag('range.self'))
  assert.equal(skillCost(coreReference,s).lines.find(l=>l.id===t.id)?.amount,60)
  assert.deepEqual(skillWarnings(coreReference,s),[])
})

test('If Success and If Failure use the wrapped condition result independently of Damage',()=>{
  for(const blindFails of [false,true]){
    const s=skill('Strike',tag('effect.attack'),tag('damage.slashing'),imported('Cumulative Delayed 1 Blind'),tag('range.any'))
    const {saved,use,recipient,input}=receipt(s,3)
    recipient.sheet.play.root.effects.push({id:id(),kind:'Boon',name:blindFails?'Reduce Bane':'Reduce X',
      variable:blindFails?undefined:'Slashing',source:'Ward',current:30,baseline:null,static:false,active:true,
      catalog:{...conditionPin,definitionId:blindFails?'condition.boon.reduce-bane':'condition.boon.reduce-x'}})
    const done=resolveUse(use,recipient,'caster',input).acknowledge(saved)
    const results=done.root.skillUses![0].combat!.resolved![0].effects!
    const event={source:'caster',recipients:['target'],outcomes:{success:['target'],failure:['target']},
      effects:results.map(r=>({...r,target:'target'}))}
    for(const X of ['Blind','Delayed 1 Blind','Cumulative Delayed N Blind']){
      const reaction=skill('Reply',tag('trigger.on-x',{X}))
      const expected=blindFails?{success:[],failure:['target']}:{success:['target'],failure:[]}
      assert.deepEqual(relevantEvent(reaction,event).outcomes,expected)
      // Before build 207 only the innermost name was on the outcome.
      const legacy=event.effects.map(e=>({...e,keys:e.keys.filter(k=>!/^x:(delayed|cumulative) /.test(k))}))
      assert.deepEqual(relevantEvent(reaction,{...event,effects:legacy}).outcomes,expected)
      if(X!=='Blind'){
        const duplicate={...legacy.find(e=>e.keys.includes('bane'))!,failed:!blindFails}
        assert.deepEqual(relevantEvent(reaction,{...event,effects:[...legacy,duplicate]}).outcomes,{success:[],failure:[]})
      }
    }
  }
})

test('Tag Variables · editor bindings match TXT through Cumulative, including optional reference N',()=>{
  const child=tag('boon.delayed-n-x',{N:'2',X:'Regenerate'})
  const structured={...tag('boon.cumulative-x',{X:'Delayed N X'}),nestedTag:child}
  const fate={...tag('boon.fortune-x-damage-bane-boon',{X:'Cumulative X'}),nestedTag:structured}
  const on={...tag('trigger.on-x',{X:'Cumulative X'}),nestedTag:structured}
  assert.equal(effectTagTarget(structured),effectTagTarget(imported('Cumulative Delayed 2 Regenerate')))
  for(const n of ['2','']){
    child.variables.find(v=>v.name==='N')!.value=n
    assert.equal(tagNeedsValue(coreReference,structured),!n)
    for(const ref of [fate,on])assert.equal(tagNeedsValue(coreReference,ref),false)
    const {recipient,input,use}=receipt(skill('Fate',tag('effect.bolster'),fate),3)
    const state=resolveUse(use,recipient,'caster',input).apply!(emptyPlay()).root
    const mode=(name:string)=>evaluateRoll({raw:42,mode:'Ordinary'},60,state,skill('Test',imported(name))).mode
    assert.equal(mode('Cumulative Delayed 2 Regenerate'),'Advantage')
    assert.equal(mode('Cumulative Delayed 3 Regenerate'),n?'Ordinary':'Advantage')
    assert.equal(mode('Cumulative Delayed 2 Boost Attack'),'Ordinary')
  }
  child.variables.find(v=>v.name==='X')!.value=''
  assert.equal(tagNeedsValue(coreReference,fate),true)
})
