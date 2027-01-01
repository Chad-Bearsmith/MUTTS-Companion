import assert from 'node:assert/strict'
import {test} from 'node:test'
import {itemHeader} from '../src/play-read.js'
import {emptyIndependentBuild} from '@mutts/core/domain/sheet'
import {emptyEntityPlay} from '@mutts/core/domain/play'
import {conditionPin} from '@mutts/core/library/official-rules'
import {tag} from '../../companion/tests/activation-fixture.ts'
import {prepareEffectTask,turnTasks} from '../src/effect-actions.js'
import {activeEntities} from '../src/turn-boundary.js'
import {inEncounter} from '../src/combat-recipients.js'
import {reviewSummon,unsummon} from '../src/summoning.js'
import {newActor,newItem,readItem,itemSource} from '../src/exchange.ts'
import {placeIndependent,placementAction,repairIndependentArt} from '../src/independent-token.js'

const bag='icons/svg/item-bag.svg'
const portrait='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='

function independent(art,img=bag){
  const entry=readItem(newItem('skill','Prismling','Independent')).entry
  entry.entity={...emptyIndependentBuild(),art}
  const actor={uuid:'Actor.scout',items:new Map(),getTokenDocument:data=>({toObject:()=>data})}
  const item={...itemSource(entry,0),actor,img,isOwner:true,constructor:{DEFAULT_ICON:bag},
    id:'prism',uuid:'Actor.scout.Item.prism'}
  actor.items.set(item.id,item)
  return item
}

function setup(t,globals){
  for(const [key,value] of Object.entries(globals)){
    const before=globalThis[key]
    t.after(()=>{if(before===undefined)delete globalThis[key];else globalThis[key]=before})
    globalThis[key]=value
  }
}

// Foundry Independent Skills · sheet button and canvas drops share this placement path.
test('place the embedded portrait even when a restored Item has a default bag, with a native fallback',async t=>{
  setup(t,{game:{user:{}},CONFIG:{Token:{documentClass:{canUserCreate:()=>true}}},
    CONST:{GRID_SNAPPING_MODES:{TOP_LEFT_CORNER:1}},foundry:{documents:{modifyBatch:ops=>ops}}})
  const board={ready:true,scene:{tokens:[]},grid:{getSnappedPoint:p=>p}}
  for(const [art,img] of [[portrait,bag],[undefined,'art/guard.webp'],[undefined,bag]]){
    const item=independent(art,img)
    const [op]=await placeIndependent(item,board,{x:100,y:200})
    assert.equal(op.data[0].texture.src,art||img)
    assert.equal(op.data[0].flags.mutts.independentItem,item.uuid)
    board.scene.tokens=op.data
    await assert.rejects(placeIndependent(item,board,{}),/already has a token/)
    board.scene.tokens=[]
  }
})

test('active GM repairs linked default icons once across scenes and preserves manual and unrelated art',async t=>{
  const item=independent(portrait),writes=[]
  const token=(uuid,src=bag)=>({flags:{mutts:{independentItem:uuid}},texture:{src},
    async update(change){writes.push(change);this.texture.src=change['texture.src']}})
  const first=token(item.uuid),other=token(item.uuid),custom=token(item.uuid,'art/my-token.webp')
  const changing=token(item.uuid)
  changing._source={texture:{src:'art/new-choice.webp'}}
  const game={user:{isActiveGM:false},scenes:[{tokens:[first,custom,changing]},{tokens:[other,token('missing'),token()]}]}
  setup(t,{game,fromUuidSync:uuid=>uuid===item.uuid?item:undefined})
  await repairIndependentArt()
  assert.deepEqual(writes,[])
  game.user.isActiveGM=true
  await repairIndependentArt()
  await repairIndependentArt()
  assert.deepEqual(writes,[{'texture.src':portrait},{'texture.src':portrait}])
  assert.equal(first.texture.src,portrait)
  assert.equal(other.texture.src,portrait)
  assert.equal(custom.texture.src,'art/my-token.webp')
})

test('only editable, owned Independent rows offer placement using the embedded Item ID',async()=>{
  const {actorView}=await import('../src/sheet-model.js')
  const actor={...newActor('character','Scout'),documentName:'Actor'}
  const owned=independent(portrait)
  const other={...independent(portrait),id:'sibling',isOwner:false}
  const action={...newItem('skill','Attack'),id:'action',isOwner:true}
  actor.items=[owned,other,action]
  const places=editable=>actorView(actor,editable).cards.filter(row=>row.canPlace).map(row=>row.id)
  assert.deepEqual(places(true),[owned.id])
  assert.deepEqual(places(false),[])
})

test('Autonomous N · one grant per granted owner turn, including deployment and recovery', async t=>{
  const {tag}=await import('../../companion/tests/activation-fixture.ts')
  const {autonomousGrant}=await import('../src/autonomous.js')
  const item=independent()
  item.documentName='Item'
  const data=JSON.parse(item.system.portable)
  data.entry.tags.push(tag('independent.autonomous-n',{N:'2'}))
  item.system.portable=JSON.stringify(data)
  const flags={}
  item.getFlag=(_,key)=>flags['flags.mutts.'+key]
  const combat={id:'c',started:true,round:1,combatant:{id:'owner',actor:item.actor},getFlag:()=>({2:{mode:'surprise',granted:[]}})}
  setup(t,{game:{combat}})
  const state={defeated:false,ap:0}
  const grant=()=>Object.assign(flags,autonomousGrant(item,state))
  grant()
  assert.equal(state.ap,0)
  combat.round=2
  grant()
  assert.equal(state.ap,0)
  combat.round=3
  state.defeated=true
  grant()
  assert.equal(state.ap,0)
  state.defeated=false
  grant()
  assert.equal(state.ap,2)
  state.ap=0
  grant()
  assert.equal(state.ap,0)
  combat.round++
  const {recoveryChanges}=await import('../src/play.js')
  const recovered=recoveryChanges(item,{defeated:true},{session:{state}})
  assert.equal(JSON.parse(recovered['system.portable']).session.state.ap,2)
  assert.ok(recovered['flags.mutts.autonomousTurn'])
  Object.assign(flags,recovered)
  state.ap=1
  grant()
  assert.equal(state.ap,1)
  combat.round++
  grant()
  assert.equal(state.ap,3)
  grant()
  assert.equal(state.ap,3)
  combat.round++
  state.ap=2
  const delayed=autonomousGrant(item,state,{deployed:false})
  assert.equal(state.ap,2)
  assert.equal(delayed,undefined)
  combat.round++
  grant()
  assert.equal(state.ap,4)
  grant()
  assert.equal(state.ap,4)
})

