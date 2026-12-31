// SRD · Targeting, Deployment, Movement, Reaction Skills and Transferable.
// The tracker scopes combat. Placing a token doesn't deploy its Skill.
import test from 'node:test'
import assert from 'node:assert/strict'
import {tag} from '../../companion/tests/activation-fixture.ts'
import {targeting} from '@mutts/core/library/targeting'
import {combatFor,needsDeployment} from '../src/encounter.js'
import {inEncounter,departed} from '../src/combat-recipients.js'
import {rollRecipients,reactionScene} from '../src/scene-recipients.js'
import {transferPair} from '../src/reward-transfer.js'
import {casterCombats} from '../src/turns.js'
import {deploying} from '../src/combat-phases.js'
import {eventScope} from '../src/reaction-events.js'
import {handleDrag} from '../src/zone-controls.js'
import {tokenFor} from '../src/zone-position.js'
import {preparePayment} from '../src/payment.js'

function table(t) {
  const scene={id:'road',tokens:[]},documents=new Map()
  const combat={id:'fight',started:true,active:true,scene,round:3,combatants:[]}
  const game={user:{isGM:true},combat,combats:[combat],messages:[]}
  for(const [key,value] of Object.entries({game,canvas:{scene},fromUuidSync:id=>documents.get(id)})){
    const before=globalThis[key]
    t.after(()=>{globalThis[key]=before})
    globalThis[key]=value
  }
  function place(name,zone,fighting=false,existing){
    const actor=existing??{uuid:'Actor.'+name,name,type:'character',documentName:'Actor',items:[],isOwner:true}
    const token={id:name,actor,uuid:'Token.'+name,actorId:actor.uuid,name,actorLink:true,documentName:'Token',
      parent:scene,flags:{mutts:{zone}},getFlag(){},object:{isVisible:true}}
    scene.tokens.push(token)
    documents.set(actor.uuid,actor)
    documents.set(token.uuid,token)
    const member={actor,token,tokenId:name,id:name,parent:combat}
    if(fighting)combat.combatants.push(member)
    return {actor,token,member}
  }
  return {game,scene,combat,place,documents}
}

test('Combat actions, area expansion and Reaction offers share one roster, including private tokens',async t=>{
  const {game,place,combat}=table(t)
  const a=place('Caster',2,true), b=place('Guard',3,true), other=place('Bystander',3)
  const names=rows=>rows.map(r=>r.label)
  const action={roller:a.actor.uuid,fn:'Action'}
  assert.deepEqual(names(rollRecipients(action)),['Caster','Guard'])
  assert.deepEqual(names(rollRecipients({...action,roller:other.actor.uuid})),['Bystander'])
  assert.deepEqual(names(reactionScene()),['Caster','Guard'])
  assert.equal(eventScope(other.actor),'table')
  assert.equal(eventScope(a.actor),'fight/3')
  await preparePayment(action,casterCombats(action.roller))
  assert.equal(action.payment.amount,1)
  game.user.isGM=false
  b.actor.isOwner=false
  assert.deepEqual(names(rollRecipients(action)),['Caster','Guard'])
  assert.equal(rollRecipients(action)[1].doc.uuid,b.token.uuid)
  assert.equal(departed({eventScope:'table'},'b',b.actor,b.token.uuid),true)
  combat.combatants.pop()
  assert.equal(departed({eventScope:'fight/3',combatMembers:['b']},'b',b.actor,b.token.uuid),true)
  assert.deepEqual(names(reactionScene()),['Caster'])
  assert.equal(needsDeployment({...a.member,flags:{mutts:{lateDeployment:true}}}),true)
})

test('Linked tokens use the actual combatant for range, payment and deployment on the viewed scene',t=>{
  const {combat,game,scene,place}=table(t)
  const {actor,token}=place('Stand-in',1)
  const tracked=place('In combat',4,true,actor)
  assert.equal(inEncounter(combat,actor,token),false)
  assert.equal(tokenFor(actor),tracked.token)
  assert.deepEqual(rollRecipients({eventScope:'table'}),[])
  assert.deepEqual(rollRecipients({roller:actor.uuid}).map(r=>r.token),[tracked.token.uuid])
  combat.round=1
  assert.equal(deploying(actor),true)
  const other={id:'elsewhere',active:true,started:true,round:4,scene,combatants:[]}
  game.combat=other
  game.combats.push(other)
  assert.equal(combatFor(actor),undefined)
  assert.deepEqual(casterCombats(actor.uuid),[])
  assert.equal(eventScope(actor),'table')
  assert.equal(deploying(actor),false)
})

test('Transferable is symmetric and rechecks the recipients, assigned zones and active encounter',t=>{
  const {combat,place}=table(t)
  const a=place('A',1,true), b=place('B',2), c=place('C',1,true)
  assert.equal(transferPair(a.actor,b.actor),false)
  assert.equal(transferPair(b.actor,a.actor),false)
  assert.equal(transferPair(a.actor,c.actor),true)
  c.token.flags.mutts.zone=2
  assert.equal(transferPair(a.actor,c.actor),false)
  c.token.flags.mutts.zone=undefined
  assert.equal(transferPair(a.actor,c.actor),false)
  combat.started=false
  assert.equal(transferPair(b.actor,a.actor),true)
})

