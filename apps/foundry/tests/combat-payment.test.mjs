import assert from 'node:assert/strict'
import {test} from 'node:test'
import {navigateSurprise, phaseAt, roundSchedule} from '../src/combat-phases.js'
import {canUseDeployment, defaultPayment, preparePayment} from '../src/payment.js'

test('Combat Rounds · Deployment, optional Surprise, and native forward/backward navigation',()=>{
  const combat={getFlag:()=>roundSchedule(['b','d']),turns:['a','b','c','d','e'].map(id=>({id,actor:{}})),
    settings:{},getTimeDelta:()=>5}
  function navigate(round,turn,direction){
    const data={round,turn}
    navigateSurprise(combat,data,{direction,worldTime:{}})
    return [data.round,data.turn]
  }
  assert.deepEqual(navigate(2,0,1),[2,1])
  assert.deepEqual(navigate(2,2,1),[2,3])
  assert.deepEqual(navigate(2,4,1),[3,0])
  assert.deepEqual(navigate(2,4,-1),[2,3])
  assert.deepEqual(navigate(2,0,-1),[1,4])
  combat.settings.skipDefeated=true
  combat.turns[1].isDefeated=true
  assert.deepEqual(navigate(2,0,1),[2,3])
  combat.getFlag=()=>roundSchedule([])
  assert.equal(phaseAt(combat,1).mode,'deployment')
  assert.equal(phaseAt(combat,2).mode,'normal')
  assert.equal(phaseAt(combat,10).mode,'normal')
})

test('Action Points · base cost, Exhausting, N Free and independent non-AP costs',async()=>{
  const combat={id:'fight',getFlag:()=>roundSchedule([]),round:1}
  for(const fn of ['Action','Reaction','Expertise']){
    const roll={fn,skillId:'a',roller:'Actor.a',deployment:true,innate:true,
      costs:[{kind:'counter',freeUse:true,counter:'free'},{kind:'damage'}],degrees:-10}
    await preparePayment(roll,[combat])
    assert.equal(roll.payment.amount,1)
    assert.equal(roll.payment.counter,'free')
    assert.deepEqual(roll.costs,[{kind:'damage'}])
    assert.equal(!!roll.payment.innate,fn==='Reaction')
    assert.equal(!!roll.payment.deployments?.length,fn==='Action')
  }
  const invalid={fn:'Action',deployment:true,stuntTags:['Deployment']}
  await preparePayment(invalid,[combat])
  assert.equal(invalid.payment.deployments,undefined)
  const stunted={fn:'Action',stuntFreeUse:true,costs:[]}
  await preparePayment(stunted,[combat])
  assert.deepEqual(stunted.payment,{amount:1,stuntFreeUse:true})
  const exhausting={fn:'Reaction',costs:[{kind:'ap',amount:3}]}
  await preparePayment(exhausting,[combat])
  assert.deepEqual(exhausting.payment,{amount:3})
  const untrained={fn:'Untrained'}
  await preparePayment(untrained,[combat])
  assert.equal(untrained.payment.amount,1)
  for(const [fn,encounters] of [['Universal',[combat]],['Expertise',[]],['Action',[]]]){
    const roll={fn}
    await preparePayment(roll,encounters)
    assert.equal(roll.payment,undefined)
  }
})

test('Payment preselects a remaining Free Use before the first affordable AP pool',()=>{
  const ap={id:'ap/Actor.a',doc:{}},free={id:'free'},paid={id:'paid'}
  const stuntFree={id:'stuntFree'},critical={id:'critical'}
  assert.equal(defaultPayment([critical],'free'),critical)
  assert.equal(defaultPayment([critical,free,ap]),free)
  assert.equal(defaultPayment([ap,free,stuntFree,paid]),stuntFree)
  assert.equal(defaultPayment([ap,free,paid]),free)
  assert.equal(defaultPayment([{...ap,disabled:true},free,paid]),free)
  assert.equal(defaultPayment([ap,{...free,disabled:true},paid]),ap)
  assert.equal(defaultPayment([ap,paid]),ap)
  assert.equal(defaultPayment([{...ap,disabled:true},{...free,disabled:true},paid]),undefined)
})

test('Deployment · a free use cannot survive a pass or be reopened by rewinding a completed round',()=>{
  const flags={roundPhases:roundSchedule([])}, actorFlags={}
  const combat={id:'fight',started:true,round:1,getFlag:(_,key)=>flags[key]}
  const actor={getFlag:(_,key)=>actorFlags[key]}
  assert.equal(canUseDeployment(combat,actor,'skill'),false)
  flags.deploymentReview='open'
  assert.equal(canUseDeployment(combat,actor,'skill'),true)
  actorFlags.deploymentUses={skill:true}
  assert.equal(canUseDeployment(combat,actor,'skill'),false)
  assert.equal(canUseDeployment(combat,actor,'second'),true)
  actorFlags.deploymentPassed={fight:true}
  assert.equal(canUseDeployment(combat,actor,'second'),false)
  delete actorFlags.deploymentPassed
  combat.round=2
  assert.equal(canUseDeployment(combat,actor,'second'),false)
  flags.deploymentReview='complete'
  combat.round=1
  assert.equal(canUseDeployment(combat,actor,'second'),false)
})

