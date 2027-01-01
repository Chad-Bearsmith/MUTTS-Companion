import {tagSnapshot} from '@mutts/core/library/reference'
import {newActor,newItem,exportActor,actorSource,readItem,reference} from '../src/exchange.ts'
function tag(id,variables={}){
  const def=reference.tags.find(t=>t.id===id)
  return {id:globalThis.crypto.randomUUID(),label:def.label,category:def.category,creditConfirmed:true,
    variables:Object.entries(variables).map(([name,value])=>({name,value:String(value)})),
    reference:{packId:reference.manifest.id,contentVersion:reference.manifest.contentVersion,rulesRevision:reference.manifest.rulesRevision,
      definitionId:id,snapshot:tagSnapshot(def,'MUTTS')}}
}
function combatDoc(t,record){
  const {game,foundry}=globalThis
  t.after(()=>Object.assign(globalThis,{game,foundry}))
  globalThis.game={combats:[],actors:[],messages:new Map()}
  const flags={cardReceipts:{},appliedCards:{}}
  const actor={...actorSource(record),documentName:'Actor',uuid:'Actor.P',id:'P',isOwner:true,getFlag:(_,k)=>flags[k]}
  actor.effects=actor.effects.map((e,i)=>({...e,id:'fx'+i}))
  actor.items=actor.items.map(s=>({...s,id:'a',actor,parent:actor,uuid:'Actor.P.Item.a',documentName:'Item',isOwner:true,getFlag(){}}))
  return {actor,flags}
}

import test from 'node:test'
import assert from 'node:assert/strict'
import {resolveCorePlay} from '@mutts/core/library/official-play'
import {emptyIndependentBuild} from '@mutts/core/domain/sheet'
import {emptyEntityPlay} from '@mutts/core/domain/play'
import {reactionOptions,passFor,controlledResponses,visibleOffers} from '../src/responses.js'
import {reactionScene} from '../src/scene-recipients.js'
import {reactionEvent} from '../src/reaction-events.js'
for(const first of ['GM','Player'])test('Pass All preserves separately controlled hidden offers · '+first+' first',async t=>{
  const {canvas,fromUuidSync,confirm}=globalThis
  t.after(()=>Object.assign(globalThis,{canvas,fromUuidSync,confirm}))
  const record=exportActor(newActor('character','Scout')).characters[0]
  const child={...readItem(newItem('skill','Familiar','Independent')).entry,total:60,entity:emptyIndependentBuild(),tags:[tag('independent.detached')]}
  function response(label){
   return {...readItem(newItem('skill',label,'Reaction')).entry,total:65,tags:['trigger.on-move','effect.move','range.any','unique.innate'].map(id=>tag(id))}
  }
  child.entity.skills=[response('Hidden response')]
  record.sheet.skills=[child,response('Visible response')]
  record.play.independent=[{id:child.id,state:emptyEntityPlay(null)}]
  record.play=resolveCorePlay(record.play,record.sheet)
  const {actor,flags}=combatDoc(t,record)
  const {game}=globalThis
  const doc=actor.items[0],combat={id:'c',started:true,round:2,combatants:[{actor}]}
  const gm={id:'GM',isGM:true,isActiveGM:true,active:true}
  const player={id:'p',isGM:false,active:true}
  const scene={id:'s'}
  const tokens=[0,1].map(i=>({id:'t'+i,uuid:'Scene.s.Token.t'+i,actor,actorId:actor.id,actorLink:!i,name:i?'Familiar':'Scout',parent:scene,hidden:!!i,object:{isVisible:!i},flags:{mutts:{zone:2,...(i?{independentItem:doc.uuid}:{})}},getFlag(key,id){return this.flags[key]?.[id]}}))
  globalThis.canvas={scene:Object.assign(scene,{tokens})}
  globalThis.fromUuidSync=k=>[...tokens,actor,doc].find(t=>t.uuid===k)
  actor.testUserPermission=()=>true
  actor.setFlag=async(_,k,v)=>flags[k]=v
  const hiddenFlags={}
  doc.setFlag=async(_,k,v)=>hiddenFlags[k]=v
  doc.getFlag=(_,k)=>hiddenFlags[k]
  flags.placements={c:{zone:2,children:{[child.id]:2}}}
  const message={id:'m',visible:true,isContentVisible:true,flags:{mutts:{movement:{eventScope:'c/2',token:tokens[0].uuid,from:1,end:2}}}}
  Object.assign(game,{user:gm,users:[player,gm],actors:[actor],settings:{get:()=> 'Guided'},combat,combats:new Map([['c',combat]]),messages:Object.assign([message],{get:()=>message})})
  const list=async user=>{
   game.user=user
   const rs=reactionScene()
   const event=await reactionEvent(message,rs)
   const offers=reactionOptions(message,event,rs).filter(r=>!r.unavailable)

   return offers
  }
  const rows=await list(gm)
  const visible=await list(player)
  const ids=await visibleOffers({id:message.id},{user:gm})
  player.query=async()=>ids
  globalThis.confirm=()=>true
  game.user=gm
  const hidden=await controlledResponses(message,rows)
  assert.deepEqual(hidden.map(o=>o.entry.name),['Hidden response'])
  assert.deepEqual(visible.map(o=>o.entry.name),['Visible response'])
  const pass=async(user,offers)=>{
    game.user=user
    return passFor([actor],message,'m/Before Resolution',offers)
  }
  await assert.rejects(pass(gm,visible),/ownership/)
  const gmFirst=first==='GM'
  await pass(gmFirst?gm:player,gmFirst?hidden:visible)
  const remaining=await list(gm)
  assert.deepEqual(remaining.map(o=>o.entry.name),[gmFirst?'Visible response':'Hidden response'])
  await pass(gmFirst?player:gm,gmFirst?visible:hidden)
  assert.equal((await list(gm)).length,0)
})

