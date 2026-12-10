import assert from 'node:assert/strict'
import {test} from 'node:test'
import {memberKey,occupantEffects,reduceZone,zoneCondition,zoneSources} from '../src/environment.js'
import {portableSources} from '../src/conditions.js'
import {sceneRecipients,rollRecipients} from '../src/scene-recipients.js'

const actor='Actor.courier', independent='Actor.courier.Item.drone'
function zone(id,member=actor){
  const fatigue=zoneCondition({id:'condition.bane.fatigue',kind:'Bane',label:'Fatigue'},5)
  return {id,uuid:'Actor.'+id,name:id,type:'environment',system:{interactible:true,conditions:{fatigue},members:{[memberKey(member)]:member}}}
}
test('occupants read each checked zone independently, without copying effects into their saves',()=>{
  const a=zone('first'),b=zone('second'),c=zone('third',independent)
  const effects=occupantEffects(actor,[a,b,c])
  assert.deepEqual(effects.map(e=>e.environment),[a.uuid,b.uuid])
  effects[0].current=1
  assert.equal(a.system.conditions.fatigue.current,5)
  assert.deepEqual(portableSources(effects),[])
  assert.deepEqual(occupantEffects(independent,[a,b,c]).map(e=>e.environment),[c.uuid])
  delete a.system.members[memberKey(actor)]
  assert.equal(occupantEffects(actor,[a,b,c]).length,1)
})
test('only Remove Skills see interactible zones, and linked copies share a recipient',()=>{
  const a=zone('first'),b=zone('second');b.system.interactible=false
  const board={scene:{tokens:[a,a,b].map((doc,i)=>({actor:doc,actorId:doc.id,actorLink:true,uuid:'Token.'+i,name:doc.name,getFlag:()=>null,object:{isVisible:true}}))}}
  for(const gm of [true,false]){
    assert.equal(sceneRecipients(board,gm).length,0)
    const rows=rollRecipients({effects:[{action:'remove'}]},board,gm)
    assert.equal(rows.length,1);assert.deepEqual(rows[0].aliasTokens,['Token.1'])
  }
})
test('Remove reduces the selected zone source, deletes it at zero and rechecks Interactible',()=>{
  const a=zone('first'),selected={first:zoneSources(a)[0]}
  assert.deepEqual(reduceZone(a,selected,2).changes,{'system.conditions.fatigue.current':3})
  assert.deepEqual(reduceZone(a,selected,5).changes,{'system.conditions.-=fatigue':null})
  a.system.interactible=false
  assert.throws(()=>reduceZone(a,selected,2),/Interactible/)
})
