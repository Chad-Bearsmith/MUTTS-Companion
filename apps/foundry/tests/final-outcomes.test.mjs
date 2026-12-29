import test from 'node:test'
import assert from 'node:assert/strict'
import {actorSource,newActor,exportActor} from '../src/exchange.ts'
import {interposeTargets} from '../src/responses.js'
import {resuscitateAtZero,rollResuscitates} from '../src/play.js'
import {prepareEffectTask} from '../src/effect-actions.js'
import {definitions,tagInstance} from '../src/tag-editor.js'
import {skillOutcome} from '../src/flaw-triggers.js'
import {recurringFlaws} from '../src/flaw-events.js'

// SRD 44 · Negative Final Degrees of Success, Interpose and Opposition.
test('only successful Opposition redirects each pending recipient, including zero',()=>{
  for(const tagName of ['Defend','Oppose']){
    const roll={effects:[{action:'degrees',tagName},{action:'damage',tagName:'Fire'}],linkTargets:{a:'first',b:'second'}}
    const history={}
    const child={id:'card',flags:{mutts:{rollCard:roll,selectedRecipients:{a:true,b:true},history}}}
    const targets=()=>interposeTargets(child,roll)
    assert.deepEqual(targets(),[])
    history.a={key:'card_0',selectionIds:['a'],effectOutcome:'failure'}
    history.b={key:'card_0',selectionIds:['b'],effectOutcome:'success'}
    assert.deepEqual(targets(),[])
    history.damage={key:'card_1',selectionIds:['a','b'],effectOutcome:'success'}
    assert.deepEqual(targets(),['second'])
    history.b.effectOutcome='failure'
    assert.deepEqual(targets(),[])
    history.a.effectOutcome='success'
    roll.linkTargets.a='all'
    assert.deepEqual(targets(),['all'])
  }
})
function actor(damage,flaws=[]){
  const record=exportActor(newActor('character','Scout')).characters[0]
  record.sheet.health.total=20
  record.sheet.flaws=flaws
  Object.assign(record.play.root,{damage,defeated:damage>=95})
  return {...actorSource(record),documentName:'Actor',isOwner:true,getFlag(){}}
}
globalThis.game={combats:[],actors:[]}
test('Resuscitate at zero clears Defeated below the threshold only, without healing',()=>{
  assert.ok(rollResuscitates({resuscitate:true},'Success · 0'))
  assert.ok(!rollResuscitates({resuscitate:true},'Failed'))
  assert.ok(!rollResuscitates({},'Success · 0'))
  const changes=resuscitateAtZero(actor(95))
  const result=JSON.parse(changes['system.portable']).play.root
  assert.equal(result.defeated,false)
  assert.equal(result.damage,95)
  assert.deepEqual(resuscitateAtZero(actor(100)),{})
})
test('Stamina and Health Flaws wait for the confirmed result even across zero',()=>{
  for(const turn of [{apRecipient:'Actor.a'},{healthTurn:'turn'}]){
    const roll={...turn,degrees:5}
    assert.equal(skillOutcome(roll,[],true),undefined)
    assert.equal(skillOutcome({...roll,outcome:false},[],true),'failure')
    assert.equal(skillOutcome({...roll,degrees:-1,outcome:true},[],true),'success')
  }
})
test('Recurring Fire records matching incoming Damage Flaws on zero or higher',async()=>{
  const tag=id=>{
    const t=tagInstance(definitions.find(o=>o.def.id===id))
    for(const v of t.variables)v.value=v.name==='N'?'5':'Fire'
    return t
  }
  const doc=actor(20,['on-damage','on-x'].map(name=>({id:globalThis.crypto.randomUUID(),name,description:'',magnitude:5,
    flawPoints:5,bane:tag('bane.immobile'),tags:[tag('flaw.n-'+name)]})))
  for(const n of [-1,0,1]){
    const task=prepareEffectTask(doc,{kind:'recurring-x',incoming:5,variable:'Fire',label:'Recurring Fire'},5-n)
    const entries=await recurringFlaws(doc,'tick',{label:'Recurring Fire',...task.review?.()})
    assert.equal(entries.length,n<0?0:2)
    assert.equal(new Set(entries.map(e=>e.key)).size,entries.length)
    assert.equal(task.breakdown.after,20+Math.max(0,n))
  }
})