// SRD · Reaction Skills and Expertise. A GM viewing a different Scene
// must still honor another participant's offer in the recorded combat.
test('Guided task on another Scene waits for the last Pass, then settles once',async t=>{
  const {settleRemoteTask}=await import('../src/responses.js')
  const {canvas,fromUuidSync}=globalThis
  t.after(()=>Object.assign(globalThis,{canvas,fromUuidSync}))
  const record=exportActor(newActor('character','Scout')).characters[0]
  const reply={...readItem(newItem('skill','Encourage','Reaction')).entry,total:65,
    tags:['trigger.on-all','effect.support','range.any','unique.innate'].map(id=>tag(id))}
  record.sheet.skills=[reply]
  const {actor,flags}=combatDoc(t,record)
  const {game}=globalThis
  const scene={id:'field'},gm={isGM:true,isActiveGM:true,active:true}
  const token={id:'t',uuid:'Scene.field.Token.t',actor,name:'Scout',parent:scene,hidden:true,
    flags:{mutts:{zone:2}},getFlag(key,id){return this.flags[key]?.[id]}}
  scene.tokens=[token]
  const combat={id:'c',started:true,round:2,scene,combatants:[{actor,token}]}
  globalThis.canvas={scene:{id:'lobby',tokens:[]}}
  globalThis.fromUuidSync=k=>[token,actor].find(t=>t.uuid===k)
  const roll={roller:actor.uuid,skillId:'seek',fn:'Expertise',name:'Seek',eventTags:['other'],taskRoll:true,
    eventScope:'c/2',encounterId:'c',degrees:44}
  const updates=[]
  const message={id:'m',visible:true,isContentVisible:true,speaker:{scene:scene.id},flags:{mutts:{rollCard:roll}},
    async update(patch){updates.push(patch);roll.outcome=patch['flags.mutts.rollCard.outcome']}}
  Object.assign(game,{user:gm,users:[gm],actors:[actor],settings:{get:()=> 'Guided'},
    combats:new Map([['c',combat]]),messages:Object.assign([message],{get:()=>message})})
  await settleRemoteTask(message)
  assert.equal(updates.length,0)
  flags.reactionPasses=['m/Before Resolution/'+actor.uuid+'/'+reply.id]
  for(const [doc,key,value] of [[gm,'isActiveGM',false],[message,'isContentVisible',false],
    [message.speaker,'scene','wrong'],[combat,'round',3],[combat,'active',false],[roll,'criticalChoiceRequired',true]]){
    const saved=doc[key]
    doc[key]=value
    await settleRemoteTask(message)
    assert.equal(updates.length,0,key)
    doc[key]=saved
  }
  await Promise.all([settleRemoteTask(message),settleRemoteTask(message)])
  assert.equal(updates.length,1)
  assert.equal(roll.outcome,true)
  assert.equal(updates[0]['flags.mutts.rollCard.taskResult'].degrees,44)
  delete roll.outcome
  Object.assign(roll,{degrees:-55,criticalChoiceRequired:true,criticalChoice:'effort'})
  await settleRemoteTask(message)
  assert.equal(roll.outcome,false)
  assert.equal(updates[1]['flags.mutts.rollCard.taskResult'].degrees,-55)
})