test('Mapped drag is ordinary positioning for bystanders and an unstarted tracker',t=>{
  const {combat,scene,place}=table(t)
  const {token,member}=place('Scout',1)
  scene.regions=[{flags:{mutts:{zone:1}},testPoint(){throw new Error('Unexpected combat path')}}]
  assert.equal(handleDrag(token,{x:250,y:0}),undefined)
  combat.combatants.push(member)
  combat.started=false
  assert.equal(handleDrag(token,{x:250,y:0}),undefined)
})

test('Outside combat numeric ranges can be ignored while retaining Self, Others and target counts',()=>{
  const source={key:'self',zone:1},rows=[source,{key:'far',zone:4},{key:'other',zone:5}]
  const rules=(...tags)=>targeting({function:'Action',tags},source,rows,false,undefined,false,true)
  assert.equal(rules(tag('range.same-zone')).problem(['far']),'')
  assert.equal(rules(tag('restriction.others')).problem(['self']),'Others Only')
  assert.equal(rules(tag('range.self-only')).problem(['far']),'Self Only')
  const blast=rules(tag('unique.explosive-n',{N:'1'}))
  assert.deepEqual(blast.expand(['far']),['far'])
  assert.equal(blast.problem(['far','other']),'')
  assert.equal(rules(tag('range.distance-1')).problem(['far','other']),'Too many targets.')
})

// Interpose · a successful Opposition keeps the original replacement even
// when the GM removes the combatant or deletes the token before recording it.
for(const deleted of [false,true])test('Interpose binds a departed guard with the token '+(deleted?'deleted':'still present'),async t=>{
  const {registerResponses}=await import('../src/responses.js')
  const {settleDeparted}=await import('../src/combat-recipients.js')
  const {selectionId}=await import('../src/card-history.js')
  const {pendingRoll}=await import('../src/reaction-events.js')
  const {game,combat,place,documents,scene}=table(t)
  const {actor}=place('Archer',2,true)
  const {token:victim}=place('Victim',2,true)
  const {token:guard}=place('Guard',2,true)
  guard.actor.testUserPermission=()=>true
  game.user.isActiveGM=true
  game.users={activeGM:game.user}
  const hooks={},done=Promise.withResolvers()
  const previous={Hooks:globalThis.Hooks,document:globalThis.document}
  t.after(()=>Object.assign(globalThis,previous))
  globalThis.Hooks={on:(name,fn)=>hooks[name]=fn,once(){}}
  globalThis.document={querySelectorAll:()=>[]}
  const message=id=>({id,visible:true,isContentVisible:true,author:game.user,flags:{mutts:{}},
    getFlag(_,name){return this.flags.mutts[name]}})
  const parent=message('attack'),child=message('guard')
  game.messages.push(parent,child)
  game.messages.get=id=>game.messages.find(m=>m.id===id)
  const original=await selectionId(parent,victim.uuid),replacement=await selectionId(parent,guard.uuid)
  const recipient=await selectionId(child,victim.uuid)
  const roll=parent.flags.mutts.rollCard={name:'Spark',roller:actor.uuid,fn:'Action',effects:[{action:'damage',label:'Fire'}],
    eventScope:'fight/3',eventTags:['attack'],declaredTargets:[original],combatMembers:[original],degrees:33}
  parent.flags.mutts.selectedRecipients={[original]:true}
  parent.update=changes=>{
    for(const [key,value] of Object.entries(changes)){
      const path=key.split('.'),last=path.pop()
      const row=path.reduce((obj,k)=>obj[k]??={},parent)
      if(last==='selectedRecipients')Object.assign(row[last],value)
      else row[last]=value
    }
    done.resolve()
  }
  child.flags.mutts={rollCard:{triggerMessage:parent.id,roller:guard.actor.uuid,interpose:replacement,
    eventTags:['defend','x:interpose'],name:'Guard',effects:[{action:'degrees',label:'Defend'}],eventScope:'fight/3',
    declaredTargets:[recipient],combatMembers:[recipient],linkTargets:{[recipient]:original},degrees:12},
    selectedRecipients:{[recipient]:true},history:{h:{key:'guard_0',effectOutcome:'success',selectionIds:[recipient],reactionValue:12}}}
  registerResponses()
  combat.combatants.pop()
  if(deleted){
    child.flags.mutts.rollCard.interposeToken=guard.uuid
    documents.delete(guard.uuid)
    scene.tokens.splice(scene.tokens.indexOf(guard),1)
    place('Other copy',3,false,guard.actor)
  }
  hooks.updateChatMessage(child)
  await done.promise
  assert.ok(roll.combatMembers.includes(replacement))
  assert.deepEqual(parent.flags.mutts.selectedRecipients,{[original]:false,[replacement]:true})
  await settleDeparted(parent,combat,()=>false)
  assert.equal(pendingRoll(parent),false)
  assert.equal(Object.values(parent.flags.mutts.history)[0].effectOutcome,'failure')
})
