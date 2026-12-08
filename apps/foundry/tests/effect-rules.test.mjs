import assert from 'node:assert/strict'
import {test} from 'node:test'
import {groupMagnitude} from '@mutts/core/library/skill-totals'
import {catalog} from '../src/exchange.ts'
import {cumulativeSource,fortuneGroups,fortuneMode,frozen,movement} from '../src/effect-rules.js'

function condition(kind,rule,label,variable){
  return {current:2,active:true,kind,variable,name:label,catalog:{packId:catalog.id,contentVersion:catalog.contentVersion,
    rulesRevision:catalog.rulesRevision,definitionId:'condition.'+kind.toLowerCase()+'.'+rule}}
}
test('Move converts Final DoS to Combat Zones before Immobile prevents the attempted distance',()=>{
  assert.deepEqual(movement(26,2,1),{max:2,prevented:1,moved:1})
  assert.deepEqual(movement(26,1,4),{max:2,prevented:1,moved:0})
  assert.deepEqual(movement(26,3,0),{max:2})
  assert.deepEqual(movement(-1,0,2),{max:0,prevented:0,moved:0})
  assert.deepEqual(movement(150,6,5),{max:6,prevented:5,moved:1})
  assert.deepEqual(movement(200,8,4),{max:8,prevented:4,moved:4})
})
test('Inactivate freezes a matching Boon on receipt and excludes inactive blockers',()=>{
  const ward=condition('Boon','z','Z','Ward'),block=condition('Bane','inactivate-x','Inactivate X','Ward')
  assert.ok(frozen(ward,[block]))
  assert.equal(frozen(ward,[{...block,eligibility:'inactive'}]),false)
  assert.equal(frozen({...ward,variable:'Signal'},[block]),false)
})
test('Fortune and Misfortune consider matching Skills and Tags and cancel opposite modes',()=>{
  const group=first=>({first,value:2})
  const fortune=group(condition('Boon','fortune','Fortune'))
  const blind=group(condition('Bane','misfortune-x','Misfortune X','Fire'))
  assert.equal(fortuneMode(fortuneGroups([fortune,blind],{tags:['Fire']})),'ordinary')
  assert.equal(fortuneMode(fortuneGroups([fortune,blind],{tags:['Cold']})),'advantage')
  assert.equal(fortuneMode(fortuneGroups([blind],{tags:['Fire']})),'disadvantage')
  assert.equal(fortuneMode(fortuneGroups([fortune,blind],{tags:['Fire'],unerring:true})),'advantage')
})
test('Cumulative adds exactly the incoming Magnitude across existing temporary and stackable Static sources',()=>{
  const temp={current:2,static:false},fixed={current:8,static:true,stackable:true}
  for(const existing of [[temp],[temp,fixed],[temp,fixed,{...fixed,current:4}]]){
    for(const n of [1,4,15]){
      const goal=groupMagnitude(existing)+n
      assert.equal(groupMagnitude([...existing,{...temp,current:cumulativeSource(existing,n,false)}]),goal)
      assert.equal(groupMagnitude([{...temp,current:cumulativeSource(existing,n,true)},...existing.slice(1)]),goal)
    }
  }
})
