import assert from 'node:assert/strict'
import {test} from 'node:test'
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
  const delayed=autonomousGrant(item,state,{expire:true,deployed:false})
  assert.equal(state.ap,0)
  assert.equal(delayed,undefined)
  grant()
  assert.equal(state.ap,2)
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
