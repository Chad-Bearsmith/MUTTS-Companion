import test from 'node:test'
import {tag} from './activation-fixture.ts'
import {reactionEvents} from '../src/shared/targets.ts'
import assert from 'node:assert/strict'
import { emptyPlay } from '@mutts/core/domain/play'
import { isPlayState } from '@mutts/core/domain/play-validation'
import { emptySheet, type Skill } from '@mutts/core/domain/sheet'
import { coreReference, conditionPin } from '../src/library/core.ts'
import { fresh, makeTag } from '../src/library/stunting.ts'
import { conditionKey } from '../src/library/condition-groups.ts'
import { applyCommand, type Room } from '../src/shared/model.ts'

// SRD 40–41 · Selections, Multiple Targets (or Selections), Delay and Automatic.
function encounter(extra: string[]) {
  const room: Room = { revision: 1, round: 3, turn: null, actors: [], gmKey: 'gm', owners: {}, numbers: {} }
  const sheet = emptySheet(),
    play = emptyPlay()
  const skill: Skill = {
    id: crypto.randomUUID(),
    name: 'Cleanse',
    description: '',
    function: extra.includes('restriction.automatic') ? 'Reaction' : 'Action',
    total: 75,
    buildPoints: 125,
    tags: ['effect.remove-bane', ...extra].map((id) =>
      makeTag(coreReference.tags.find((t) => t.id === id)!, { N: '2' }, crypto.randomUUID()),
    ),
  }
  sheet.skills = [skill]
  play.root.ap = 5
  play.root.effects = ['Blind', 'Fatigue'].map((name) => ({
    id: crypto.randomUUID(),
    name,
    active: true,
    kind: 'Bane',
    source: 'Source',
    static: false,
    current: 8,
    baseline: null,
    catalog: { ...conditionPin, definitionId: 'condition.bane.' + name.toLowerCase() },
  }))
  const actor = {
    id: crypto.randomUUID(),
    name: 'Rowan',
    revision: 1,
    sheet,
    play,
    createdAt: '',
    updatedAt: '',
    targets: {},
    surprise: false,
    initiative: 1,
    tie: 0,
  }
  room.actors.push(actor)
  room.turn=actor.id
  const id = actor.id
  const picks = play.root.effects.map((e) => ({ target: id, group: conditionKey(e) }))
  const pay = {
    type: 'combat-pay' as const,
    id,
    skill: skill.id,
    targets: [id],
    payment: 'ap',
    pool: 'parent',
    assistedRemove: true as const,
    stunt: fresh(),
    damageId: '',
    picks,
  }
  const resolve = {
    type: 'resolve-removal' as const,
    id,
    skill: skill.id,
    ...picks[0],
    fdos: 23,
    table: false,
  }
  const use = () => actor.play.root.skillUses![0]
  return { room, actor, pay, resolve, use }
}
test('Multiremoval locks distinct groups before payment and spends once across success and failure', () => {
  const { room, actor, pay, resolve, use } = encounter(['unique.multiremoval'])
  assert.throws(() => applyCommand(room, 'gm', { ...pay, picks: [pay.picks[0], pay.picks[0]] }))
  applyCommand(room, 'gm', pay)
  assert.equal(actor.play.root.ap, 4)
  assert.equal(isPlayState(JSON.parse(JSON.stringify(actor.play)), actor.sheet), true)
  applyCommand(room, 'gm', resolve)
  assert.equal(actor.play.root.effects[0].current, 3)
  assert.equal(use().removal?.pending?.length, 1)
  assert.throws(() => applyCommand(room, 'gm', resolve))
  applyCommand(room, 'gm', { ...resolve, ...pay.picks[1], fdos: -2 })
  assert.equal(actor.play.root.effects[1].current, 8)
  assert.deepEqual(use().removalOutcomes?.map(r=>[r.group,r.failed]),[[pay.picks[0].group,false],[pay.picks[1].group,true]])
  assert.ok(isPlayState(structuredClone(actor.play),actor.sheet))
  assert.match(use().result!.detail!, /Failed/)
  assert.equal(actor.play.root.ap, 4)
})
test('Ordinary Remove permits at most one. Automatic selects every eligible condition without Multiremoval.', () => {
  const one = encounter([])
  assert.throws(() => applyCommand(one.room, 'gm', one.pay))
  applyCommand(one.room, 'gm', { ...one.pay, picks: [] })
  assert.ok(one.use().result)
  const auto = encounter(['restriction.automatic'])
  // A table declaration has no tracked trigger or AP pool.
  auto.room.turn=null
  auto.room.round=1
  auto.actor.play.root.ap=0
  applyCommand(auto.room, 'gm', { ...auto.pay, picks: [] })
  assert.equal(auto.use().removal?.pending?.length, 2)
})
test('Delayed declarations lock on use or once at release, including after a reload', () => {
  for (const deferred of [false, true]) {
    const { room, pay, use, resolve } = encounter(['restriction.delayed-n'])
    applyCommand(room, 'gm', {
      ...pay,
      targets: deferred ? [] : pay.targets,
      picks: deferred ? [] : [pay.picks[0]],
      timing: { when: '2', deferred },
    })
    assert.throws(() => applyCommand(room, 'gm', resolve))
    const release = {
      type: 'release-removal' as const,
      id: pay.id,
      skill: pay.skill,
      targets: pay.targets,
      picks: [pay.picks[1]],
    }
    assert.throws(()=>applyCommand(room,'gm',release),/timing/)
    use().turnsLeft=0
    applyCommand(room, 'gm', release)
    assert.throws(() => applyCommand(room, 'gm', release))
    assert.equal(use().removal?.pending?.[0].group, pay.picks[deferred ? 1 : 0].group)
  }
})

