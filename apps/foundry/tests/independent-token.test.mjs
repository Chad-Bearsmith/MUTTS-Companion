import assert from 'node:assert/strict'
import {test} from 'node:test'
import {emptyIndependentBuild} from '@mutts/core/domain/sheet'
import {newActor,newItem,readItem,itemSource} from '../src/exchange.ts'
import {placeIndependent,repairIndependentArt} from '../src/independent-token.js'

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