function deployed(t,restrictions=[]){
  const entry=readItem(newItem('skill','Prism','Independent')).entry
  entry.entity=emptyIndependentBuild()
  entry.total=20
  entry.tags=[tag('independent.summon'),tag('independent.detached'),
    ...restrictions.map(X=>tag('independent.x-summon',{X}))]
  const prior={zone:2,children:{[entry.id]:3}}
  const actor={...newActor('character','Tester'),documentName:'Actor',uuid:'Actor.a',isOwner:true,
    getFlag:(_,k)=>k==='placements'?{test:prior}:undefined,getTokenDocument:data=>({toObject:()=>data})}
  const state=emptyEntityPlay(null)
  state.damage=7
  state.effects=[{id:globalThis.crypto.randomUUID(),kind:'Boon',name:'Regenerate',source:'Quick',current:3,active:true,
    static:false,baseline:null,catalog:{...conditionPin,definitionId:'condition.boon.regenerate'}}]
  const child={...itemSource(entry,0,{order:0,state}),documentName:'Item',id:'b',uuid:'Actor.a.Item.b',
    isOwner:true,actor,getFlag(){}}
  actor.items=[child]
  actor.items.has=id=>id===child.id
  const scene={id:'map',tokens:[]}
  const combat={id:'test',started:true,scene,round:3,getFlag(){}},member={id:'c',actor,parent:combat}
  combat.combatants=[member]
  combat.combatant=member
  const token={id:'t',uuid:'Token.t',flags:{mutts:{independentItem:child.uuid}},parent:scene}
  scene.tokens.push(token)
  const writes=[]
  setup(t,{game:{user:{},combat,combats:[combat],actors:[]},fromUuidSync:()=>child,canvas:{scene},
    CONFIG:{Token:{documentClass:{canUserCreate:()=>true}}},CONST:{GRID_SNAPPING_MODES:{TOP_LEFT_CORNER:1}},
    foundry:{documents:{modifyBatch:ops=>writes.push(ops)}}})
  function pools(ap,damage){
    const raw=JSON.parse(actor.system.portable)
    Object.assign(raw.play.root,{ap,damage})
    actor.system.portable=JSON.stringify(raw)
  }
  return {child,actor,combat,member,scene,entry,prior,writes,pools}
}

test('Both sheet actions follow deployment, missing tokens and suspended turn effects',async t=>{
  const {child,combat,member,scene,entry,prior,writes}=deployed(t,['Draining 5'])
  const task=turnTasks(child,'start').find(t=>t.kind==='regenerate')
  assert.ok(prepareEffectTask(child,task))
  assert.equal(placementAction(child),'Unsummon')
  await unsummon(child,scene)
  const key='flags.mutts.placements.test.children.'+entry.id
  assert.equal(writes[0][0].updates[0][key],null)
  assert.equal(writes[0][1].updates[0].hidden,true)
  prior.children[entry.id]=null
  assert.equal(placementAction(child),'Summon')
  assert.equal(inEncounter(combat,child),false)
  assert.ok(!activeEntities(member).includes(child))
  assert.equal(prepareEffectTask(child,task),null)
  assert.deepEqual(turnTasks(child,'start'),[])
  prior.children[entry.id]=4
  assert.ok(prepareEffectTask(child,task))
  scene.tokens=[]
  assert.equal(placementAction(child),'Place Token')
  await placeIndependent(child,{ready:true,scene,grid:{getSnappedPoint:p=>p}},{x:10,y:10},2)
  assert.deepEqual(writes[1].map(op=>op.documentName),['Token'])
  assert.equal(writes[1][0].data[0].flags.mutts.zone,4)
})

test('X Summon checks the owner and previews the exact cost without spending on cancellation',async t=>{
  const {child,scene,pools,prior,entry,combat,writes}=deployed(t,['Exhausting 2','If Wounded','Draining 5'])
  prior.children[entry.id]=null
  pools(2,0)
  assert.throws(()=>reviewSummon(child,scene),/Wounded|Damage/)
  pools(1,3)
  assert.throws(()=>reviewSummon(child,scene),/2 AP/)
  pools(2,3)
  const {plan,signature}=reviewSummon(child,scene)
  assert.equal(plan.paid.root.ap,0)
  assert.equal(plan.paid.root.damage,8)
  assert.equal(reviewSummon(child,scene).signature,signature)
  pools(3,3)
  assert.notEqual(reviewSummon(child,scene).signature,signature)
  combat.combatant=null
  assert.throws(()=>reviewSummon(child,scene),/turn/)
  assert.deepEqual(writes,[])
})

