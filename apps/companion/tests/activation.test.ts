import test from 'node:test'
import assert from 'node:assert/strict'
import { activate, activationGroups } from '@mutts/core/library/activation'
import { emptyIndependentBuild } from '@mutts/core/domain/sheet'
import { emptyPlay, entityPlay } from '@mutts/core/domain/play'
import { resolveCorePlay } from '../src/library/core.ts'
import { cleanupPlay } from '../src/library/session-improvement.ts'
import { applyCommand, type Room } from '../src/shared/model.ts'
import { example, tag } from './activation-fixture.ts'

// SRD · Unique Tags → Activated. Restriction Tags → X Activation.
test('declare by source, pay only on enabling, freeze inactive Magnitudes and never generate a use', () => {
  const {sheet,play} = example()
  const [free,paid] = activationGroups(sheet,play)
  const choice = {pool:'parent',selected:[free.boons[0].id]}
  assert.equal(play.root.effects.filter(e=>e.active).length,0)
  const deployed = activate(sheet,play,undefined,choice)
  assert.throws(()=>activate(sheet,play,undefined,{...choice,selected:[paid.boons[0].id]}))
  const enable = {pool:'parent',skill:paid.skill.id,selected:paid.boons.map(b=>b.id)}
  const enabled = activate(sheet,deployed,undefined,enable)
  assert.equal(enabled.root.ap,1)
  assert.equal(enabled.root.skillUses,undefined)
  assert.equal(enabled.root.effects.filter(e=>e.active).length,3)
  enabled.root.effects[2].current = 2
  const off = activate(sheet,enabled,undefined,{...enable,selected:[]})
  assert.equal(off.root.ap,1)
  assert.throws(()=>activate(sheet,off,undefined,enable))
  assert.equal(resolveCorePlay(cleanupPlay(off,sheet,true),sheet).root.effects[2].current,2)
  assert.deepEqual(activate(sheet,enabled,undefined,choice),off)
  assert.equal(activate(sheet,off,undefined,{...choice,skill:free.skill.id,selected:[]}).root.ap,1)
})

test('Charges, Draining, Use and If Wounded apply once per enabling action, with no default AP cost', () => {
  for (const id of ['charges','draining-n','use-n-x','if-wounded']) {
    const {sheet,play} = example(tag('restriction.'+id,{N:'2',X:'Regenerate'}))
    const paid = activationGroups(sheet,play)[1]
    const choice = {pool:'parent',skill:paid.skill.id,selected:paid.boons.map(b=>b.id)}
    if (id==='if-wounded' || id==='use-n-x') assert.throws(()=>activate(sheet,play,undefined,choice))
    play.root.damage = 1
    const source = play.root.effects[1]
    source.active = true
    const result = activate(sheet,play,undefined,choice)
    assert.equal(result.root.ap,3)
    assert.equal(result.root.damage,id==='draining-n'?3:1)
    if (id==='charges') assert.equal(result.root.trackers[0].count,1)
    assert.equal(result.root.effects[1].current,source.current-(id==='use-n-x'?2:0))
  }
})

test('Shared Activation spends split AP and changes only the Independent’s Boons', () => {
  const {sheet} = example()
  sheet.skills[1].tags.push(tag('unique.shared'))
  const owner = { function:'Independent' as const,id:crypto.randomUUID(),name:'Wolf',description:'',buildPoints:50,
    total:25,entity:emptyIndependentBuild(),tags:[tag('independent.autonomous-n',{N:'1'})] }
  sheet.skills.push(owner)
  const play = resolveCorePlay(emptyPlay(),sheet)
  play.root.ap = entityPlay(play,owner.id).ap = 1
  const [group] = activationGroups(sheet,play,owner)
  const next = activate(sheet,play,owner,{skill:group.skill.id,pool:'split/1',selected:[group.boons[0].id]})
  assert.equal(next.root.ap,0)
  assert.equal(entityPlay(next,owner.id).ap,0)
  assert.equal(entityPlay(next,owner.id).effects[0].active,true)
  assert.ok(next.root.effects.every(e=>!e.active))
})

test('hosted combat validates ownership, revision, deployment and direct play edits', () => {
  const actor = {...example(),targets:{},initiative:1,tie:0,surprise:false}
  const id = actor.id
  const room: Room = {revision:1,round:1,turn:null,actors:[actor],gmKey:'gm',owners:{[id]:'seat'},numbers:{}}
  const [free,paid] = activationGroups(actor.sheet,actor.play)
  const choice = {skill:paid.skill.id,pool:'parent',selected:[paid.boons[0].id]}
  const cmd = {type:'activation' as const,id,revision:1,choice}
  assert.throws(()=>applyCommand(room,'other',cmd))
  const forged = structuredClone(actor.play)
  forged.root.ap = 0
  forged.root.effects[2].active = true
  assert.throws(()=>applyCommand(room,'seat',{type:'play',id,play:forged}),/Activated/)
  applyCommand(room,'seat',cmd)
  assert.equal(actor.play.root.ap,1)
  assert.throws(()=>applyCommand(room,'seat',cmd))
  assert.throws(()=>applyCommand(room,'gm',{type:'position',id,position:2}),/Deployment/)
  room.turn=id
  applyCommand(room,'seat',{type:'turn-task',action:'deploy',round:1,id,revision:actor.revision,
    placement:{zone:2,children:{}},choice:{pool:'parent',selected:[free.boons[1].id]}})
  assert.deepEqual(actor.play.root.effects.filter(e=>e.active).map(e=>e.id),[free.boons[1].id])
  assert.equal(actor.play.root.ap,0)
})

test('End Scene and End Session deactivate only the restricted Passive without another payment',()=>{
 const {sheet,play}=example()
 const [ordinary,restricted]=activationGroups(sheet,play)
 const base=activate(sheet,play,undefined,{pool:'parent',selected:[ordinary.boons[0].id]})
 const on=activate(sheet,base,undefined,{pool:'parent',skill:restricted.skill.id,selected:restricted.boons.map(b=>b.id)})
 for(const endSession of [false,true]){
   const reopened=resolveCorePlay(cleanupPlay(on,sheet,endSession),sheet)
   assert.deepEqual(reopened.root.effects.map(e=>e.active),[true,false,false,false])
   assert.equal(on.root.effects.filter(e=>e.active).length,3)
   reopened.root.ap=1
   assert.throws(()=>activate(sheet,reopened,undefined,{pool:'parent',skill:restricted.skill.id,selected:restricted.boons.map(b=>b.id)}))
 }
})
