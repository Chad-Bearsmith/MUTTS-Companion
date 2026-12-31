import {emptyIndependentBuild} from '@mutts/core/domain/sheet'
import {worldBindingSkills} from '../src/item-exchange.js'
import {actorBuild,bindBuild,independentBuild} from '../src/build-tab.js'
import {setImprovement} from '../src/play.js'
import assert from 'node:assert/strict'
import {test} from 'node:test'
import {tagSnapshot} from '@mutts/core/library/reference'
import {createBackup} from '@mutts/core/domain/backup'
import {newActor,itemSource,reference,readItem,previewLibrary,duplicateLibraryRecords} from '../src/exchange.ts'
import {actorView} from '../src/sheet-model.js'
import {validateBuildTags} from '../src/build-review.js'
import {flawResolutionComplete} from '../src/flaw-cards.js'
import {skillOutcome} from '../src/flaw-triggers.js'
import {snapshotUses,matchingFlawEvents} from '../src/flaw-events.js'

function tag(id,variables={}){
  const def=reference.tags.find(t=>t.id===id)
  return {id:globalThis.crypto.randomUUID(),label:def.label,category:def.category,creditConfirmed:true,
    variables:Object.entries(variables).map(([name,value])=>({name,value:String(value)})),
    reference:{packId:reference.manifest.id,contentVersion:reference.manifest.contentVersion,rulesRevision:reference.manifest.rulesRevision,
      definitionId:id,snapshot:tagSnapshot(def,'MUTTS')}}
}

function keeper(t) {
  const actor=newActor('character','Keeper')
  const flags={}
  Object.assign(actor,{documentName:'Actor',uuid:'Actor.Keeper',isOwner:true,
    getFlag:(_,name)=>flags[name],
    async setFlag(_,key,value){
      const [name,id]=key.split('.')
      ;(flags[name]??={})[id]=value
    }})
  const old={game:globalThis.game,fromUuidSync:globalThis.fromUuidSync}
  t.after(()=>Object.assign(globalThis,old))
  globalThis.game={actors:[],combats:[],combat:null}
  globalThis.fromUuidSync=id=>id===actor.uuid?actor:null
  function add(name,tags,skill=false){
    const entry={name,id:globalThis.crypto.randomUUID(),description:'',tags,...(skill?
      {function:'Action',total:60,buildPoints:null}:
      {flawPoints:null,magnitude:0,bane:tag('flaw-bane.hinder-initiative')})}
    actor.items.push({...itemSource(entry,1),id:'test'+actor.items.length,actor})
    return entry
  }
  return {actor,add}
}

// SRD, Independent Skills · the owner's investment stays editable in Build.
test('Only variants are absent from owner play lists and counts',t=>{
  const {actor,add}=keeper(t)
  add('Relay',[tag('unique.shared-only')],true)
  add('Light',[tag('unique.shared')],true)
  add('Debt',[tag('flaw.inherited-only')])
  add('Burden',[tag('flaw.inherited')])
  const view=actorView(actor,true)
  assert.equal(view.cards.length,4)
  assert.deepEqual(view.lists.flatMap(l=>l.groups.flatMap(g=>g.entries.map(c=>c.entry.name))),['Light','Burden'])
})

test('Build checks a typed Summon against the actual bound Skill',t=>{
  const {add}=keeper(t)
  const skills=[{name:'Prism',id:globalThis.crypto.randomUUID(),function:'Independent',tags:[tag('independent.summon')]}]
  const debt=add('Debt',[tag('flaw.n-while-summon-x',{N:5,X:'Prism'}),tag('flaw.n-while-summon-x',{N:7,X:'Prism'})])
  debt.tags[0].whenTarget={kind:'Skill',id:skills[0].id}
  assert.throws(()=>validateBuildTags(reference,{...debt,tags:[]},debt,skills),/requires a distinct X binding/)
})

// SRD, [Delay] and conditional [N When] Tags.
test('Use and outcome Flaws check [If Wounded] at separate times and do not backfill',async t=>{
  const {actor,add}=keeper(t)
  add('Debt',[tag('flaw.if-wounded'),tag('flaw.n-when-x',{X:'Health',N:5}),tag('flaw.n-when-success',{N:10})])
  function damage(n){
    const stored=JSON.parse(actor.system.portable)
    stored.play.root.damage=n
    actor.system.portable=JSON.stringify(stored)
  }
  for(const initial of [0,2]){
    damage(initial)
    const message={id:'card'+initial}
    const roll={roller:actor.uuid,skillName:'Health',skillId:'health',degrees:5,effects:[],delay:{released:false}}
    roll.flawUses=await snapshotUses(actor,roll)
    const matches=async()=> (await matchingFlawEvents(message,roll,[],true)).map(r=>r.option.n)
    assert.deepEqual(await matches(),initial?[5]:[])
    damage(initial?0:2)
    roll.delay.released=true
    assert.deepEqual(await matches(),initial?[5]:[10])
    if(initial){
      damage(initial)
      assert.deepEqual(await matches(),[5])
    }
  }
})