test('Critical recovery failure clears Summon placement and removes its token in the recovery receipt',t=>{
  const {child,entry,combat,prior}=deployed(t)
  const data=JSON.parse(child.system.portable)
  Object.assign(data.session.state,{damage:100,defeated:true})
  child.system.portable=JSON.stringify(data)
  globalThis.game.combats.get=id=>id===combat.id?combat:undefined
  const result=prepareEffectTask(child,{kind:'recovery',combat:combat.id,degrees:10,success:false,critical:true})
  const key='flags.mutts.placements.test.children.'+entry.id
  assert.equal(result.operations.find(op=>op.documentName==='Actor').updates[0][key],null)
  assert.equal(result.operations.find(op=>op.documentName==='Token').updates[0].hidden,true)
  child.getFlag=(_,k)=>k==='recoveryLock'?result.changes['flags.mutts.recoveryLock']:undefined
  assert.equal(prior.children[entry.id],3)
  assert.equal(inEncounter(combat,child),false)
  assert.equal(placementAction(child),'Summon')
})

test('Deployment readiness requires GM acknowledgement and local AP reset on both pools',async t=>{
  const {deploymentReady}=await import('../src/turns.js')
  const {combat,member,child,pools}=deployed(t)
  combat.round=1
  pools(3,0)
  assert.equal(deploymentReady(combat,member),false)
  combat.getFlag=()=>member.id
  assert.equal(deploymentReady(combat,member),false)
  pools(0,0)
  const data=JSON.parse(child.system.portable)
  data.session.state.ap=1
  child.system.portable=JSON.stringify(data)
  assert.equal(deploymentReady(combat,member),false)
  data.session.state.ap=0
  child.system.portable=JSON.stringify(data)
  assert.equal(deploymentReady(combat,member),true)
  combat.round=2
  assert.equal(deploymentReady(combat,member),false)
})

test('Place Token delegates creation only to the active GM for an owned Independent on the same scene',async t=>{
  const {handlePlacement}=await import('../src/independent-token.js')
  const {actor,child,scene,combat,prior,entry,writes}=deployed(t)
  scene.tokens=[]
  scene.active=true
  scene.dimensions={rect:{contains:()=>true}}
  const player={active:true,viewedScene:scene.id}
  const gm={isActiveGM:true}
  const request={action:'Place Token',item:child.uuid,combat:combat.id,scene:scene.id,x:20,y:30}
  const place=()=>handlePlacement(request,{user:player})
  globalThis.game.user=gm
  globalThis.canvas.ready=true
  globalThis.canvas.grid={getSnappedPoint:p=>p}
  actor.testUserPermission=()=>false
  child.testUserPermission=()=>true
  await assert.rejects(place,/ownership/)
  actor.testUserPermission=()=>true
  player.viewedScene='other'
  await assert.rejects(place,/same active scene/)
  player.viewedScene=scene.id
  prior.children[entry.id]=null
  await assert.rejects(place,/deployment/)
  prior.children[entry.id]=3
  assert.equal(writes.length,0)
  assert.equal(await place(),true)
  assert.equal(writes[0][0].data[0].flags.mutts.zone,3)
  scene.tokens.push({flags:{mutts:{independentItem:child.uuid}}})
  await assert.rejects(place,/already has a token/)
  assert.equal(writes.length,1)
})

test('Stamina auto-open skips only an award already present in the matching turn dialog',async t=>{
  const {reviewedAward}=await import('../src/card-prompt.js')
  const reviews=[]
  setup(t,{document:{querySelectorAll:()=>reviews}})
  const card={querySelector:()=>({dataset:{staminaAward:'turn_c_2_a'}})}
  assert.equal(reviewedAward(card),false)
  reviews.push({dataset:{turnReview:'turn_c_2_b'}})
  assert.equal(reviewedAward(card),false)
  reviews.push({dataset:{turnReview:'turn_c_2_a'}})
  assert.equal(reviewedAward(card),true)
})

test('Player placement without a GM stops before Zone selection and cannot submit twice while waiting',async t=>{
  const {placeAtViewCenter}=await import('../src/independent-token.js')
  const {child,scene,writes}=deployed(t)
  scene.tokens=[]
  Object.assign(globalThis.canvas,{ready:true,stage:{pivot:{x:50,y:50}}})
  globalThis.CONFIG.Token.documentClass.canUserCreate=()=>false
  globalThis.game.users={}
  await assert.rejects(placeAtViewCenter(child),/active GM/)
  const queries=[]
  let complete
  globalThis.game.users.activeGM={query:async(name,request)=>{
    queries.push([name,request])
    return new Promise(resolve=>{complete=resolve})
  }}
  const pending=placeAtViewCenter(child)
  await assert.rejects(placeAtViewCenter(child),/previous placement/)
  assert.equal(queries.length,1)
  assert.equal(queries[0][1].item,child.uuid)
  complete(true)
  await pending
  assert.equal(writes.length,0)
})

test('Transferable preserves removal, deployment and recovery state across owners',async t=>{
  const {transferPlacement,transferAvailable}=await import('../src/reward-transfer.js')
  const {summonLock}=await import('../src/independent-token.js')
  const {child,combat,entry,prior}=deployed(t)
  const to={getFlag:()=> 'new-owner'}
  class ForcedDeletion {}
  globalThis.foundry.data={operators:{ForcedDeletion}}
  const before={},after={},key='flags.mutts.placements.test.children.'+entry.id
  for (const zone of [3,null]) {
    prior.children[entry.id]=zone
    transferPlacement(child,{},to,[combat],before,after)
    assert.ok(before[key] instanceof ForcedDeletion)
    assert.equal(after[key],zone)
    assert.equal(transferAvailable(child,[combat]),zone!==null)
  }
  assert.equal(summonLock(child),undefined)
  const lock={revision:'initial',combat:'test'}
  child.getFlag=(_,k)=>k==='recoveryLock'?lock:undefined
  const copy={flags:{mutts:{recoveryLock:lock}}}
  transferPlacement(child,copy,to,[combat],before,after)
  assert.deepEqual(copy.flags.mutts.recoveryLock,{revision:'new-owner',combats:['test']})
  assert.match(summonLock(child),/cannot recover/)
  const raw=JSON.parse(child.system.portable)
  raw.entry.tags.push(tag('independent.revive'))
  child.system.portable=JSON.stringify(raw)
  assert.equal(summonLock(child),undefined)
})

