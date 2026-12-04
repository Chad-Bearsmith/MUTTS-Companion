import assert from 'node:assert/strict'
import test from 'node:test'
import { effectiveFatigue, missedInterval, restedEffects, restingDamage } from '../src/rest-rules.js'

// Damage & Defeat → Resting and Defeat Threshold.
test('Rest handles all four Health outcomes and bounds Damage Value',()=>{
  for(const [damage,limit,degrees,critical,expected] of [
    [30,90,12,false,18],[30,90,55,false,0],[30,90,0,false,30],
    [30,90,0,true,0],[30,90,-32,false,30],[30,90,-22,true,52],
    [30,40,-22,true,40],[30,null,-22,true,52]
  ])assert.equal(restingDamage(damage,limit,{degrees,critical}),expected)
})

test('R29 clears Fatigue of both durations and leaves the originating build and other Banes intact',()=>{
  const source=missedInterval([],[]).next
  const temporary={...source,id:'trail',source:'Trail',static:false,baseline:null,current:4}
  const disabled={...temporary,id:'camp',source:'Camp',active:false,current:100}
  const automatic={...source,id:'auto',source:'Custom Flaw',automatic:true,current:5,baseline:5}
  const amplify={...source,id:'amp',catalog:{...source.catalog,definitionId:'condition.bane.amplify-fatigue'},name:'Amplify Fatigue'}
  const saved=[source,temporary,disabled,amplify]
  const live=[...saved,automatic]
  assert.equal(effectiveFatigue(live),12)
  const cleared=restedEffects(saved,live)
  assert.deepEqual(cleared,[amplify,{...automatic,current:0}])
  assert.equal(effectiveFatigue(cleared),0)
  assert.equal(automatic.current,5)
})

test('Going Without Rest accumulates only the modified incoming amount, preserving source identity',()=>{
  const first=missedInterval([],[]).next
  assert.equal(first.current,10)
  const prior={...first,current:3}
  const reduce={...first,id:'reduce',kind:'Boon',name:'Reduce Fatigue',current:4,
    catalog:{...first.catalog,definitionId:'condition.boon.reduce-fatigue'}}
  const sources=[prior,reduce]
  const {next,increment}=missedInterval(sources,sources)
  assert.equal(increment,6)
  assert.deepEqual([next.id,next.current,next.baseline],[prior.id,9,16])
  assert.equal(prior.current,3)
})