// SRD, [Multiremoval] and Environmental Zones.
test('Outcome waits for all locked picks across reload, in either order, and ignores inapplicable Zone effects',()=>{
  const picks=['1111111111111111','2222222222222222']
  for(const order of [picks,[...picks].reverse()]){
    const roll={effects:[{action:'remove'},{action:'damage'}],environmentTargets:['zone'],removals:{zone:{0:picks}}}
    const flags={selectedRecipients:{zone:true,hero:true},history:{}}
    const add=(id,key,effectOutcome='success')=>{flags.history[key]={key:'card_'+key,selectionIds:[id],effectOutcome}}
    function result(){
      const saved=globalThis.structuredClone(flags)
      const rows=Object.values(saved.history).map(info=>({key:info.key,info}))
      const complete=flawResolutionComplete({id:'card',getFlag:(_,k)=>saved[k]},roll,rows)
      return [complete,skillOutcome(roll,rows,complete)]
    }
    add('hero','0')
    add('zone','0_'+order[0])
    add('hero','1')
    assert.deepEqual(result(),[false,undefined])
    add('zone','0_'+order[1])
    assert.deepEqual(result(),[true,'success'])
    add('zone','0_'+order[1],'failure')
    assert.deepEqual(result(),[true,undefined])
    for(const r of Object.values(flags.history))r.effectOutcome='failure'
    assert.deepEqual(result(),[true,'failure'])
  }
})

// SRD · Group and Assisting Skill Rolls, Critical choices and Flaw Tags.
test('The designated roller uses the contributing Skill and Tags and waits for the Critical choice',async t=>{
  const {actor,add}=keeper(t)
  const skill=add('Sunburst',[],true)
  add('Debt',[tag('flaw.n-when-x',{X:'Sunburst',N:5}),tag('flaw.n-when-x-success',{X:'Fire',N:7})])
  const roll={roller:actor.uuid,name:'Assisting Skill Roll',skillName:skill.name,skillId:skill.id,
    flawTags:[{kind:'Damage',name:'Fire'}],criticalChoiceRequired:true,degrees:0,effects:[]}
  roll.flawUses=await snapshotUses(actor,roll)
  const matches=async()=> (await matchingFlawEvents({id:'result'},roll,[],true)).map(r=>r.option.n)
  assert.deepEqual(await matches(),[5])
  roll.criticalChoice='flair'
  assert.deepEqual(await matches(),[5,7])
})

test('Independent play marks Shared and Shared Only Skills once on the owner, including manual unmark',async t=>{
  const {actor,add}=keeper(t)
  let writes=0
  actor.update=async patch=>{writes++;actor.system.portable=patch['system.portable']}
  const marks=()=>JSON.parse(actor.system.portable).play.root.improvement
  const root={querySelector:()=>null,addEventListener(event,fn){this[event]=fn}}
  const doc={actor,isOwner:true}
  const skills=['unique.shared','unique.shared-only'].map(rule=>add(rule,[tag(rule)],true))
  const sharedCards=skills.map(({id,name})=>({id,name,trackImprovement:true}))
  bindBuild({document:doc,isEditable:true},root,{skills:[],cards:[]},{sharedCards})
  const click=async(skill,checked)=>{
    root.change({target:{checked,dataset:{improve:skill.id}}})
    await new Promise(resolve=>globalThis.setTimeout(resolve,0))
  }
  for(const s of skills){
    await click(s,true)
    await click(s,true)
    assert.deepEqual(marks(),[{skillId:s.id,name:s.name,status:'pending'}])
    await click(s,false)
    assert.deepEqual(marks(),[])
  }
  assert.equal(writes,4)
  const stale=skills[0]
  const state=JSON.parse(actor.system.portable)
  state.play.root.improvement=[{skillId:stale.id,name:stale.name,status:'resolved'}]
  actor.system.portable=JSON.stringify(state)
  await assert.rejects(setImprovement(actor,stale,null,true),/unavailable|no longer/)
  actor.items.pop()
  await assert.rejects(setImprovement(actor,skills[1],'pending',true),/unavailable|no longer/)
  assert.equal(writes,4)
})