test('Late arrival · a pre-placed Summon does not grant Autonomous AP, targets or active turns',async t=>{
  const {child,actor,combat,member,scene,entry,prior}=deployed(t)
  const {autonomousGrant}=await import('../src/autonomous.js')
  const {checkDeployment}=await import('../src/encounter.js')
  const {removed}=await import('../src/zone-position.js')
  const data=JSON.parse(child.system.portable)
  data.entry.tags.push(tag('independent.autonomous-n',{N:'2'}))
  child.system.portable=JSON.stringify(data)
  let saved
  actor.getFlag=(_,key)=>key==='placements'?saved:undefined
  const state={ap:0,defeated:false}
  assert.throws(()=>checkDeployment(actor),/Deployment/)
  for(saved of [undefined,{test:{zone:2,children:{}}},{test:{zone:2,children:{[entry.id]:null}}}]){
    assert.equal(removed(child),true)
    assert.equal(activeEntities(member).includes(child),false)
    assert.equal(inEncounter(combat,child),false)
    assert.equal(autonomousGrant(child,state),undefined)
    assert.equal(state.ap,0)
  }
  saved={test:prior}
  assert.equal(inEncounter(combat,child),true)
  assert.equal(placementAction(child,scene),'Unsummon')
  assert.ok(autonomousGrant(child,state))
  assert.equal(state.ap,2)
  combat.combatants=[]
  assert.equal(placementAction(child,scene),'Place Token')
  assert.equal(inEncounter(combat,child),false)
})

test('Detached placement outside combat uses the requested point without Zone, cost, Revive or Flaw receipts',async t=>{
  const {child,scene,combat,writes}=deployed(t,['Draining 5'])
  combat.started=false
  scene.tokens=[]
  scene.regions=[{flags:{mutts:{zone:2}},testPoint(){throw new Error('must not snap to a Zone')}}]
  const board={ready:true,scene,grid:{getSnappedPoint:p=>p}}
  await placeIndependent(child,board,{x:450,y:150})
  const [op]=writes[0]
  assert.equal(writes[0].length,1)
  assert.equal(op.documentName,'Token')
  assert.deepEqual([op.data[0].x,op.data[0].y,op.data[0].flags.mutts.zone],[450,150,undefined])
})

test('Place Token restores a MUTTS-hidden Independent once, outside combat, with no Summon effects',async t=>{
  const {child,scene,combat,writes}=deployed(t)
  combat.started=false
  const token=scene.tokens[0],point={x:410,y:120}
  token.hidden=true
  const board={ready:true,scene,grid:{getSnappedPoint:p=>p}}
  globalThis.game.user.isGM=true
  await assert.rejects(placeIndependent(child,board,point),/already has a token/)
  token.flags.mutts.removed=true
  token.flags.mutts.hiddenBeforeRemoval=true
  await assert.rejects(placeIndependent(child,board,point),/already has a token/)
  delete token.flags.mutts.hiddenBeforeRemoval
  await placeIndependent(child,board,point)
  assert.equal(writes.length,1)
  const [op]=writes[0]
  assert.equal(writes[0].length,1)
  assert.equal(op.action,'update')
  assert.deepEqual(op.updates,[{_id:token.id,...point,hidden:false,'flags.mutts.removed':false,'flags.mutts.zone':null,'flags.mutts.gap':''}])
})

test('Deployment and Detached Summon use mapped Regions before applying the occupied Zone exception',async t=>{
  const {scene,entry,child,prior}=deployed(t)
  const {sceneZones}=await import('../src/zone-position.js')
  const {deployment,checkPlacement}=await import('../../companion/src/deployment.ts')
  assert.deepEqual(sceneZones(scene),[1,2,3,4,5])
  scene.regions=[5,2,2,3].map(zone=>({flags:{mutts:{zone}}}))
  const plan=occupied=>deployment({skills:[entry]},{independent:[]},occupied,1,sceneZones(scene))
  assert.deepEqual(plan([2]).allowed,[3,5])
  const full=plan([2,3,5])
  assert.deepEqual(full.allowed,[2,3,5])
  assert.equal(full.position,2)
  assert.throws(()=>checkPlacement(full,{zone:2,children:{[entry.id]:4}}),/deployment/)
  prior.children[entry.id]=null
  await assert.rejects(placeIndependent(child,{ready:true,scene},{x:0,y:0},4),/mapped Combat Zone/)
})

// Combat Rules · Deployment Round and re-entry into a running encounter.
for(const round of [1,2,4])test('Fresh arrival clears every AP pool in round '+round+', including a late Independent',async t=>{
  const {reconcileEntry}=await import('../src/turns.js')
  const {actor,child,combat,member,writes,pools}=deployed(t)
  combat.round=round
  member.flags={mutts:{lateDeployment:true}}
  actor.getFlag=()=>undefined
  pools(6,4)
  const payload=JSON.parse(child.system.portable)
  payload.session.state.ap=3
  child.system.portable=JSON.stringify(payload)
  await reconcileEntry(member)
  assert.equal(writes.length,1)
  const [owner,item]=writes[0].map(op=>JSON.parse(op.updates[0]['system.portable']))
  assert.equal(owner.play.root.ap,0)
  assert.equal(owner.play.root.damage,4)
  assert.equal(item.session.state.ap,0)
  assert.equal(item.session.state.damage,7)
})

