import assert from 'node:assert/strict'
import test from 'node:test'
import {tagInstance,definitions} from '../src/tag-editor.js'
import {activeEntry,ignorePenalty} from '../src/declarations.js'
import {fortuneTasks,rollMode} from '../src/fortune.js'
import {rollProfile} from '../src/chat-card.js'
import {finalDegrees} from '../src/final-degrees.ts'
import {sceneRecipients} from '../src/scene-recipients.js'
import {prepareEffectTask} from '../src/effect-actions.js'
import {groupsOf} from '../src/effect-panel.js'
import {newActor,reference,catalog,effectSource} from '../src/exchange.ts'
import {boundRestriction} from '@mutts/core/library/build-cost'
import {automaticCounters} from '@mutts/core/library/skill-trackers'
import {spentSkill} from '../src/spent-skill.js'

const tag=id=>tagInstance(definitions.find(o=>o.def.id===id))
const skill=(...tags)=>({id:'test',function:'Action',tags,buildPoints:70})
const state={improvement:[],trackers:[],effects:[]}

test('Skill Tags · Weak precedes opposition, Minimal caps each positive effect after its adjustments',()=>{
  const roll=rollProfile(skill(tag('restriction.weak'),tag('restriction.minimal')),state,'character')
  assert.deepEqual(finalDegrees(9,3,0,null,false,{weak:roll.weak}),{degrees:2,amount:2})
  assert.deepEqual(finalDegrees(9,3,20,null,true,roll),{degrees:1,amount:1})
  assert.deepEqual(finalDegrees(9,6,0,null,false,roll),{degrees:-1,amount:0})
  assert.deepEqual(finalDegrees(9,5,0,null,false,roll),{degrees:0,amount:0})
})
test('Advantage and Disadvantage · printed Tags, next-roll benefits, situational modifiers and Fortune',()=>{
  const lucky=rollProfile(skill(tag('unique.lucky')),state,'character')
  const unlucky=rollProfile(skill(tag('restriction.unlucky')),state,'character')
  const group=kind=>({first:{kind,catalog:{definitionId:kind}},sources:[{id:kind}]})
  const boon=group('Boon'),bane=group('Bane'),doc={uuid:'Actor.user'}
  assert.equal(rollMode([],lucky,'ordinary'),'advantage')
  assert.equal(rollMode([],unlucky,'ordinary'),'disadvantage')
  assert.equal(rollMode([],lucky,'disadvantage'),'ordinary')
  assert.equal(rollMode([],{nextDisadvantage:true},'advantage'),'ordinary')
  assert.equal(rollMode([boon,bane],lucky,'advantage'),'ordinary')
  const [cancel]=fortuneTasks(doc,[boon,bane],'ordinary')
  assert.equal(cancel.kind,'fortune-cancel')
  assert.deepEqual(cancel.groups.map(g=>g.sources),[['Boon'],['Bane']])
  assert.deepEqual(fortuneTasks(doc,[bane],'ordinary'),[])
})
test('Ignore R10 and Versatile preserve the permanent build and use the credited Restriction cost',()=>{
  const weak=tag('restriction.weak'),fire=tag('damage.fire')
  weak.creditConfirmed=true
  const entry=skill(tag('unique.ignore'),tag('unique.versatile'),weak,fire)
  const omitted=new Set([weak.id,fire.id])
  assert.deepEqual(activeEntry(entry,omitted).tags,entry.tags.slice(0,2))
  assert.equal(entry.tags.length,4)
  assert.equal(ignorePenalty(entry,omitted),-25)
  assert.equal(activeEntry(skill(tag('unique.versatile'),weak),omitted).tags.includes(weak),true)
})
test('A visible enemy with no sheet access can be identified by token without revealing a hidden enemy',()=>{
  const token={uuid:'Scene.a.Token.enemy',actorId:'enemy',name:'Sentry',hidden:false,object:{isVisible:true},getFlag:()=>null}
  const board={scene:{tokens:[token,{...token,hidden:true,uuid:'hidden'},{...token,object:{isVisible:false},uuid:'fog'}]}}
  const [recipient,...others]=sceneRecipients(board,false,()=>undefined)
  assert.equal(others.length,0)
  assert.equal(recipient.token,token.uuid)
  assert.deepEqual(recipient.doc,{uuid:token.uuid,isOwner:false})
})
test('Rewards · exhausted Uses retire the Skill; zero remaining Charges alone do not',()=>{
  const entry=skill(tag('reward.uses'))
  const trackers=[{automatic:true,skillId:'test',count:0,scope:'Persistent'}]
  assert.ok(spentSkill(entry,{...state,trackers}))
  assert.equal(spentSkill(skill(tag('restriction.charges')),{...state,trackers}),false)
})