test('Compel · recorded and pending counts share boundaries and reset next turn',async()=>{
  const {application,reviewCompel}=await import('../src/compel.js')
  const {conditionPin}=await import('@mutts/core/library/official-rules')
  const {effectSource}=await import('../src/exchange.ts')
  const doc=actor(0)
  doc.uuid='Actor.Bandit'
  const bane=(variable,current)=>({
    id:globalThis.crypto.randomUUID(),kind:'Bane',name:'Compel X',variable,current,active:true,static:false,baseline:null,
    source:'Order',catalog:{...conditionPin,definitionId:'condition.bane.compel-x'}
  })
  const first=bane('Guard the Gate',5),second=bane('Mark Prey',3)
  const original=globalThis.game
  const combat={started:true,id:'test',round:3,combatant:{id:'bandit',actor:doc},getFlag(){}}
  globalThis.game={combat,combats:[combat]}
  let flag
  doc.getFlag=(_,key)=>key==='compelTurn'?flag:undefined
  try{
    doc.effects=[effectSource(first)]
    const {effectIdentity}=await import('../src/effect-rules.js')
    const result=prepareEffectTask(doc,{kind:'compel-x',group:effectIdentity(first)})
    flag=result.changes['flags.mutts.compelTurn']
    assert.equal(flag.intervals[0].recorded.length,1)
    first.current=4
    flag=application(doc,[first],[first,second])['flags.mutts.compelTurn']
    doc.effects=[first,second].map((e,i)=>({...effectSource(e,i),id:e.id}))
    const review=reviewCompel(doc)
    assert.deepEqual(review.preview([2,1]).map(row=>row[2]),[2,2])
    assert.throws(()=>review.preview([0,1]),/fulfillment/)
    const end=prepareEffectTask(doc,{kind:'turn-end',counts:[2,1]})
    assert.deepEqual(end.operations.flatMap(op=>op.updates??[]).map(e=>JSON.parse(e["flags.mutts.condition"]).current),[2,2])
    combat.round++
    assert.deepEqual(reviewCompel(doc).recorded,[])
  }finally{globalThis.game=original}
})

test('Compel X · reapplying the same source adds an interval and preserves earlier actions',async()=>{
  const {conditionProjection}=await import('../src/play.js')
  const {application,reviewCompel}=await import('../src/compel.js')
  const {effectSource}=await import('../src/exchange.ts')
  const doc=actor(0)
  doc.uuid='Actor.Bandit'
  const original=globalThis.game
  const combat={started:true,id:'test',round:3,combatant:{id:'bandit',actor:doc},getFlag(){}}
  globalThis.game={combat,combats:[combat]}
  let flag
  doc.getFlag=(_,key)=>key==='compelTurn'?flag:undefined
  try{
    const apply=(magnitude,cumulative=false)=>conditionProjection(doc,{definitionId:'condition.bane.compel-x',source:'Order',variable:'Guard',magnitude,fixed:false,cumulative})
    const first=apply(2).value
    doc.effects=[effectSource(first)]
    assert.equal(apply(8,true).preview.after,10)
    const next=apply(8)
    assert.equal(next.preview.after,9)
    assert.equal(next.state.effects.length,2)
    flag=application(doc,[first],next.state.effects)['flags.mutts.compelTurn']
    doc.effects=next.state.effects.map((e,i)=>({...effectSource(e,i),id:e.id}))
    const review=reviewCompel(doc)
    assert.equal(review.intervals.length,2)
    assert.equal(review.preview([1,0])[0][2],9)
    assert.equal(review.preview([0,1])[0][2],8)
  }finally{globalThis.game=original}
})

test('Environmental Compel · record the action without editing a projected source',async()=>{
  const {conditionPin}=await import('@mutts/core/library/official-rules')
  const {effectIdentity}=await import('../src/effect-rules.js')
  const {reviewCompel}=await import('../src/compel.js')
  const doc=actor(0)
  doc.uuid='Actor.Scout'
  const original=globalThis.game,canvas=globalThis.canvas
  const combat={started:true,id:'test',round:3,combatant:{id:'scout',actor:doc},getFlag(){}}
  const bane={name:'Compel X',kind:'Bane',current:6,variable:'Kneel',catalog:{...conditionPin,definitionId:'condition.bane.compel-x'}}
  const zone={type:'environment',id:'temple',uuid:'Actor.Temple',name:'Temple',system:{coverage:{2:true},conditions:{order:bane}}}
  globalThis.game={combat,combats:[combat],actors:[zone]}
  globalThis.canvas={scene:{tokens:[{actor:doc,flags:{mutts:{zone:2}}},{actor:zone}]}}
  try{
    const review=reviewCompel(doc)
    assert.equal(review.intervals.length,1)
    assert.equal(review.preview([1])[0][2],6)
    const result=prepareEffectTask(doc,{kind:'compel-x',group:effectIdentity(bane)})
    assert.equal(result.changes['flags.mutts.compelTurn'].intervals[0].priorityMet,true)
    assert.equal(result.operations.length,0)
    assert.equal(bane.current,6)
  }finally{globalThis.game=original;globalThis.canvas=canvas}
})