test('Returning with a restored unsummoned token re-hides it without costs or duplicate updates',async t=>{
  const {reconcileEntry}=await import('../src/turns.js')
  const {member,scene,entry,prior,writes,pools}=deployed(t,['Draining 5'])
  const token=scene.tokens[0]
  pools(4,7)
  prior.children[entry.id]=null
  await reconcileEntry(member)
  assert.equal(writes.length,1)
  assert.equal(writes[0].length,1)
  assert.deepEqual(writes[0][0].updates,[{_id:token.id,hidden:true,'flags.mutts.removed':true}])
  token.flags.mutts.removed=token.hidden=true
  await reconcileEntry(member)
  assert.equal(writes.length,1)
  token.flags.mutts.hiddenBeforeRemoval=true
  prior.children[entry.id]=2
  await reconcileEntry(member)
  assert.equal(writes[1][0].updates[0].hidden,true)
  assert.equal(writes[1][0].updates[0]['flags.mutts.removed'],false)
})

test('A reconnecting GM clears a missed fresh arrival but preserves a returning placement',async t=>{
  const {resetPendingEntries}=await import('../src/turns.js')
  const {actor,member,writes,pools}=deployed(t)
  member.flags={mutts:{lateDeployment:true}}
  pools(6,4)
  globalThis.game.user.isActiveGM=true
  await resetPendingEntries()
  assert.equal(writes.length,0)
  actor.getFlag=()=>undefined
  globalThis.game.user.isActiveGM=false
  await resetPendingEntries()
  assert.equal(writes.length,0)
  globalThis.game.user.isActiveGM=true
  await resetPendingEntries()
  assert.equal(writes.length,1)
  assert.equal(JSON.parse(writes[0][0].updates[0]['system.portable']).play.root.ap,0)
})

test('Unsummoning preserves both AP pools and leaves the once-per-turn grant intact',async t=>{
  const {child,scene,writes,pools}=deployed(t,[])
  pools(5,0)
  const data=JSON.parse(child.system.portable)
  data.session.state.ap=2
  child.system.portable=JSON.stringify(data)
  await unsummon(child,scene)
  const updates=writes[0].flatMap(op=>op.updates)
  const changed=updates.filter(row=>row['system.portable'])
  assert.equal(changed.length,0)
  assert.ok(updates.every(row=>!Object.keys(row).some(key=>key.includes('autonomousTurn'))))
})

test('Deployment · place the missing portrait in its Region, reuse existing tokens and skip removed Summons',async t=>{
  const {deploymentTokens}=await import('../src/deployment-tokens.js')
  const {child,actor,scene,member,entry}=deployed(t)
  scene.grid={size:100,getSnappedPoint:p=>p}
  scene.dimensions={sceneRect:{x:0,y:0,right:400,bottom:200}}
  scene.regions=[1,2].map(zone=>({flags:{mutts:{zone}},testPoint:p=>p.x<200?zone===1:zone===2}))
  const existing=scene.tokens[0]
  Object.assign(existing,{x:100,y:0,width:1,height:1})
  member.token={id:'main',actor,parent:scene,x:0,y:0,width:1,height:1}
  scene.tokens.push(member.token)
  scene.tokens.get=id=>scene.tokens.find(t=>t.id===id)
  const item=independent(portrait)
  item.actor=actor
  actor.items.push(item)
  actor.getTokenDocument=data=>({parent:scene,width:1,height:1,toObject:()=>data})
  const id=readItem(item).entry.id
  const [moves,create]=await deploymentTokens(member,1,{[entry.id]:1,[id]:2})
  assert.deepEqual(moves.updates.map(m=>m._id),['main',existing.id])
  assert.equal(create.data.length,1)
  const token=create.data[0]
  assert.equal(token.texture.src,portrait)
  assert.equal(token.flags.mutts.independentItem,item.uuid)
  assert.equal(token.flags.mutts.zone,2)
  assert.equal(token.x,200)
  assert.equal((await deploymentTokens(member,1,{[entry.id]:1,[id]:null})).length,1)
  // Only two squares in Zone 1. A departing Summon leaves its square free.
  scene.dimensions.sceneRect.bottom=100
  for(const removed of [true,false]){
    existing.flags.mutts.removed=existing.hidden=removed
    const [depart,arrive]=await deploymentTokens(member,1,{[entry.id]:null,[id]:1})
    assert.equal(depart.updates[1]['flags.mutts.removed'],true)
    assert.equal(arrive.data[0].x,100)
  }
  scene.tokens.push({id:'hidden',parent:scene,x:100,y:0,width:1,height:1,hidden:true})
  await assert.rejects(deploymentTokens(member,1,{[entry.id]:null,[id]:1}),/No open position/)
  scene.tokens.pop()
  // Swap occupied squares between Zones, even with a larger Independent.
  scene.regions[0].testPoint=p=>p.x<=100
  scene.regions[1].testPoint=p=>p.x>100
  existing.x=0
  for(const width of [1,2]){
    existing.width=width
    member.token.x=width*100
    scene.dimensions.sceneRect.right=member.token.x+100
    const [swap]=await deploymentTokens(member,1,{[entry.id]:2,[id]:null})
    assert.deepEqual(swap.updates.map(m=>m.x),[0,100])
  }
  scene.dimensions.sceneRect.right=400
  // Three occupied destinations, with priority for the two-square token.
  for(let i=0;i<2;i++){
    actor.items.reverse()
    const [swap,add]=await deploymentTokens(member,1,{[entry.id]:2,[id]:2})
    assert.deepEqual(swap.updates.map(m=>m.x),[0,100])
    assert.equal(add.data[0].x,300)
  }
  member.token.x=0
  existing.x=100
  existing.width=1
  scene.dimensions.sceneRect.bottom=200
  scene.regions=[]
  const [,free]=await deploymentTokens(member,1,{[entry.id]:1,[id]:1})
  assert.equal(free.data[0].y,100)
  assert.equal(child.uuid,existing.flags.mutts.independentItem)

  // With two equal 2x2 footprints, centering the first one strands the second.
  scene.regions=[{flags:{mutts:{zone:1}},testPoint:p=>p.x<400 && p.y<200}]
  scene.dimensions.sceneRect.bottom=400
  Object.assign(member.token,{width:2,height:2,x:100})
  actor.getTokenDocument=data=>({parent:scene,width:2,height:2,toObject:()=>data})
  for(const y of [0,200]){
    member.token.y=y
    const [move,add]=await deploymentTokens(member,1,{[entry.id]:null,[id]:1})
    assert.deepEqual([move.updates[0].x,add.data[0].x].sort((a,b)=>a-b),[0,200])
    assert.equal(member.token.x,100)
  }
})

