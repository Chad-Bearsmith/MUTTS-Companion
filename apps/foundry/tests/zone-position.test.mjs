import { test } from 'node:test'
import assert from 'node:assert/strict'
import {at, mapped, tokenMoves, zoneOf} from '../src/zone-position.js'

// Combat Rules · Movement. Map position wins over the saved manual Zone.
function board(){
 const region=(zone,x)=>({flags:{mutts:{zone}},testPoint:p=>p.x>=x&&p.x<x+100})
 const scene={tokens:[],grid:{size:100},dimensions:{sceneRect:{x:0,y:0,right:500,bottom:100}},regions:[region(1,0),region(2,100),region(3,200),region(2,400)]}
 const token={id:'a',x:0,y:0,width:1,height:1,parent:scene,flags:{mutts:{zone:3}}}
 scene.tokens=[token,{...token,id:'b',x:100}]
 return {scene,token,region}
}
test('mapped movement considers every matching Region and avoids occupied spaces',()=>{
 const {token,scene}=board()
 assert.equal(mapped(scene),true)
 assert.equal(zoneOf(token),1)
 const op=tokenMoves(token,2)
 assert.equal(op.updates[0].x,400)
 assert.equal(op.muttsRelocate,true)
 assert.equal(token.x,0)
 scene.tokens.pop()
 assert.equal(tokenMoves(token,2).updates[0].x,100)
 assert.throws(()=>tokenMoves(token,5),/manually/)
 scene.regions=[]
 assert.equal(zoneOf(token),3)
 assert.equal(tokenMoves(token,2).updates[0].x,undefined)
})
test('Zone Setup · ambiguous drops require a choice, duplicate Regions for a Zone do not',()=>{
 const {token,scene,region}=board()
 scene.regions.push(region(1,0))
 assert.deepEqual(at(token,token),[1])
 scene.regions.push(region(2,0))
 assert.equal(zoneOf(token),undefined)
 token.flags.mutts.zone=2
 assert.equal(zoneOf(token),2)
})

test('Movement · an Immobilized Independent spends parent AP without mixing their stored states',async()=>{
 const {chargeStep}=await import('../src/zone-controls.js')
 const payer={documentName:'Actor',system:{portable:JSON.stringify({play:{root:{ap:2}}})}}
 const item={documentName:'Item',actor:payer}
 const changes={'system.portable':JSON.stringify({session:{state:{ap:null,effects:[]}}})}
 const previous={...changes},owner={}
 chargeStep(item,{payer,points:2},changes,owner)
 assert.deepEqual(changes,previous)
 assert.equal(JSON.parse(owner['system.portable']).play.root.ap,1)
 assert.equal(JSON.parse(payer.system.portable).play.root.ap,2)
})

test('Mapped ground · exit, move outside and re-enter without spending AP or reviving a gap assignment',async()=>{
  const {handleDrag}=await import('../src/zone-controls.js')
  const {token}=board()
  token.actor={isOwner:true,type:'character'}
  token.flags.mutts.gap='300,0'
  assert.equal(handleDrag(token,{x:300,y:0}),undefined)
  token.x=300
  assert.equal(zoneOf(token),undefined)
  assert.equal(handleDrag(token,{x:315,y:0}),undefined)
  assert.equal(handleDrag(token,{x:200,y:0}),undefined)
  token.x=200
  assert.equal(zoneOf(token),3)
})

test('Movement · a paid Move blocks leaving the declared Zone until resolution',async t=>{
  const {handleDrag}=await import('../src/zone-controls.js')
  const {token}=board()
  token.uuid='Token.test'
  token.actor={isOwner:true,type:'character'}
  const prior=globalThis.game
  t.after(()=>{globalThis.game=prior})
  const movement={pending:true,paid:true,from:1,to:2,token:token.uuid,eventScope:'battle/3'}
  globalThis.game={combat:{id:'battle',started:true,round:3},messages:[{flags:{mutts:{movement}}}]}
  assert.equal(handleDrag(token,{x:20,y:0}),undefined)
  assert.equal(handleDrag(token,{x:300,y:0}),false)
  assert.equal(handleDrag(token,{x:200,y:0}),false)
  movement.pending=false
  assert.equal(handleDrag(token,{x:300,y:0}),undefined)
  token.x=300
  assert.equal(handleDrag(token,{x:200,y:0}),undefined)
})