test('A late choice cannot remove a penalty from the original roll', async () => {
  const { removalTotal } = await import('../src/library/removal-declaration.ts')
  const { actor, pay } = encounter(['unique.delay'])
  const args = [67, actor.sheet.skills[0], actor.id, actor.play.root.effects] as const
  assert.equal(removalTotal(...args, [actor.id], [pay.picks[1]], false), 75)
  assert.equal(removalTotal(...args, [], [], true), 59)
})

// SRD Effect Tags → Recover, Remove Bane and Unique Tags → Multiremoval.
test('Recover and Multiremoval keep the same recipient and payment through the final resolution', () => {
  const { room, actor, pay, resolve, use } = encounter(['effect.recover', 'unique.multiremoval'])
  actor.play.root.damage = 30
  applyCommand(room, 'gm', { ...pay, difficulty: -5 })
  assert.equal(use().combat?.recovery, 'recover')
  assert.equal(isPlayState(JSON.parse(JSON.stringify(actor.play)), actor.sheet), true)
  const recovery = {
    type: 'combat-resolve' as const, id: actor.id, skill: pay.skill,
    input: {mode:'apply' as const, target: actor.id, bindings:{}, fdos:23},
  }
  assert.throws(() => applyCommand(room, 'gm', recovery))
  applyCommand(room, 'gm', resolve)
  applyCommand(room, 'gm', { ...resolve, ...pay.picks[1] })
  assert.equal(use().result, undefined)
  applyCommand(room, 'gm', recovery)
  assert.equal(actor.play.root.damage, 7)
  assert.equal(actor.play.root.ap, 4)
  assert.match(use().result!.detail!, /Blind.*Fatigue.*Recover/)
  assert.throws(() => applyCommand(room, 'gm', recovery))
})

test('two uses of one Skill retain separate declarations, target lists and receipts', () => {
  const { room, actor, pay, resolve } = encounter(['unique.multiremoval'])
  const first = crypto.randomUUID(), second = crypto.randomUUID()
  for (const useId of [first, second]) applyCommand(room, 'gm', { ...pay, useId })
  assert.equal(actor.play.root.ap, 3)
  assert.equal(Object.keys(actor.targets).length, 2)
  assert.ok(isPlayState(JSON.parse(JSON.stringify(actor.play)), actor.sheet))
  assert.throws(() => applyCommand(room, 'gm', { ...pay, useId: first }))
  assert.throws(() => applyCommand(room, 'gm', { ...resolve, useId: first, table: true }))
  for (const pick of pay.picks) applyCommand(room, 'gm', { ...resolve, ...pick, useId: first })
  assert.equal(actor.play.root.skillUses?.find(u => !u.result)?.useId, second)
  assert.equal(Object.keys(actor.targets).length, 1)
  assert.throws(() => applyCommand(room, 'gm', { ...resolve, useId: first }))
  assert.throws(() => applyCommand(room, 'gm', resolve))
  assert.throws(() => applyCommand(room, 'gm', { ...resolve, useId: second, table: true }))
  for (const pick of pay.picks) applyCommand(room, 'gm', { ...resolve, ...pick, useId: second })
  assert.equal(Object.keys(actor.targets).length, 0)
  assert.equal(actor.play.root.ap, 3)
})

test('Cooldown and Charges block separately until explicitly ignored for this use', () => {
  const {room, actor, pay} = encounter(['unique.multiremoval','unique.ignore','restriction.cooldown-2','restriction.charges'])
  const skill = actor.sheet.skills[0]
  const use = (...omit:string[]) => applyCommand(room, 'gm', {...pay, useId:crypto.randomUUID(), stunt:{tags:[],omit}})
  const id = (key:string) => skill.tags.find(tag => tag.reference?.definitionId === key)!.id
  const cooldown=id('restriction.cooldown-2'), charges=id('restriction.charges')
  use()
  assert.throws(() => use(), /Cooldown until Round 5/)
  use(cooldown)
  assert.throws(() => use(cooldown))
  assert.throws(() => use(charges), /Cooldown/)
  use(cooldown, charges)
  assert.equal(actor.play.root.trackers.find(t => t.skillId === skill.id)?.count, 0)
  room.round = 5
  assert.throws(() => use())
  use(charges)
  assert.equal(actor.play.root.ap, 1)
  assert.ok(isPlayState(JSON.parse(JSON.stringify(actor.play)), actor.sheet))
})