test('Deployment · search starts near the token and skips unrelated Regions',async t=>{
  const {nearest}=await import('../src/zone-position.js')
  const {scene}=deployed(t)
  let checks=0
  scene.grid={size:100}
  scene.dimensions={sceneRect:{x:0,y:0,right:12000,bottom:12000}}
  scene.regions=[{flags:{mutts:{zone:1}},testPoint:()=>assert.fail('unrelated Region')},
    {flags:{mutts:{zone:2}},testPoint:()=>++checks}]
  const token={x:11040,y:10751,parent:scene,width:1,height:1}
  assert.deepEqual(nearest(token,2),{x:11000,y:10800})
  assert.equal(checks,1)
})

test('Independent AP · loss checks both eligible pools after reservation and charges the selected one',async t=>{
  const {criticalOptions}=await import('../src/critical.js')
  const {settleDebit}=await import('../src/skill-debit.js')
  const {child,actor,pools}=deployed(t)
  const raw=JSON.parse(child.system.portable)
  raw.entry.tags.push(tag('independent.autonomous-n',{N:'2'}))
  const roll={roller:child.uuid,encounterId:'test',degrees:-1,payment:{amount:1}}
  child.getFlag=(_,k)=>k==='appliedCards'?{card_payment:{funding:[],details:'Paid'}}:undefined
  const pay=id=>settleDebit(child,roll,'card','effort',id)
  for(const [own,parent] of [[0,1],[1,0],[1,1],[0,0]]){
    pools(parent,0)
    raw.session.state.ap=own
    child.system.portable=JSON.stringify(raw)
    assert.equal(!!criticalOptions(child,roll).effort,!!(own||parent))
    if(!own&&!parent)assert.throws(()=>pay(),/No Action Points/)
    if(own&&parent)assert.throws(()=>pay(),/Choose/)
    if(own)assert.equal(JSON.parse(pay(child.uuid).changes['system.portable']).session.state.ap,0)
    if(parent)assert.equal(JSON.parse(pay(actor.uuid).operations[0].updates[0]['system.portable']).play.root.ap,0)
  }
  pools(1,0)
  raw.entry.tags.push(tag('independent.self-directed'))
  child.system.portable=JSON.stringify(raw)
  assert.equal(criticalOptions(child,roll).effort,undefined)
  assert.throws(()=>pay(actor.uuid),/No Action Points/)
})

test('Deployment · the active GM checks the requesting player and scene before accepting choices',async t=>{
  const {handleDeployment}=await import('../src/activation.js')
  const {actor,member,combat,scene}=deployed(t)
  globalThis.game.user.isActiveGM=true
  scene.active=true
  member.token={parent:scene}
  combat.combatants.get=id=>id===member.id?member:undefined
  const user={active:true,viewedScene:scene.id}
  const input={scene:scene.id,member:member.id,round:combat.round,combat:combat.id,selected:[]}
  actor.testUserPermission=()=>false
  await assert.rejects(handleDeployment(input,{user}),/ownership/)
  actor.testUserPermission=()=>true
  await assert.rejects(handleDeployment({...input,scene:'other'},{user}),/ownership/)
  await assert.rejects(handleDeployment(input,{user:{...user,active:false}}),/ownership/)
  await assert.rejects(handleDeployment({...input,round:1},{user}),/ownership/)
  globalThis.game.combats.get=id=>id===combat.id?combat:undefined
  globalThis.game.combat=undefined
  globalThis.canvas.scene={id:'other'}
  // Already placed on the Player's Scene. The GM still reaches the duplicate check.
  await assert.rejects(handleDeployment(input,{user}),/Deployment has changed/)
  await assert.rejects(handleDeployment({...input,combat:'other'},{user}),/ownership/)
  combat.active=false
  await assert.rejects(handleDeployment(input,{user}),/ownership/)
})

test('MUTTS world settings · one plain-text line per Reaction mode, then the mandatory rule',async()=>{
  const {reactionSetting}=await import('../src/combat-settings.js')
  assert.deepEqual(Object.keys(reactionSetting.choices),['Guided','Assisted','Manual'])
  const lines=reactionSetting.hint.split('\n')
  assert.equal(lines.length,4)
  assert.match(lines[0],/^Guided \(default\)/)
  assert.match(lines[1],/^Assisted/)
  assert.match(lines[2],/Combat targets are still required/)
  assert.equal(lines[3],'[Automatic] Reactions are always mandatory.')
  assert.doesNotMatch(reactionSetting.hint,/<[^>]*>/)
})