test('Owner updates refresh Independent play sheets without touching drafts, other owners or closed sheets',async t=>{
  const {actor,add}=keeper(t)
  const previous=globalThis.foundry
  t.after(()=>{globalThis.foundry=previous})
  const instances=new Map()
  globalThis.foundry={applications:{instances,sheets:{ItemSheetV2:class {}}}}
  const {MuttsItemSheet}=await import('../src/item-sheet.js')
  const updates=[]
  function open(name,options={}){
    const app=Object.create(MuttsItemSheet.prototype)
    Object.assign(app,{document:{actor},rendered:true,element:{querySelector:()=>null},
      parentSignature:JSON.stringify([[],[]]),render:()=>updates.push(name),...options})
    instances.set(name,app)
  }
  const child = add('Glass',[],true)
  open('Glass',{parentSkillId:child.id})
  open('Wisp',{parentSkillId:globalThis.crypto.randomUUID()})
  open('Draft',{dirty:true})
  open('Editing',{editRoot:true})
  open('Closed',{rendered:false})
  open('Other',{document:{actor:{uuid:'Actor.other'}}})
  add('Private',[],true)
  MuttsItemSheet.refreshParent(actor)
  assert.deepEqual(updates,[])
  const saved=JSON.parse(actor.system.portable)
  const glass=instances.get('Glass')
  for (const status of ['pending','resolved',undefined]){
    saved.play.root.improvement=status?[{skillId:child.id,name:child.name,status}]:[]
    actor.system.portable=JSON.stringify(saved)
    MuttsItemSheet.refreshParent(actor)
    assert.deepEqual(updates.splice(0),['Glass'])
    glass.parentMark=status
    MuttsItemSheet.refreshParent(actor)
    assert.deepEqual(updates,[])
  }
  add('Only Light',[tag('unique.shared-only')],true)
  MuttsItemSheet.refreshParent(actor)
  assert.deepEqual(updates.splice(0),['Glass','Wisp'])
  actor.items.pop()
  add('Glare',[tag('flaw.inherited')])
  MuttsItemSheet.refreshParent(actor)
  assert.deepEqual(updates,['Glass','Wisp'])
})

test('Library copies follow copied Summons and retain external bindings when only the Flaw is copied',t=>{
  const {add}=keeper(t)
  const prism={...add('Prism',[tag('independent.summon')],true),function:'Independent'}
  const debt=add('Debt',['when','while'].map(key=>({...tag('flaw.n-'+key+'-summon-x',{N:5,X:prism.name}),
    whenTarget:{kind:'Skill',id:prism.id}})))
  const library=previewLibrary(JSON.stringify(createBackup([],undefined,[],[],[{entry:prism},{entry:debt}])))
  for(const both of [true,false]){
    const names=new Map([[debt.id,'Debt Copy']])
    if(both)names.set(prism.id,'New Prism')
    const [skill,flaw]=duplicateLibraryRecords(library,names).map(r=>readItem(r.item).entry)
    assert.equal(skill.id!==prism.id,both)
    for(const binding of flaw.tags){
      assert.equal(binding.whenTarget.id,skill.id)
      assert.equal(binding.variables.find(v=>v.name==='X').value,both?'New Prism':'Prism')
    }
    assert.equal(readItem(library.items[1].item).entry.tags[0].whenTarget.id,prism.id)
  }
})

test('Actor and single Item views follow shared Skill renames by ID for each When X variant',t=>{
  const {actor,add}=keeper(t)
  const light=add('Light',[tag('unique.shared-only')],true)
  const glare=add('Glare',['','-success','-failure'].map(suffix=>({
    ...tag('flaw.n-when-x'+suffix,{N:6,X:'Light'}),whenTarget:{kind:'Skill',id:light.id}})))
  actor.items[0].name='Radiance'
  const row=actorView(actor,true).cards.find(c=>c.entry.id===glare.id)
  for(const entry of [row.entry,readItem(actor.items[1]).entry])for(const binding of entry.tags){
    assert.equal(binding.whenTarget.id,light.id)
    assert.equal(binding.variables.find(v=>v.name==='X').value,'Radiance')
  }
})

test('World Flaw choices respect read access and exclude ambiguous portable IDs',t=>{
  const {add}=keeper(t)
  const make=(name,read)=>({...itemSource(add(name,[],true),1),testUserPermission:(_,level)=>read && level==='OBSERVER'})
  const light=make('Light',true),glass=make('Glass',true)
  const world=globalThis.game.items=[light,glass,make('Hidden',false),{...glass,system:{portable:'broken'}}]
  const choices=item=>worldBindingSkills(item).map(s=>s.name)
  assert.deepEqual(choices({type:'flaw'}),['Light','Glass'])
  assert.deepEqual(choices(glass),['Light'])
  assert.deepEqual(choices({actor:{}}),[])
  world.push({...light,name:'Another Light'})
  assert.deepEqual(choices({type:'flaw'}),['Glass'])
})