test('SRD 42 · Remove Bane preserves zero, successful and failed Final DoS for Reactions',()=>{
  for(const fdos of [74,0,-1]){
    const {room,actor,pay,resolve,use}=encounter([])
    const useId=crypto.randomUUID()
    room.round=3;room.turn=actor.id;room.actors[0].position=2
    applyCommand(room,'gm',{...pay,useId,picks:[pay.picks[0]],entry:{raw:fdos<0?98:23,mode:'Ordinary'}})
    const watch=(key:string)=>reactionEvents(room.actors,3,{name:'Watch',id:'w',function:'Reaction',total:50,buildPoints:null,description:'',
      tags:['trigger.on-remove-bane',key].map(id=>tag(id))},actor.id)
    assert.equal(watch('restriction.if-success').length,0)
    applyCommand(room,'gm',{...resolve,useId,fdos})
    assert.ok(use().result)
    assert.ok(isPlayState(actor.play,actor.sheet))
    assert.equal(watch('restriction.if-success').length,Number(fdos>=0))
    assert.equal(watch('restriction.if-failure').length,Number(fdos<0))
  }
})

// SRD 42 · Interpose and Selections. The original picks bind even when only
// one condition is present on the guard.
test('Interpose retains the original Remove groups and fails only the missing pick',async()=>{
  const {settleUnavailable}=await import('../src/library/pending-resolution.ts')
  const {room,actor,pay}=encounter(['unique.multiremoval'])
  const guard=structuredClone(actor)
  guard.id=crypto.randomUUID()
  guard.name='Knight'
  guard.play.root.effects.pop()
  const useId=crypto.randomUUID()
  applyCommand(room,'gm',{...pay,useId})
  const reaction=crypto.randomUUID()
  guard.play.root.skillUses=[{id:crypto.randomUUID(),useId:reaction,triggerId:useId,eventTags:['interposing','oppose'],
    declared:[actor.id],options:[],range:'any',result:{title:'Resolved',detail:''},
    combat:{remaining:[],total:30,tags:[],unreducable:false,history:[],
      resolved:[{id:actor.id,name:actor.name,summary:'Oppose',opposing:0,support:0,fdos:1,mode:'apply'}]}}]
  const actors=[actor,guard]
  const next=settleUnavailable(actor.play,actors,[],actor.id)
  const redirected=next.root.skillUses![0]
  assert.deepEqual(redirected.redirects,[{reaction,from:[actor.id],to:guard.id}])
  assert.deepEqual(redirected.removal?.targets,[guard.id])
  assert.deepEqual(redirected.removal?.pending?.map(p=>p.group),[pay.picks[0].group])
  assert.equal(redirected.removalOutcomes?.[0].failed,true)
  assert.match(redirected.removal!.history.join(' '),/Fatigue.*Failed/)
  assert.equal(settleUnavailable(next,actors,[],actor.id),next)
  assert.equal(isPlayState(next,actor.sheet),true)
})

test('Delay · deferred Remove restores each secondary effect after the last selection',()=>{
  for(const effect of ['effect.move','effect.support','opposition.oppose','opposition.defend']){
    const {room,actor,pay,resolve,use}=encounter(['restriction.delayed-n',effect])
    applyCommand(room,'gm',{...pay,targets:[],picks:[],timing:{when:'2',deferred:true}})
    use().turnsLeft=0
    applyCommand(room,'gm',{type:'release-removal',id:pay.id,skill:pay.skill,targets:pay.targets,picks:[pay.picks[0]]})
    applyCommand(room,'gm',resolve)
    assert.equal(use().result,undefined,effect)
    assert.deepEqual(use().combat?.remaining,pay.targets,effect)
    assert.equal(actor.play.root.ap,4)
  }
})

test('SRD 43 · one Compel selection per paid use, including deferred Remove and hosted release',()=>{
  for(const deferred of [true,false]){
    const {room,actor,pay,use}=encounter(['unique.delay','bane.compel'])
    const command={...pay,targets:deferred?[]:pay.targets,picks:deferred?[]:[pay.picks[0]],timing:{when:'End of next turn',deferred}}
    if(!deferred)assert.throws(()=>applyCommand(room,'gm',command),/compulsion/)
    applyCommand(room,'gm',{...command,compulsion:'Guard'})
    assert.equal(use().removal?.delay?.when,'Indefinitely')
    assert.equal(use().options[0].variable,deferred?undefined:'Guard')
    assert.equal(use().options[0].catalog?.definitionId,'condition.bane.compel-x')
    const release={type:'release-removal' as const,id:pay.id,skill:pay.skill,targets:pay.targets,picks:[pay.picks[0]]}
    if(deferred)assert.throws(()=>applyCommand(room,'gm',release),/compulsion/)
    applyCommand(room,'gm',{...release,compulsion:'  Flee  '})
    assert.equal(use().options[0].variable,deferred?'Flee':'Guard')
    assert.equal(actor.play.root.ap,4)
    assert.throws(()=>applyCommand(room,'gm',release))
    assert.ok(isPlayState(actor.play,actor.sheet))
  }
})
