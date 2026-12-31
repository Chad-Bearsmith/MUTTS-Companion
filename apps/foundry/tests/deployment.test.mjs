import assert from 'node:assert/strict'
import test from 'node:test'
import {registerDeployment} from '../src/deployment.js'
import {registerInitiative} from '../src/initiative.js'

function encounter(t) {
  const saved={game:globalThis.game,Hooks:globalThis.Hooks,CONFIG:globalThis.CONFIG,ui:globalThis.ui}
  t.after(()=>Object.assign(globalThis,saved))
  const hooks={}, queries={}, writes=[], updates=[], notes=[]
  const owner={id:'player',active:true}, gm={id:'gm',active:true,isGM:true,isActiveGM:true}
  const users=[gm,owner]
  users.activeGM=gm
  const game={users,user:owner,combats:new Map()}
  class Combat {
    nextRound(){
      const data={round:this.round+1,turn:0}
      hooks.combatRound(this,data)
      updates.push(data)
      if(!game.user.isGM)assert.deepEqual(Object.keys(data),['round','turn'])
      this.round=data.round
      this.turn=data.turn
      return this
    }
  }
  Object.assign(globalThis,{game,CONFIG:{queries,Combat:{documentClass:Combat},Combatant:{documentClass:class {}}},
    Hooks:{on:(key,fn)=>hooks[key]=fn,once:()=>{}},ui:{notifications:{info:s=>notes.push(s),warn:s=>notes.push(s)}}})
  registerDeployment()
  registerInitiative()
  const member={id:'member',actor:{isOwner:true,items:[],testUserPermission:user=>user===owner}}
  const flags={}
  const combat=Object.assign(new globalThis.CONFIG.Combat.documentClass(),{id:'test',round:1,turn:0,started:true,
    settings:{skipDefeated:true},combatant:member,turns:[member],combatants:[member],
    getFlag:(_,key)=>flags[key],setFlag:(_,key,value)=>{
      assert.equal(game.user.isGM,true)
      writes.push([key,value]);flags[key]=value
    }})
  game.combats.set(combat.id,combat)
  const request=(step,user=owner)=>queries['mutts.reviewDeployment'](step,{user})
  gm.query=async(name,step)=>{
    assert.equal(name,'mutts.reviewDeployment')
    game.user=gm
    try {return await request(step)} finally {game.user=owner}
  }
  return {game,gm,owner,combat,writes,updates,notes,hooks,request,flags}
}

test('Deployment · the player advances once with native fields and only the GM records completion',async t=>{
  const {combat,game,gm,writes,updates,hooks}=encounter(t)
  combat.turns.push({id:'defeated',isDefeated:true})
  await Promise.all([combat.nextRound(),combat.nextRound()])
  assert.deepEqual(updates,[{round:2,turn:0}])
  const notify=()=>hooks.combatTurnChange(combat,{round:1},{round:2})
  await notify()
  assert.deepEqual(writes,[])
  game.user=gm
  await notify()
  await notify()
  assert.deepEqual(writes,[['deploymentReview','complete']])
})

test('Deployment · a player cannot finish an open review or advance on an unavailable or stale GM response',async t=>{
  const {combat,game,gm,updates,notes,flags}=encounter(t)
  flags.deploymentReview='open'
  gm.query=async()=>'open'
  await combat.nextRound({finishDeployment:true})
  assert.match(notes.pop(),/awaiting GM review/)
  delete flags.deploymentReview
  game.users.activeGM=null
  await combat.nextRound()
  assert.match(notes.pop(),/active GM/)
  game.users.activeGM=gm
  gm.query=async()=>{throw new Error('disconnected')}
  await combat.nextRound()
  assert.match(notes.pop(),/Try ending your turn again/)
  gm.query=async()=>{combat.turn++;return 'clear'}
  await combat.nextRound()
  assert.deepEqual(updates,[])
})

test('Deployment · the receiving GM verifies sender ownership and the exact final turn',async t=>{
  const {combat,gm,game,owner,request,writes}=encounter(t)
  const step={combat:combat.id,round:1,turn:0,combatant:'member'}
  assert.equal(await request(step),'stale')
  game.user=gm
  assert.equal(await request(step,{id:'other',active:true}),'stale')
  assert.equal(await request({...step,turn:1}),'stale')
  combat.turns.push({id:'later'})
  assert.equal(await request(step),'stale')
  combat.turns.pop()
  assert.equal(await request(step,owner),'clear')
  assert.deepEqual(writes,[])
})

test('Deployment · GM completion still uses one native advance and later rounds require no review',async t=>{
  const {game,gm,owner,combat,updates,flags}=encounter(t)
  game.user=gm
  flags.deploymentReview='open'
  await combat.nextRound({finishDeployment:true})
  game.user=owner
  game.users.activeGM=null
  await combat.nextRound()
  assert.deepEqual(updates,[{round:2,turn:0,'flags.mutts.deploymentReview':'complete'},{round:3,turn:0}])
})

test('End of Deployment · finish cannot bypass an unresolved final free roll',async t=>{
  const {game,gm,combat,updates,flags}=encounter(t)
  game.user=gm
  flags.deploymentReview='open'
  const roll={deploymentCombat:combat.id,effects:[{action:'damage'}]}
  game.messages=[{id:'last',visible:true,isContentVisible:true,getFlag:()=>undefined,flags:{mutts:{rollCard:roll}}}]
  await combat.nextRound({finishDeployment:true})
  assert.equal(updates.length,0)
  roll.effects=[]
  await combat.nextRound({finishDeployment:true})
  assert.equal(updates.length,1)
})

// Combat Rules · Deployment Round. The separate Deployment review still runs
// on the final placement, even if the actor has unresolved regular Skill uses.
test('a placed combatant advances without inspecting start or end of turn tasks',async t=>{
  const {combat,updates}=encounter(t)
  const c=combat.combatant
  c.parent=combat
  c.actor.system={portable:'{}'}
  c.actor.getFlag=(_,key)=>key==='placements'?{[combat.id]:{zone:2,children:{}}}:undefined
  await combat.nextRound()
  assert.deepEqual(updates,[{round:2,turn:0}])
})

// Deployment Round · a combatant joining after their Initiative slot still
// needs a placement before the free-use review and the first Normal Round.
for(const player of [false,true])test('Missed late placement holds the round for a '+(player?'Player':'GM'),async t=>{
  const {game,gm,combat,flags,updates}=encounter(t)
  if(!player)game.user=gm
  const late={id:'late',parent:combat,actor:{isOwner:true,documentName:'Actor',type:'character',items:[],system:{portable:JSON.stringify({play:{root:{ap:0}}})},getFlag(){}}}
  combat.turns.unshift(late)
  combat.combatants.unshift(late)
  combat.turn=1
  combat.update=async changes=>{
    assert.equal(game.user,gm)
    combat.turn=changes.turn
    combat.combatant=combat.turns[changes.turn]
    flags.deploymentReady=changes['flags.mutts.deploymentReady']
    flags.resumedPlacement=changes['flags.mutts.resumedPlacement']
  }
  await combat.nextRound()
  assert.equal(combat.round,1)
  assert.equal(combat.combatant,late)
  assert.equal(flags.deploymentReady,late.id)
  assert.deepEqual(updates,[])
  late.actor.getFlag=(_,key)=>key==='placements'?{test:{zone:2,children:{}}}:undefined
  late.actor.testUserPermission=user=>user.isGM||user===game.users[1]
  // A regular Next Turn now goes directly back through the GM's review.
  await combat.nextTurn()
  assert.equal(combat.round,2)
  assert.equal(updates.length,1)
})