test('Fortune and Misfortune spend their rolled sources in one update and preserve later sources',()=>{
  const source=(kind,label,current)=>({id:globalThis.crypto.randomUUID(),kind,name:kind==='Boon'?'Fortune':'Misfortune',source:label,active:true,current,static:false,baseline:null,
    catalog:{packId:catalog.id,contentVersion:catalog.contentVersion,rulesRevision:catalog.rulesRevision,definitionId:kind==='Boon'?'condition.boon.fortune':'condition.bane.misfortune'}})
  const first=source('Boon','first',3),last=source('Bane','last',1),later=source('Boon','later',4)
  const actor={...newActor('character','Scout'),uuid:'Actor.scout',documentName:'Actor',
    effects:[first,last,later].map((e,i)=>({...effectSource(e,i),id:e.id}))}
  const [task]=fortuneTasks(actor,groupsOf([first,last]),'ordinary')
  const plan=prepareEffectTask(actor,task)
  const changes=plan.operations.flatMap(op=>op.updates??[])
  assert.equal(JSON.parse(changes.find(u=>u._id===first.id)['flags.mutts.condition']).current,2)
  assert.deepEqual(plan.operations.find(op=>op.action==='delete').ids,[last.id])
  const unaffected=changes.find(u=>u._id===later.id)
  if(unaffected)assert.equal(JSON.parse(unaffected['flags.mutts.condition']).current,4)
  assert.match(plan.details,/Fortune/)
  assert.match(plan.details,/Misfortune/)
})

test('X Activation and X Summon resolve old text bindings into independently tracked Restrictions',()=>{
  const wrap=id=>{
    const wrapper=tag(id)
    wrapper.variables.find(v=>v.name==='X').value='3 Charges'
    return wrapper
  }
  const a=wrap('restriction.x-activation'),b=wrap('independent.x-summon')
  const counters=automaticCounters([skill(a,b)],[],reference)
  assert.deepEqual(counters.map(t=>t.count),[3,3])
  assert.notEqual(counters[0].id,counters[1].id)
  const bound=boundRestriction(reference,a)
  assert.equal(rollProfile(skill(bound),state).costs[0].counter,counters[0].id)
})

test('Stunted Ignore and Versatile grant declarations only while selected',()=>{
  const weak=tag('restriction.weak'),lucky=tag('unique.lucky')
  weak.creditConfirmed=true
  const entry=skill(weak,lucky),omitted=new Set([weak.id,lucky.id])
  const ignore=tag('unique.ignore'),versatile=tag('unique.versatile')
  assert.deepEqual(activeEntry(entry,omitted,[ignore,versatile]).tags,[])
  assert.deepEqual(activeEntry(entry,omitted,[versatile]).tags,[weak])
  assert.deepEqual(activeEntry(entry,omitted,[ignore]).tags,[lucky])
  assert.equal(ignorePenalty(entry,omitted,[ignore]),-25)
  assert.equal(ignorePenalty(entry,omitted,[]),0)
  assert.deepEqual(entry.tags,[weak,lucky])
})

test('Activated · legacy Charges apply once and native Active Effects retain disabled Magnitudes',async()=>{
  const {activate,activationGroups}=await import('@mutts/core/library/activation')
  const {emptySheet}=await import('@mutts/core/domain/sheet')
  const {emptyPlay}=await import('@mutts/core/domain/play')
  const {resolveCorePlay}=await import('@mutts/core/library/official-play')
  const {readEffects}=await import('../src/exchange.ts')
  const {entryCard}=await import('../src/sheet-model.js')
  const wrapper=tag('restriction.x-activation')
  wrapper.variables[0].value='3 Charges'
  wrapper.creditConfirmed=true
  const ward={...skill(tag('unique.activated'),tag('boon.regenerate'),wrapper),function:'Passive',
    name:'Ward',description:'',magnitude:null,remainder:null}
  const sheet={...emptySheet(),skills:[ward]}
  const play=resolveCorePlay(emptyPlay(),sheet)
  const [group]=activationGroups(sheet,play)
  const choice={skill:ward.id,selected:[group.boons[0].id],pool:'parent'}
  const on=activate(sheet,play,undefined,choice)
  const card=entryCard(ward,'native-id',{sheet,state:on.root,editable:true})
  assert.deepEqual(card.activation,{id:ward.id,count:1,total:1,names:"Regenerate"})
  const off=activate(sheet,on,undefined,{...choice,selected:[]})
  const documents=off.root.effects.map(effectSource)
  assert.ok(documents[0].disabled)
  assert.equal(readEffects([],documents)[0].current,group.boons[0].current)
  assert.equal(off.root.trackers[0].count,2)
  assert.equal(off.root.ap,0)
})
