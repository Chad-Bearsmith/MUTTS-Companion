import assert from 'node:assert/strict'
import test from 'node:test'
import {readFileSync} from 'node:fs'
import { rollProfile } from '../src/chat-card.js'
import { markCritical } from '../src/roll.js'
import { setImprovement } from '../src/play.js'
import {trainingCost, trainingOptions, selectedTraining, sessionAwards, applyAwards} from '../src/progression.js'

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
  assert.ok(options.every(r=>!['health','stamina','universal'].includes(r.skillId)))
  const child=options.find(r=>r.ownerId && r.price===2 && !r.problem)
  assert.ok(child)
  assert.equal(selectedTraining(record,new Set([child.key])).cost,2)
  assert.throws(()=>selectedTraining(record,new Set(['unavailable'])),/Review/)
  play.wealth=1
  assert.throws(()=>selectedTraining(record,new Set([child.key])),/Insufficient Wealth/)
})

test('SRD 35 · Universal Criticals and manual changes share a mark, independently of other Skills',async()=>{
  const other={skillId:'ally',name:'Scout',status:'pending'}
  const doc={documentName:'Actor',type:'character',isOwner:true,
    system:{portable:JSON.stringify({play:{root:{improvement:[other]}}})},
    async update(data){this.system.portable=data['system.portable']}}
  const state=()=>JSON.parse(doc.system.portable).play.root
  for(const id of ['health','stamina']){
    await markCritical(doc,{...rollProfile({id},state()),critical:true})
    assert.deepEqual(state().improvement.map(m=>m.skillId),['ally','health','stamina'])
    const opposite=id==='health'?'stamina':'health'
    assert.equal(rollProfile({id:opposite},state()).improvement,'Marked')
    await setImprovement(doc,{id:opposite},null)
    assert.deepEqual(state().improvement,[other])
  }
  assert.equal(rollProfile({id:'passive',function:'Passive'},state()).improvement,'Unavailable')
})

test('SRD 35 · Training uses both investments and requires exactly one choice before Improvement',()=>{
  const sheet={skills:[],health:{buildPoints:60},stamina:{buildPoints:40}}
  const play={wealth:10,root:{improvement:[]},independent:[]}
  const training=new Set(['universal'])
  assert.throws(()=>sessionAwards(sheet,play,training,''),/Choose/)
  assert.throws(()=>sessionAwards(sheet,play,training,'other'),/Choose/)
  const {pending,cost}=sessionAwards(sheet,play,training,'stamina')
  assert.equal(cost,10)
  assert.deepEqual(pending.map(row=>[row.label,row.target,row.before]),[['Stamina',40,40]])
  applyAwards([{...pending[0],bp:3}])
  assert.deepEqual([sheet.health.buildPoints,sheet.stamina.buildPoints],[60,43])
  play.root.improvement.push({skillId:'stamina',status:'pending'})
  assert.throws(()=>sessionAwards(sheet,play,training,'health'),/Review/)
  const free=()=>sessionAwards(sheet,play,new Set(),'health')
  assert.equal(free().cost,0)
  assert.equal(free().pending[0].target,60)
  play.root.improvement.push({skillId:'health',status:'pending'})
  assert.equal(free().pending.length,1)
  play.root.improvement[0].status='resolved'
  assert.deepEqual(free().pending,[])
})