test('Stunted Free Uses share the Skill user’s allowance until their next granted turn',async()=>{
  const actor={uuid:'Actor.scout'},caster={actor,id:'scout'}
  let count=2
  const combat={id:'fight',active:true,combatants:[caster],getFlag:()=>({scout:{count}})}
  const originalGame=globalThis.game,originalResolve=globalThis.fromUuidSync
  globalThis.game={};globalThis.fromUuidSync=()=>actor
  async function payment(skillId,limit){
    const roll={fn:'Action',roller:actor.uuid,skillId,stuntFreeLimit:limit}
    await preparePayment(roll,[{...combat,id:'previous',active:false,getFlag:()=>undefined},combat])
    return roll.payment
  }
  try{
    const first=await payment('Signal',1),second=await payment('Signal',2)
    assert.equal(first.stuntPool,second.stuntPool)
    assert.equal(second.stuntLimit,2)
    assert.notEqual((await payment('Leap',1)).stuntPool,first.stuntPool)
    count++
    assert.notEqual((await payment('Signal',1)).stuntPool,first.stuntPool)
    const ap={id:'ap/scout',doc:actor}
    assert.equal(defaultPayment([{id:'stuntFree',disabled:true},ap]),ap)
  }finally{globalThis.game=originalGame;globalThis.fromUuidSync=originalResolve}
})

test('Skill Rules · receipts gate every cost and cleanup closes a previously paid roll', async t=>{
  const {outstanding,rollExpired,checkRoll}=await import('../src/roll-status.js')
  const roll={sceneRevision:'initial',roller:'Actor.a',payment:{amount:1},costs:[{kind:'boon'}]}
  const history={}
  const message={id:'abc',getFlag:(_,key)=>key==='rollCard'?roll:history}
  const before=globalThis.fromUuidSync
  t.after(()=>{globalThis.fromUuidSync=before})
  let revision
  globalThis.fromUuidSync=()=>({getFlag:(_,key)=>key==='cleanupRevision'?revision:undefined})
  assert.throws(()=>checkRoll(message,'abc_0'),/Pay/)
  history.payment={key:'abc_payment'}
  assert.equal(outstanding(message,roll),true)
  history.cost={key:'abc_cost_0'}
  assert.equal(outstanding(message,roll),false)
  revision='next'
  assert.equal(rollExpired(roll),true)
  assert.throws(()=>checkRoll(message,'abc_0'),/expired/)
})

test('Paying Skill Costs · AP and Damage are prepared together, including both Critical payment choices', async t=>{
  const {newActor}=await import('../src/exchange.ts')
  const {prepareDebit}=await import('../src/skill-debit.js')
  const actor={...newActor('character','Scout'),uuid:'Actor.scout',isOwner:true,documentName:'Actor',effects:[],getFlag:()=>undefined}
  const data=JSON.parse(actor.system.portable)
  data.play.root.ap=3
  actor.system.portable=JSON.stringify(data)
  const roll={funding:{id:'ap/Actor.scout'},payment:{amount:2},costs:[{kind:'damage',amount:1}]}
  const original=globalThis.game
  t.after(()=>{globalThis.game=original})
  globalThis.game={}
  const effort={...roll,critical:true,degrees:-2,criticalChoice:'effort'}
  assert.throws(()=>prepareDebit(actor,effort),/No Action Points/)
  globalThis.game.combat={started:true,round:2,combatants:[{actor}]}
  assert.throws(()=>prepareDebit(actor,{...effort,payment:{amount:3}}),/No Action Points/)
  for(const [choice,ap] of [[undefined,1],['effort',0],['free',3]]){
    const result=prepareDebit(actor,{...roll,critical:!!choice,degrees:choice==='effort'?-2:3,criticalChoice:choice})
    const next=JSON.parse(result.changes['system.portable']).play.root
    assert.equal(next.ap,ap)
    assert.equal(next.damage,1)
    assert.equal(JSON.parse(actor.system.portable).play.root.ap,3)
  }
  assert.throws(()=>prepareDebit(actor,{...roll,payment:{amount:4}}),/unavailable/)
  assert.throws(()=>prepareDebit(actor,{...roll,costs:[{kind:'counter',counter:'empty',counterLabel:'Charges'}]}),/remaining/)
})