test('Edition 55 · a stale Summon preview cannot restore AP after the balance changes', async t=>{
  const {summonOperations}=await import('../src/summoning.js')
  const {child,scene,prior,entry,writes}=deployed(t)
  prior.children[entry.id]=null
  const data=JSON.parse(child.system.portable)
  data.entry.tags.push(tag('independent.autonomous-n',{N:'2'}))
  data.session.state.ap=2
  child.system.portable=JSON.stringify(data)
  const before=reviewSummon(child,scene)
  assert.equal(before.retained,2)
  assert.equal(before.grant,2)
  data.session.state.ap=1
  child.system.portable=JSON.stringify(data)
  await assert.rejects(summonOperations(child,scene,2,false,before.signature),/Review again/)
  assert.deepEqual(writes,[])
})

test('membership reads reuse the same portable data and follow replacement on the same Item',()=>{
  const item=independent()
  const first=itemHeader(item)
  assert.equal(first.fn,'Independent')
  assert.equal(itemHeader(item),first)
  const data=JSON.parse(item.system.portable)
  data.entry.id='new-id'
  data.entry.function='Action'
  item.system.portable=JSON.stringify(data)
  const next=itemHeader(item)
  assert.equal(next.id,'new-id')
  assert.equal(next.fn,'Action')
  assert.notEqual(next,first)
})

test('A GM on another Scene settles both Critical AP outcomes against the original encounter',async t=>{
  const {child,actor,pools,combat,prior,entry}=deployed(t)
  const {criticalOptions}=await import('../src/critical.js')
  const {settleDebit,refundWaiting}=await import('../src/skill-debit.js')
  const raw=JSON.parse(child.system.portable)
  raw.entry.tags.push(tag('independent.autonomous-n',{N:'2'}))
  raw.session.state.ap=1
  child.system.portable=JSON.stringify(raw)
  pools(3,0)
  child.getFlag=(_,k)=>k==='appliedCards'?{card_payment:{funding:[{parent:false,amount:1}],details:'Paid',costs:[]}}:undefined
  const roll={roller:child.uuid,encounterId:combat.id,degrees:-1,payment:{amount:1},automatic:true}
  globalThis.canvas.scene={id:'other'}
  globalThis.game.combat=undefined
  assert.ok(criticalOptions(child,roll).effort)
  const loss=settleDebit(child,roll,'card','effort',actor.uuid)
  assert.equal(JSON.parse(loss.operations[0].updates[0]['system.portable']).play.root.ap,2)
  const refund=()=>settleDebit(child,{...roll,degrees:11},'card','free')
  prior.children[entry.id]=null
  assert.equal(refundWaiting(child,roll,'card'),true)
  assert.throws(refund,/original combat/)
  prior.children[entry.id]=3
  assert.equal(refundWaiting(child,roll,'card'),false)
  assert.equal(JSON.parse(refund().changes['system.portable']).session.state.ap,2)
  globalThis.game.combat={...combat,id:'another'}
  combat.active=false
  assert.equal(criticalOptions(child,roll).effort,undefined)
  assert.throws(refund,/original combat/)
  combat.active=true
  combat.combatants=[]
  assert.throws(refund,/original combat/)
})

test('Deployment · a different Zone cannot exhaust retries or repeat a blocked search',async t=>{
  const {deploymentTokens}=await import('../src/deployment-tokens.js')
  const {actor,member,scene,entry}=deployed(t)
  scene.grid={size:100}
  scene.dimensions={sceneRect:{x:0,y:0,right:1600,bottom:200}}
  let checks=0
  scene.regions=[{flags:{mutts:{zone:1}},testPoint:p=>{checks++;return p.x<400}},
    {flags:{mutts:{zone:2}},testPoint:p=>p.x>=400}]
  Object.assign(scene.tokens[0],{id:'a',x:800,y:0,width:2,height:2})
  member.token={id:'main',actor,parent:scene,x:100,y:0,width:2,height:2}
  scene.tokens.push(member.token)
  const choices={[entry.id]:2}
  for(const [id,x,zone] of [['d',1000,2],['z',1400,1]]){
    const item=independent(portrait)
    Object.assign(item,{id,uuid:actor.uuid+'.Item.'+id,actor})
    actor.items.push(item)
    choices[readItem(item).entry.id]=zone
    scene.tokens.push({id,name:id,flags:{mutts:{independentItem:item.uuid}},x,y:0,width:2,height:2,parent:scene})
  }
  const [moves]=await deploymentTokens(member,1,choices)
  assert.deepEqual(moves.updates.map(m=>m.x),[0,800,1000,200])
  scene.tokens.push({id:'fixed',parent:scene,x:0,y:0,width:2,height:2})
  checks=0
  await assert.rejects(deploymentTokens(member,1,choices),/No open position/)
  assert.ok(checks<300,'independent of how many positions are free in Zone 2')
})

test('Paid token reuse and Redeploy go through the active GM even with token creation permission',async t=>{
  const {child,entry,scene,prior,writes}=deployed(t,['Draining 5'])
  scene.tokens[0].id='old'
  const board={ready:true,scene},requests=[]
  globalThis.game.users={activeGM:{query:async(_,data)=>{requests.push(data);return false}}}
  for(const redeploy of [false,true]){
    prior.children[entry.id]=redeploy?3:null
    const expected=reviewSummon(child,scene).signature
    await assert.rejects(placeIndependent(child,board,{x:0,y:0},2,{expected,redeploy}),/GM could not confirm/)
    assert.equal(requests.at(-1).token,'old')
    assert.equal(requests.at(-1).action,redeploy?'Redeploy':'Summon')
    assert.equal(requests.at(-1).expected,expected)
  }
  assert.equal(writes.length,0)
})

