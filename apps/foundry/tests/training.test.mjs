import assert from 'node:assert/strict'
import test from 'node:test'
import {readFileSync} from 'node:fs'
import {trainingCost, trainingOptions, selectedTraining} from '../src/progression.js'

// Training a Skill → price before Improvement, once per session and per Skill.
test('Training Cost tiers and supported range',()=>{
  assert.deepEqual([0,99,100,149,150,199,200,249,250].map(trainingCost),[2,2,10,10,50,50,250,250,1250])
  assert.equal(trainingCost(Number.MAX_SAFE_INTEGER),null)
})
test('Training sees subordinate builds without a session and excludes prior marks',()=>{
  const record=JSON.parse(readFileSync(new globalThis.URL('./fixtures/field-team.json',import.meta.url))).characters[0]
  const {sheet,play}=record
  play.wealth=2
  play.independent=[]
  play.root.improvement=[{skillId:'health',status:'pending'},{skillId:'stamina',status:'resolved'}]
  const options=trainingOptions(sheet,play)
  assert.ok(options.every(r=>!['health','stamina'].includes(r.skillId)))
  const child=options.find(r=>r.ownerId && r.price===2 && !r.problem)
  assert.ok(child)
  assert.equal(selectedTraining(record,new Set([child.key])).cost,2)
  assert.throws(()=>selectedTraining(record,new Set(['unavailable'])),/Review/)
  play.wealth=1
  assert.throws(()=>selectedTraining(record,new Set([child.key])),/Insufficient Wealth/)
})