test('Reaction Skills · payment and Critical choice precede trigger visibility',async()=>{
  const {reactionEvent}=await import('../src/reaction-events.js')
  const roll={roller:'Actor.scout',eventTags:['action'],funding:{id:'free'},criticalChoiceRequired:true}
  const message={visible:true,isContentVisible:true,flags:{mutts:{rollCard:roll}}}
  const rows=[{token:'Token.one',label:'Scout',doc:{uuid:roll.roller}}]
  assert.equal(await reactionEvent(message,rows),undefined)
  roll.criticalChoice='double'
  assert.equal(await reactionEvent(message,rows),undefined)
  roll.costReceipt='1 Free Use'
  assert.equal((await reactionEvent(message,rows)).source,'Token.one')
})

test('Reaction Skills · an unresolved grandchild suspends its ancestors and hides private responses',async()=>{
  const {pendingChildren,linkedRolls}=await import('../src/reaction-events.js')
  const child=(id,triggerMessage,pending)=>({id,visible:true,isContentVisible:true,flags:{mutts:{
    rollCard:{triggerMessage,effects:pending?[{action:'damage'}]:[]}}}})
  const parent=child('a',undefined,true),one=child('b','a',false),two=child('c','b',true)
  const original=globalThis.game
  globalThis.game={messages:[parent,one,two]}
  try{
    assert.deepEqual(pendingChildren(parent),[two])
    assert.equal(linkedRolls(parent)[0].pending,true)
    two.isContentVisible=false
    assert.deepEqual(pendingChildren(parent),[])
    two.isContentVisible=true
    two.flags.mutts.rollCard.effects=[]
    assert.equal(linkedRolls(parent)[0].pending,false)
  }finally{globalThis.game=original}
})

test('A reserved Critical settles once at zero AP and never charges Damage again',async t=>{
  const {newActor}=await import('../src/exchange.ts')
  const {prepareDebit,settleDebit}=await import('../src/skill-debit.js')
  const paid={}
  const actor={...newActor('character','Scout'),uuid:'Actor.scout',isOwner:true,documentName:'Actor',effects:[],
    getFlag:(_,key)=>key==='appliedCards'?paid:undefined}
  const priorGame=globalThis.game
  t.after(()=>{globalThis.game=priorGame})
  globalThis.game={combat:{started:true,round:2,combatants:[{actor}]}}
  const data=JSON.parse(actor.system.portable)
  data.play.root.ap=2
  actor.system.portable=JSON.stringify(data)
  const roll={funding:{id:'ap/Actor.scout'},payment:{amount:2},costs:[{kind:'damage',amount:1}],criticalChoiceRequired:true}
  const reservation=prepareDebit(actor,roll)
  paid.card_payment=reservation.value
  actor.system.portable=reservation.changes['system.portable']
  assert.equal(JSON.parse(actor.system.portable).play.root.ap,0)
  assert.deepEqual(settleDebit(actor,roll,'card','double').changes,{})
  const next=JSON.parse(settleDebit(actor,roll,'card','free').changes['system.portable']).play.root
  assert.equal(next.ap,2)
  assert.equal(next.damage,1)
})

test('Deployment applies only to participating Actors and their Independent pools',async t=>{
  const {deploying}=await import('../src/combat-phases.js')
  const original=globalThis.game
  t.after(()=>{globalThis.game=original})
  const actor={uuid:'Actor.1'},combat={started:true,round:1,combatants:[{actor}]}
  globalThis.game={combat}
  assert.equal(deploying(actor),true)
  assert.equal(deploying({actor}),true)
  assert.equal(deploying({uuid:'Actor.2'}),false)
  combat.round=2
  assert.equal(deploying(actor),false)
})

test('Combat Rules · a recreated token skips only its already granted turn in this encounter',()=>{
  const member=(id,tokenId=id)=>({id,tokenId,sceneId:'s',actorId:'shared',actor:{}})
  const turns=[member('current'),member('returned','one'),member('other','two')]
  const flags={tokenTurns:{s_one_shared:{member:'original',round:3}}}
  const combat={turns,getFlag:(_,key)=>flags[key],round:3,turn:0,settings:{skipDefeated:true},
    getTimeDelta:(_r,_i,r,i)=>r*10+i}
  function move(round){
    const data={round,turn:1},options={direction:1,worldTime:{delta:1}}
    navigateSurprise(combat,data,options)
    return [data.round,data.turn,options.worldTime.delta]
  }
  assert.deepEqual(move(3),[3,2,32])
  turns[2].isDefeated=true
  assert.deepEqual(move(3),[4,0,40])
  assert.deepEqual(move(4),[4,1,1])
  turns[1].sceneId='elsewhere'
  assert.deepEqual(move(3),[3,1,1])
  turns[1].sceneId='s'
  delete flags.tokenTurns
  assert.deepEqual(move(3),[3,1,1])
})