test('Concurrent paid Summons share the owner lock and a stale retry cannot issue another Paid receipt',async t=>{
  const {handlePlacement}=await import('../src/independent-token.js')
  const {child,actor,entry,scene,combat,prior,pools}=deployed(t,['Draining 5'])
  const {game}=globalThis
  scene.active=true
  scene.dimensions={rect:{contains:()=>true}}
  game.scenes=new Map([[scene.id,scene]])
  game.combats.get=id=>combat.id===id?combat:undefined
  game.user.isActiveGM=true
  const player={active:true,viewedScene:scene.id}
  actor.testUserPermission=child.testUserPermission=()=>true
  actor.items.has=id=>actor.items.some(item=>item.id===id)
  pools(3,10)
  const raw=JSON.parse(child.system.portable)
  raw.entry.id=globalThis.crypto.randomUUID()
  const other={...child,id:'other',uuid:'Actor.a.Item.other',system:{portable:JSON.stringify(raw)}}
  actor.items.push(other)
  scene.tokens.push({id:'other',parent:scene,flags:{mutts:{independentItem:other.uuid}}})
  prior.children[entry.id]=prior.children[raw.entry.id]=null
  for(const token of scene.tokens)token.flags.mutts.removed=true
  setup(t,{document:{createElement:()=>({append(){},outerHTML:''})},
    ChatMessage:{getSpeaker:()=>({}),applyMode:data=>data},fromUuidSync:id=>actor.items.find(item=>item.uuid===id)})
  const request={scene:scene.id,combat:combat.id,action:'Summon',item:child.uuid,token:'t',x:0,y:0,zone:2,
    expected:reviewSummon(child,scene).signature}
  const second=reviewSummon(other,scene).signature
  const remote=()=>handlePlacement(request,{user:player})
  const local=()=>placeIndependent(other,{ready:true,scene},{x:0,y:0},3,{expected:second})
  let finish,started
  const entered=new Promise(resolve=>{started=resolve})
  let receipts=0
  globalThis.foundry.documents.modifyBatch=async operations=>{
    started()
    await new Promise(resolve=>{finish=resolve})
    actor.system.portable=operations[0].updates[0]['system.portable']
    receipts+=operations.filter(op=>op.documentName==='ChatMessage').length
  }
  const first=remote()
  await Promise.race([entered,first])
  await assert.rejects(local(),/previous placement/)
  finish()
  await first
  assert.equal(JSON.parse(actor.system.portable).play.root.damage,15)
  await assert.rejects(local(),/Review again/)
  assert.equal(receipts,1)
  await assert.rejects(handlePlacement({...request,token:'other'},{user:player}),/ownership/)
  globalThis.canvas.scene={id:'elsewhere'}
  game.combat=undefined
  await assert.rejects(remote(),/Review again/)
})

test('Deployment · fit four large tokens in a tightly packed Zone before exhausting retries',async t=>{
  const {deploymentTokens}=await import('../src/deployment-tokens.js')
  const {actor,member,scene,entry}=deployed(t)
  scene.grid={size:100,getSnappedPoint:p=>p}
  scene.regions=[{flags:{mutts:{zone:1}},testPoint:()=>true}]
  scene.tokens.length=0
  scene.tokens.get=id=>scene.tokens.find(t=>t.id===id)
  const choices={[entry.id]:1}
  for(const id of ['d','e']){
    const item=independent(portrait)
    Object.assign(item,{id,uuid:actor.uuid+'.Item.'+id,actor})
    actor.items.push(item)
    choices[readItem(item).entry.id]=1
  }
  for(const size of [3,4]){
    const side=100*size
    scene.dimensions={sceneRect:{x:0,y:0,right:2*side,bottom:2*side}}
    member.token={id:'main',actor,parent:scene,x:200,y:200,width:size,height:size}
    scene.tokens[0]=member.token
    actor.getTokenDocument=data=>({parent:scene,width:size,height:size,toObject:()=>data})
    const [moves,creates]=await deploymentTokens(member,1,choices)
    const points=[...moves.updates,...creates.data].map(({x,y})=>[x,y])
    assert.deepEqual(points.sort(),[[0,0],[0,side],[side,0],[side,side]])
    scene.dimensions.sceneRect.right-=100
    await assert.rejects(deploymentTokens(member,1,choices),/search limit/)
  }
})

test('Criticals · a pending Independent choice takes precedence over Unsummon and Redeploy',async t=>{
  const {pendingSummonCritical,summonOperations}=await import('../src/summoning.js')
  const {child,actor,scene,combat,writes}=deployed(t)
  const roll={roller:child.uuid,criticalChoiceRequired:true,encounterId:combat.id,degrees:5}
  const message={id:'a',flags:{mutts:{rollCard:roll}},visible:true,isContentVisible:true}
  globalThis.game.messages=[message]
  assert.equal(pendingSummonCritical(child).message,message)
  assert.equal(pendingSummonCritical(actor),undefined)
  await assert.rejects(summonOperations(child,scene,2,true),/Finish the Critical Choice/)
  roll.degrees=-5
  assert.match(pendingSummonCritical(child).reason,/Awaiting GM Choice/)
  assert.equal(pendingSummonCritical(child,{id:'other'}),undefined)
  message.isContentVisible=false
  assert.equal(pendingSummonCritical(child),undefined)
  message.isContentVisible=true
  roll.criticalChoice='effort'
  assert.equal(pendingSummonCritical(child),undefined)
  assert.equal(writes.length,0)
  await unsummon(child,scene)
  assert.equal(writes.length,1)
})
