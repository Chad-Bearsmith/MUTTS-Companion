import assert from 'node:assert/strict'
import {test} from 'node:test'
import {memberKey,occupantEffects,reduceZone,zoneCondition,zoneSources} from '../src/environment.js'
import {portableSources} from '../src/conditions.js'
import {sceneRecipients,rollRecipients} from '../src/scene-recipients.js'

const actor='Actor.courier', independent='Actor.courier.Item.drone'
const scene={tokens:[...['first','second','third','Heat'].map(actorId=>({actorId})),{actor:{uuid:actor},flags:{mutts:{zone:1}}},{actor:{uuid:independent},flags:{mutts:{zone:3}}}]}
function zone(id,member=actor){
  const fatigue=zoneCondition({id:'condition.bane.fatigue',kind:'Bane',label:'Fatigue'},5)
  return {id,uuid:'Actor.'+id,name:id,type:'environment',system:{interactible:true,conditions:{fatigue},coverage:{[member===actor?1:3]:true},members:{[memberKey(member)]:member}}}
}
test('occupants read each covering zone independently, without copying effects into their saves',()=>{
  const a=zone('first'),b=zone('second'),c=zone('third',independent)
  assert.deepEqual(occupantEffects(actor,[zone('Other Scene')],scene),[])
  const effects=occupantEffects(actor,[a,b,c],scene)
  assert.deepEqual(effects.map(e=>e.environment),[a.uuid,b.uuid])
  effects[0].current=1
  assert.equal(a.system.conditions.fatigue.current,5)
  assert.deepEqual(portableSources(effects),[])
  assert.deepEqual(occupantEffects(independent,[a,b,c],scene).map(e=>e.environment),[c.uuid])
  delete a.system.coverage[1]
  assert.equal(occupantEffects(actor,[a,b,c],scene).length,1)
})
test('only Remove Skills see interactable zones, and linked copies share a recipient',()=>{
  const a=zone('first'),b=zone('second');b.system.interactible=false
  const board={scene:{tokens:[a,a,b].map((doc,i)=>({actor:doc,actorId:doc.id,actorLink:true,uuid:'Token.'+i,name:doc.name,getFlag:()=>null,object:{isVisible:true}}))}}
  for(const gm of [true,false]){
    assert.equal(sceneRecipients(board,gm).length,0)
    const rows=rollRecipients({effects:[{action:'remove'}]},board,gm)
    assert.equal(rows.length,1);assert.deepEqual(rows[0].aliasTokens,['Token.1'])
  }
})
test('Remove reduces the selected zone source, deletes it at zero and rechecks Interactable',()=>{
  const a=zone('first'),selected={first:zoneSources(a)[0]}
  assert.deepEqual(reduceZone(a,selected,2).changes,{'system.conditions.fatigue.current':3})
  assert.deepEqual(reduceZone(a,selected,5).changes,{'system.conditions.fatigue':new ForcedDeletion()})
  a.system.interactible=false
  assert.throws(()=>reduceZone(a,selected,2),/Interactable/)
})

test('Environmental Zones reject all personal modifiers and distinguish the actual condition from a typed binding',async()=>{
  const {catalog}=await import('../src/exchange.ts')
  const {conditionBinding}=await import('../src/conditions.js')
  const personal=catalog.conditions.filter(c=>c.id.includes('-environmental-'))
  assert.equal(personal.length,4)
  for(const def of personal){
    assert.throws(()=>zoneCondition(def,1),/Environmental Zone/)
    assert.deepEqual(conditionBinding({variables:[{name:'X',value:def.label}]}),{name:def.label,kind:def.kind})
  }
})

test('Independent and parent use separate live adjustments with no change to the zone',async()=>{
  const {livePlay}=await import('../src/conditions.js')
  const {emptySheet,emptyIndependentBuild}=await import('@mutts/core/domain/sheet')
  const {emptyPlay}=await import('@mutts/core/domain/play')
  const {conditionPin}=await import('@mutts/core/library/official-rules')
  const sheet=emptySheet(),play=emptyPlay(),id=globalThis.crypto.randomUUID()
  sheet.skills.push({id,name:'Scout',function:'Independent',tags:[],entity:emptyIndependentBuild()})
  const guard={id:globalThis.crypto.randomUUID(),kind:'Boon',active:true,current:7,catalog:{...conditionPin,definitionId:'condition.boon.reduce-environmental-bane'}}
  play.root.effects.push(guard)
  const z=zone('Heat')
  z.system.coverage[3]=true
  const view=()=>livePlay({sheet,play},()=>({}),()=>false,item=>occupantEffects(item?independent:actor,[z],scene))
  assert.equal(view().root.effects.find(e=>e.environment).current,0)
  assert.equal(view().independent[0].state.effects.find(e=>e.environment).current,5)
  guard.active=false
  assert.equal(view().root.effects.find(e=>e.environment).current,5)
  assert.equal(z.system.conditions.fatigue.current,5)
})
test('Position is authoritative even when old member flags disagree',()=>{
 const area=zone('Swamp')
 assert.deepEqual(occupantEffects(actor,[area],{tokens:[]}),[])
 assert.deepEqual(occupantEffects(actor,[area],{tokens:[{actor:{uuid:actor},flags:{mutts:{zone:2}}}]}),[])
})

class ForcedDeletion {}
globalThis.foundry={data:{operators:{ForcedDeletion}}}
