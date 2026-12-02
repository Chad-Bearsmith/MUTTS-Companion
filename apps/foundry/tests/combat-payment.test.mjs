import assert from 'node:assert/strict'
import {test} from 'node:test'
import {navigateSurprise, phaseAt, roundSchedule} from '../src/combat-phases.js'
import {defaultPayment, preparePayment} from '../src/payment.js'

test('Combat Rounds · Deployment, optional Surprise, and native forward/backward navigation',()=>{
  const combat={getFlag:()=>roundSchedule(['b','d']),turns:['a','b','c','d','e'].map(id=>({id,actor:{}})),
    settings:{},getTimeDelta:()=>5}
  function navigate(round,turn,direction){
    const data={round,turn}
    navigateSurprise(combat,data,{direction,worldTime:{}})
    return [data.round,data.turn]
  }
  assert.deepEqual(navigate(2,0,1),[2,1])
  assert.deepEqual(navigate(2,2,1),[2,3])
  assert.deepEqual(navigate(2,4,1),[3,0])
  assert.deepEqual(navigate(2,4,-1),[2,3])
  assert.deepEqual(navigate(2,0,-1),[1,4])
  combat.settings.skipDefeated=true
  combat.turns[1].isDefeated=true
  assert.deepEqual(navigate(2,0,1),[2,3])
  combat.getFlag=()=>roundSchedule([])
  assert.equal(phaseAt(combat,1).mode,'deployment')
  assert.equal(phaseAt(combat,2).mode,'normal')
  assert.equal(phaseAt(combat,10).mode,'normal')
})

test('Action Points · base cost, Exhausting, N Free and independent non-AP costs',async()=>{
  const combat={id:'fight',getFlag:()=>roundSchedule([]),round:1}
  for(const fn of ['Action','Reaction','Expertise']){
    const roll={fn,skillId:'a',roller:'Actor.a',deployment:true,innate:true,
      costs:[{kind:'counter',freeUse:true,counter:'free'},{kind:'damage'}],degrees:-10}
    await preparePayment(roll,[combat])
    assert.equal(roll.payment.amount,1)
    assert.equal(roll.payment.counter,'free')
    assert.deepEqual(roll.costs,[{kind:'damage'}])
    assert.equal(!!roll.payment.innate,fn==='Reaction')
    assert.equal(!!roll.payment.deployments?.length,fn==='Action')
  }
  const exhausting={fn:'Reaction',costs:[{kind:'ap',amount:3}]}
  await preparePayment(exhausting,[combat])
  assert.deepEqual(exhausting.payment,{amount:3})
  for(const [fn,encounters] of [['Universal',[combat]],['Untrained',[combat]],['Expertise',[]],['Action',[]]]){
    const roll={fn}
    await preparePayment(roll,encounters)
    assert.equal(roll.payment,undefined)
  }
})

test('Payment preselects a remaining Free Use before the first affordable AP pool',()=>{
  const ap={id:'ap/Actor.a',doc:{}},free={id:'free'},paid={id:'paid'}
  assert.equal(defaultPayment([ap,free,paid]),free)
  assert.equal(defaultPayment([{...ap,disabled:true},free,paid]),free)
  assert.equal(defaultPayment([ap,{...free,disabled:true},paid]),ap)
  assert.equal(defaultPayment([ap,paid]),ap)
  assert.equal(defaultPayment([{...ap,disabled:true},{...free,disabled:true},paid]),undefined)
})