test('Pending Improvement labels follow current Skill names without changing past marks',t=>{
  const {actor,add}=keeper(t)
  const light=add('Light',[tag('unique.shared-only')],true)
  const pending={skillId:light.id,name:'Light',status:'pending'}
  const removed={skillId:globalThis.crypto.randomUUID(),name:'Gone',status:'pending'}
  const state={improvement:[pending,removed,{...removed,skillId:globalThis.crypto.randomUUID(),status:'resolved'}]}
  const stored=JSON.parse(actor.system.portable)
  stored.play.root.improvement=state.improvement
  actor.system.portable=JSON.stringify(stored)
  actor.items[0].name='Clear Light'
  const names=view=>view.pending.map(m=>m.name)
  assert.deepEqual(names(actorBuild(actorView(actor,true),true)),['Clear Light','Gone'])
  const entry={entity:{skills:[{...light,name:'Sun Lamp'}],flaws:[]}}
  assert.deepEqual(names(independentBuild(entry,{}, {},[],state,true)),['Gone','Sun Lamp'])
  assert.equal(pending.name,'Light')
})

test('An Independent snapshots When X and its outcome using the same choices as the editor',async t=>{
  const {actor,add}=keeper(t)
  const other=add('Fire',[],true)
  const light=add('Light',[tag('effect.attack'),tag('damage.fire')],true)
  const debt=add('Debt',['','-success'].map(suffix=>tag('flaw.n-when-x'+suffix,{N:6,X:'Fire'})))
  const glass={...add('Glass',[],true),function:'Independent',entity:{...emptyIndependentBuild(),skills:[light],flaws:[debt]}}
  const roll={roller:'Item.Glass',skillName:light.name,skillId:light.id,flawTags:[{kind:'Damage',name:'Fire'}],
    effects:[],tableOutcome:'Success'}
  for (const scope of ['local','shared','private','explicit']){
    glass.entity.skills=scope==='local'||scope==='explicit'?[light,other]:[light]
    if(scope==='explicit')for(const trigger of debt.tags)trigger.whenTarget={kind:'Damage'}
    const doc={...itemSource(glass,1),actor,id:'glass',documentName:'Item',uuid:roll.roller,isOwner:true}
    actor.items=[doc]
    if(scope==='shared'||scope==='private')actor.items.push({...itemSource({...other,
      tags:scope==='shared'?[tag('unique.shared-only')]:[]},2),actor,id:'other'})
    globalThis.fromUuidSync=uuid=>uuid===doc.uuid?doc:null
    roll.flawUses=await snapshotUses(doc,roll)
    const events=await matchingFlawEvents({id:scope},roll,[],true)
    assert.equal(events.length,scope==='explicit'||scope==='private'?2:0,scope)
  }
})

test('Independent Health still binds Universal Flaws for ordinary and recovery rolls, never Group rolls',async t=>{
  const {whenChoices,selectWhen}=await import('@mutts/core/library/flaw-events')
  const {contributions}=await import('../src/group-roll.js')
  const {rollProfile}=await import('../src/chat-card.js')
  const {actor,add}=keeper(t)
  const tags=['','-success','-failure'].map(s=>selectWhen(tag('flaw.n-when-x'+s,{N:5,X:'Health'}),'Health',whenChoices([],false)))
  const debt=add('Debt',tags)
  const pet={...add('Glass',[],true),function:'Independent',entity:{...emptyIndependentBuild(),flaws:[debt]}}
  const doc={...itemSource(pet,1),id:'glass',actor,documentName:'Item',uuid:'Item.Glass',isOwner:true,getFlag(){}}
  actor.items=[doc]
  globalThis.fromUuidSync=id=>id===doc.uuid?doc:null
  const profile=rollProfile(pet,{improvement:[]},'character')
  assert.deepEqual(contributions(actor).map(o=>o.label),['Untrained'])
  for(const roll of [profile,{...profile,recovery:true}]){
    assert.equal(roll.skillId,pet.id)
    assert.equal((await snapshotUses(doc,roll)).length,3)
  }
})

// SRD 50 · Untrained Skill Rolls, Flaw Tags. The fallback is not a named Skill.
test('Standalone and group Untrained outcomes qualify only for general Flaws, after Reactions',async t=>{
  const {actor,add}=keeper(t)
  add('Debt',[tag('flaw.n-when-success',{N:5}),tag('flaw.n-when-failure',{N:10}),
    ...['','-success','-failure'].map(s=>tag('flaw.n-when-x'+s,{X:'Untrained',N:15}))])
  for(const group of [false,true]){
    const roll={roller:actor.uuid,fn:'Untrained',skillName:'Untrained',degrees:-5,effects:[],taskRoll:!group,skipAP:group}
    roll.flawUses=await snapshotUses(actor,roll)
    assert.equal(roll.flawUses.length,2)
    const matches=async()=> (await matchingFlawEvents({id:'roll'+group},roll,[],true)).map(r=>r.option.n)
    if(!group){
      assert.deepEqual(await matches(),[])
      roll.outcome=true
    }
    assert.deepEqual(await matches(),[group?10:5])
  }
})
