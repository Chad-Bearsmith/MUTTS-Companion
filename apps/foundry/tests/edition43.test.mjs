import {itemSource,newItem,readItem} from '../src/exchange.ts'
import {rollProfile} from '../src/chat-card.js'
import test from 'node:test'
import assert from 'node:assert/strict'
import {declareCompulsion,needsCompulsion} from '@mutts/core/library/compulsion'
import {printedTag} from '@mutts/core/library/text-tags'
import {conditionProposal} from '../src/effect-rules.js'
import {delayControl,delayLabel,delayStatus} from '../src/declarations.js'
import {dueNow} from '../src/turn-boundary.js'
import {delayedTasks} from '../src/turns.js'
import {absentReceipts,settleDeparted,inEncounter,departed} from '../src/combat-recipients.js'
import {pendingEffects} from '../src/transfer-rules.js'
import {selectionId} from '../src/card-history.js'

test('Skill Rules · [Delay] never blocks a turn, including old descriptions',()=>{
  const combat={started:true,getFlag:()=>({a:{count:2}})}
  for(const when of ['End of next turn','Start of round 4','After the bell','Indefinitely']){
    const delay={when}
    assert.equal(delayLabel(delay),'Delayed')
    assert.equal(delayStatus(combat,delay),'Ready')
    assert.equal(dueNow(delay,combat,{id:'a'},'start'),false)
    assert.equal(dueNow(delay,combat,{id:'a'},'end'),false)
  }
  assert.equal(dueNow({due:2},combat,{id:'a'},'start'),true)
})

test('Selections · only unbound Compel asks once, and a selection cannot be replaced',()=>{
  const effect=conditionProposal(printedTag('Compel',['Bane']))
  assert.ok(needsCompulsion(effect))
  assert.throws(()=>declareCompulsion([effect],'  '))
  const bound=declareCompulsion([effect],' Flee ')
  assert.equal(bound[0].variable,'Flee')
  assert.equal(declareCompulsion(bound,'Charge'),bound)
})

test('Targeting · expire only absent, unfinished recipient effects, after payment, release and Reactions',async()=>{
  const scene={id:'scene',tokens:[]}
  const doc={uuid:'Actor.A'}
  const token={uuid:'Scene.scene.Token.A',actor:doc}
  scene.tokens.push(token)
  const combat={id:'combat',started:true,scene,combatants:[]}
  const message={id:'card',update:async changes=>Object.assign(saved,changes)}
  const id=await selectionId(message,token.uuid)
  const saved={},pick='1234567890123456',done='aaaaaaaaaaaaaaaa'
  const roll={eventScope:'combat/3',combatMembers:[id],declaredTargets:[id],funding:true,delay:{},
    effects:[{action:'damage'},{action:'remove'}],removals:{[id]:{1:[done,pick]}}}
  const flags={rollCard:roll,selectedRecipients:{[id]:true},history:{done:{key:'card_1_'+done,selectionIds:[id]}}}
  message.flags={mutts:flags}
  await settleDeparted(message,combat,()=>false)
  roll.costReceipt='Paid'
  await settleDeparted(message,combat,()=>false)
  roll.delay.released=true
  await settleDeparted(message,combat,()=>true)
  assert.equal(departed(roll,id,doc,undefined,combat),true)
  assert.equal(departed(roll,'untracked',doc,undefined,combat),false)
  combat.combatants.push({actor:doc,token})
  assert.equal(departed(roll,id,doc,undefined,combat),false)
  await settleDeparted(message,combat,()=>false)
  assert.deepEqual(saved,{})
  combat.combatants=[]
  await settleDeparted(message,combat,()=>false)
  const rows=Object.values(saved)
  assert.deepEqual(rows.map(r=>r.key),['card_0','card_1_'+pick])
  assert.ok(rows.every(r=>r.effectOutcome==='failure'))
  Object.assign(flags.history,saved)
  assert.equal(pendingEffects('card',roll,flags.selectedRecipients,Object.values(flags.history)),false)
  assert.deepEqual(await absentReceipts(message,new Set()),{})
  flags.selectedRecipients.b=true
  assert.deepEqual(await absentReceipts(message,new Set(['b'])),{})
})

test('[Delayed N X] retains schedules until due and expires an absent recipient without prompting',async t=>{
  const previous=globalThis.game
  t.after(()=>{globalThis.game=previous})
  const tasks={a:{caster:'one',combat:'c',due:4}}
  const doc={uuid:'Actor.A',items:[],getFlag:()=>tasks,unsetFlag:(_,key)=>{assert.equal(key,'delayedEffects.a');delete tasks.a}}
  const combat={id:'c',combatants:[]}
  globalThis.game={actors:[doc],scenes:[]}
  await delayedTasks(combat,'one',3)
  assert.ok(tasks.a)
  assert.equal(inEncounter(combat,doc),false)
  combat.combatants.push({actor:doc})
  assert.ok(inEncounter(combat,doc))
  combat.combatants=[]
  await delayedTasks(combat,'one',4)
  assert.deepEqual(tasks,{})
})

test('C481 · opening and saving a native Item refreshes only the linked Tag and preserves its effect',()=>{
  const entry=readItem(newItem('skill','Cut')).entry
  const linked={...printedTag('Unreducible',['Unique']),id:globalThis.crypto.randomUUID(),label:'Unreducable'}
  linked.reference.contentVersion='1.1.42'
  entry.tags=[linked,{...linked,id:globalThis.crypto.randomUUID(),reference:undefined}]
  const opened=readItem(itemSource(entry,0)).entry
  assert.deepEqual(opened.tags.map(t=>t.label),['Unreducible','Unreducable'])
  const saved=readItem(itemSource(opened,0)).entry
  assert.equal(saved.tags[0].reference.definitionId,'unique.unreducable')
  assert.equal(rollProfile(saved,{improvement:[]}).unreducable,true)
  assert.equal(rollProfile({...saved,tags:[saved.tags[1]]},{improvement:[]}).unreducable,false)
})

test('SRD 43 · deferred Blind uses the effective range of the Skill being rolled',async()=>{
  const {adjusted}=await import('../src/play.js')
  const {conditionPin}=await import('@mutts/core/library/official-rules')
  const blind={name:'Blind',source:'Test',kind:'Bane',active:true,current:20,catalog:{...conditionPin,definitionId:'condition.bane.blind'}}
  const roll=(...ranges)=>adjusted(135,{id:'order',function:'Action',tags:ranges.map(r=>printedTag(r,['Range']))},[blind],'deferred').total
  assert.equal(roll('Self'),135)
  assert.equal(roll('Self Only','Any'),135)
  assert.equal(roll('Self','Any'),115)
})

test('Deferred release with no eligible targets closes the card only after critical choices',()=>{
  const roll={delay:{released:true,noEligibleTargets:true},effects:[{action:'remove'}]}
  assert.equal(pendingEffects('card',roll,{},[]),false)
  assert.equal(pendingEffects('card',{...roll,criticalChoiceRequired:true},{},[]),true)
  assert.equal(pendingEffects('card',{...roll,delay:{released:true}},{},[]),true)
})

// SRD 43 · Delay, If Failure and N When X Failure.
test('A failed release has a source, no invented recipient and one failed Skill outcome', async()=>{
  const {reactionEvent,freezeTrigger,thawTrigger}=await import('../src/reaction-events.js')
  const {skillOutcome,matchesUse}=await import('../src/flaw-triggers.js')
  const roll={roller:'Actor.a',skillName:'Edict',name:'Edict',eventTags:['action','bane'],
    delay:{released:false,noEligibleTargets:true},degrees:34,effects:[{action:'condition.bane.compel-x'}]}
  const message={id:'one',visible:true,isContentVisible:true,flags:{mutts:{rollCard:roll}}}
  const rows=[{token:'Token.a',doc:{uuid:'Actor.a'},label:'Caster'}]
  assert.equal(await reactionEvent(message,rows),undefined)
  roll.delay.released=true
  const event=await reactionEvent(message,rows)
  assert.equal(event.targetlessFailure,true)
  assert.equal(event.source,'Token.a')
  assert.deepEqual(event.recipients,[])
  assert.deepEqual(event.pending,[])
  const frozen=await freezeTrigger(message,event)
  const restored=await thawTrigger(message,frozen,rows)
  assert.equal(restored.targetlessFailure,true)
  assert.deepEqual(restored.recipients,[])
  for(const effects of [roll.effects,[]]){
    const outcome=skillOutcome({...roll,effects},[],true)
    assert.equal(outcome,'failure')
    assert.equal(matchesUse('flaw.n-when-x-failure','Edict',roll,outcome),true)
    assert.equal(matchesUse('flaw.n-when-x-success','Edict',roll,outcome),false)
  }
})

test('An action lock cannot re-enable an invalid form after a rejected submission',async t=>{
  const {button}=await import('../src/controls.js')
  const {document,ui,EventTarget,Event}=globalThis
  t.after(()=>{globalThis.document=document;globalThis.ui=ui})
  globalThis.document={createElement:()=>new EventTarget()}
  const notice=Promise.withResolvers()
  globalThis.ui={notifications:{error:notice.resolve}}
  let calls=0
  const submit=button('Release Skill',async()=>{
    calls++
    await Promise.resolve()
    submit.disabled=true
    throw new Error('Review the delay.')
  })
  submit.dispatchEvent(new Event('click'))
  submit.dispatchEvent(new Event('click'))
  assert.equal(await notice.promise,'Review the delay.')
  assert.equal(calls,1)
  assert.equal(submit.inert,false)
  assert.equal(submit.disabled,true)
})

test('Arrival and removal notify open scene pickers and embedded delayed target sections',async t=>{
  const {watchSceneRecipients}=await import('../src/scene-recipients.js')
  const {document,requestAnimationFrame}=globalThis
  t.after(()=>{globalThis.document=document;globalThis.requestAnimationFrame=requestAnimationFrame})
  const hooks=new Map(),seen=[]
  globalThis.document={querySelectorAll(selector){
    assert.match(selector,/\[data-scene-recipients\]:not\(dialog\)/)
    return [{dispatchEvent:e=>seen.push(e.type)}]
  }}
  globalThis.requestAnimationFrame=fn=>fn()
  watchSceneRecipients({on:(event,handler)=>hooks.set(event,handler)})
  hooks.get('createToken')()
  hooks.get('deleteToken')()
  assert.deepEqual(seen,['mutts-recipients-changed','mutts-recipients-changed'])
})

// SRD 43 · Delay and Reaction Skills. A missing caster can initiate a
// trigger but cannot be substituted with another copy of the same Actor.
test('GM retains the released event without a visible or selectable caster',async t=>{
  const {reactionEvent}=await import('../src/reaction-events.js')
  const previous=globalThis.game
  t.after(()=>{globalThis.game=previous})
  const roll={roller:'Scene.a.Token.deleted.Actor.a',name:'Edict',eventTags:['action','attack'],
    delay:{released:true,noEligibleTargets:true},degrees:20,effects:[]}
  const message={id:'released',visible:true,isContentVisible:true,flags:{mutts:{rollCard:roll}}}
  const rows=[{token:'Token.b',doc:{uuid:'Actor.a'},label:'Different copy'}]
  globalThis.game={user:{isGM:false}}
  assert.equal(await reactionEvent(message,rows),undefined)
  globalThis.game.user.isGM=true
  const event=await reactionEvent(message,rows)
  assert.match(event.source,/^unavailable\//)
  assert.deepEqual(event.recipients,[])
  assert.equal(event.targetlessFailure,true)
  assert.doesNotMatch(event.label,/Different copy|Token.deleted/)
})

for(const mixed of [false,true])
  test('A departed recipient keeps its own failed effects · mixed '+mixed,async()=>{
    const {reactionEvent,pendingRoll}=await import('../src/reaction-events.js')
    const message={id:'cast',visible:true,isContentVisible:true}
    const rows=[{label:'Mage',doc:{uuid:'Actor.a'},token:'Token.a'},{label:'Scout',doc:{uuid:'Actor.b'},token:'Token.b'}]
    const gone=await selectionId(message,'Token.c'),live=await selectionId(message,'Token.b')
    const declaredTargets=mixed?[gone,live]:[gone]
    const roll={roller:'Actor.a',name:'Edict',eventTags:['action','attack','bane'],delay:{released:true},degrees:34,
      effects:[{action:'condition.bane.compel-x',tagName:'Compel'}],declaredTargets}
    const history=mixed?{one:{key:'cast_0',selectionIds:[live],effectOutcome:'success'}}:{}
    message.flags={mutts:{rollCard:roll,selectedRecipients:Object.fromEntries(declaredTargets.map(x=>[x,true])),history}}
    assert.equal(await reactionEvent(message,rows),undefined)
    Object.assign(history,await absentReceipts(message,new Set([live])))
    assert.equal(pendingRoll(message),false)
    const event=await reactionEvent(message,rows)
    assert.deepEqual(event.outcomes.success,mixed?['Token.b']:[])
    assert.equal(event.outcomes.failure.length,1)
    const [missing]=event.outcomes.failure
    assert.match(missing,/^unavailable\//)
    assert.ok(event.recipients.includes(missing))
    assert.ok(event.effects.some(e=>e.target===missing && e.failed && e.keys.includes('bane')))
    assert.doesNotMatch(event.label,/Token.c/)
    assert.deepEqual(event.pending,[])
  })

test('only a GM can finish a deferred declaration after the synthetic caster disappears',async t=>{
  class Node extends globalThis.EventTarget {
    dataset={}
    children=[]
    append(...items){this.children.push(...items)}
  }
  const user={isGM:false,targets:[]}
  const mocks={
    document:{createElement:()=>new Node()},
    game:{user,combats:new Map(),combat:{started:true},scenes:new Map()},
    canvas:{scene:{tokens:[]}},
    fromUuidSync:()=>undefined
  }
  for(const [key,value] of Object.entries(mocks)){
    const original=Object.getOwnPropertyDescriptor(globalThis,key)
    t.after(()=>{if(original)Object.defineProperty(globalThis,key,original);else delete globalThis[key]})
    globalThis[key]=value
  }
  const roll={roller:'Scene.a.Token.b.Actor.c',fn:'Action',effects:[],delay:{targets:'later',caster:'b'},deferredTags:[]}
  let changes
  const message={isAuthor:true,flags:{mutts:{rollCard:roll}},update:data=>{changes=data}}
  assert.match(delayControl(message,roll).children.at(-1).textContent,/Awaiting the caster or GM/)
  user.isGM=true
  const release=delayControl(message,roll).children.at(-1)
  assert.equal(release.textContent,'Record Failure')
  release.dispatchEvent(new globalThis.Event('click'))
  await new Promise(resolve=>globalThis.setImmediate(resolve))
  assert.equal(changes['flags.mutts.rollCard.delay.noEligibleTargets'],true)
  assert.equal(changes['flags.mutts.rollCard.delay.released'],true)
})

// SRD 43 · Delay and Interpose. Frozen eligibility does not reopen completed recipients.
test('Deferred Interpose uses the paid Tags and current pending recipients',async()=>{
  const {interposePlan}=await import('../src/roll-targets.js')
  const event={source:'caster',recipients:['a','b','c'],pending:['a','b']}
  for(const kind of ['oppose','defend']){
    const keys=[kind,'x:interpose']
    const preview=(target,guard='guard')=>interposePlan(event,guard,[{target}],keys)
    assert.deepEqual(preview('caster').from,['a','b'])
    assert.deepEqual(preview('a').from,['a'])
    assert.equal(preview('c'),undefined)
    assert.equal(preview('a','c'),undefined)
    assert.equal(interposePlan(event,'guard',[{target:'a'}],[kind]),undefined)
    assert.equal(interposePlan(event,'guard',[{target:'a'}],['x:interpose','support']),undefined)
  }
})

test('Edition 45 · native Items and imported linked Tags retain stable IDs and custom text',()=>{
  const entry=readItem(newItem('skill','Guard','Reaction')).entry
  const first=printedTag('Source Only',['Restriction']), second=printedTag('If Source Blind',['Restriction'])
  for(const t of [first,second]){
    t.id=globalThis.crypto.randomUUID()
    t.label=t.label.replace('Initiator','Source')
    t.reference.contentVersion='1.1.44'
  }
  entry.tags=[first,second,{...first,id:globalThis.crypto.randomUUID(),reference:undefined}]
  const opened=readItem(itemSource(entry,0)).entry
  assert.deepEqual(opened.tags.map(t=>t.label),['Initiator Only','If Initiator X','Source Only'])
  assert.equal(opened.tags[1].variables[0].value,'Blind')
  assert.equal(opened.tags[0].reference.definitionId,'restriction.source-only')
  assert.equal(opened.tags[1].reference.definitionId,'restriction.if-source-x')
})

test('Edition 45 · a single embedded Flaw sees custom Restrictions on sibling Skills',async()=>{
  const {tag}=await import('../../companion/tests/activation-fixture.ts')
  const guard=readItem(newItem('skill','Guard','Reaction')).entry
  const flaw=readItem(newItem('flaw','Toll')).entry
  const binding=tag('flaw.n-when-x',{N:'5',X:'Source Only'})
  binding.whenTarget={kind:'Restriction'}
  binding.reference.contentVersion='1.1.44'
  flaw.tags=[binding]
  const item=itemSource(flaw,0),name=()=>readItem(item).entry.tags[0].variables.find(v=>v.name==='X').value
  const official=tag('restriction.source-only')
  guard.tags=[official,{...official,label:'Source Only',id:globalThis.crypto.randomUUID(),reference:undefined}]
  item.actor={items:[item,itemSource(guard,1)]}
  assert.equal(name(),'Source Only')
  guard.tags=[official]
  item.actor.items=[item,itemSource(guard,1)]
  assert.equal(name(),'Initiator Only')
})

test('Edition 45 · a historical roll needs the matching official Tag key to use a renamed Restriction',async()=>{
  const {matchesUse}=await import('../src/flaw-triggers.js')
  const {effectTagTarget}=await import('@mutts/core/library/skill-totals')
  for(const old of ['Source Only','If Source Blind']){
    const tag=printedTag(old,['Restriction'])
    tag.reference.contentVersion='1.1.44'
    const roll={targetIds:[effectTagTarget(tag)],flawTags:[{kind:'Restriction',name:old}]}
    const applies=x=>matchesUse('flaw.n-when-x',x,roll,'success',{kind:'Restriction'})
    const current=old.replace('Source','Initiator')
    assert.ok(applies(current))
    assert.equal(applies(old),false)
    roll.targetIds=['tag-instance:custom']
    assert.equal(applies(current),false)
    assert.ok(applies(old))
  }
})

test('Edition 46 · custom Source and official Initiator Restrictions on one roll trigger their own On X and When X',async t=>{
  const {tag}=await import('../../companion/tests/activation-fixture.ts')
  const {emptyPlay}=await import('@mutts/core/domain/play')
  const {eventTags}=await import('@mutts/core/library/reactions')
  const {matchesUse}=await import('../src/flaw-triggers.js')
  const {eventOffer}=await import('../src/reaction-events.js')
  const saved=globalThis.game
  t.after(()=>{globalThis.game=saved})
  globalThis.game={messages:[]}
  const state=emptyPlay().root
  const event={source:'caster',recipients:['ally']}
  for(const [name,official] of [['Source Only',tag('restriction.source-only')],['If Source Blind',tag('restriction.if-source-x',{X:'Blind'})]]){
    const custom={id:globalThis.crypto.randomUUID(),category:'Restriction',label:name,variables:[]}
    const legacy=globalThis.structuredClone(official)
    legacy.label=legacy.label.replace('Initiator','Source')
    legacy.reference.contentVersion='1.1.44'
    for(const tags of [[custom],[official],[custom,official],[official,custom],[legacy],[custom,legacy],[legacy,custom]]){
      const skill={name:'Reflex',id:globalThis.crypto.randomUUID(),function:'Reaction',total:60,
        tags:[tag('trigger.on-attack'),tag('effect.recover'),...tags]}
      const roll={...rollProfile(skill,state),degrees:35,eventTags:eventTags(skill)}
      const message={id:'m',visible:true,isContentVisible:true,flags:{mutts:{rollCard:roll}}}
      for(const [X,expected] of [[name,tags.includes(custom)],[name.replace('Source','Initiator'),tags.includes(official)||tags.includes(legacy)]]){
        const watcher={name:'Witness',id:globalThis.crypto.randomUUID(),function:'Reaction',total:60,
          tags:[tag('trigger.on-x',{X}),tag('effect.recover'),tag('range.any')]}
        assert.equal(!!eventOffer(message,event,{uuid:'watcher'},watcher,{state,limits:{}}),expected,'On '+X)
        assert.equal(matchesUse('flaw.n-when-x',X,roll,'success',{kind:'Restriction'}),expected,'When '+X)
      }
    }
  }
})

test('Edition 46 · Foundry assigns each linked receipt to its own effect, including a partial failure',async t=>{
  const {tag}=await import('../../companion/tests/activation-fixture.ts')
  const {emptyPlay}=await import('@mutts/core/domain/play')
  const {eventTags,reactionTotals}=await import('@mutts/core/library/reactions')
  const {linkedRolls}=await import('../src/reaction-events.js')
  const saved=globalThis.game
  t.after(()=>{globalThis.game=saved})
  const parent={id:'attack',flags:{mutts:{rollCard:{roller:'A',fn:'Action'}}}}
  for(const kinds of [['opposition.defend','effect.support'],['effect.support','opposition.defend']]){
    const skill={name:'Double',id:globalThis.crypto.randomUUID(),function:'Reaction',total:60,tags:kinds.map(t=>tag(t))}
    const roll={...rollProfile(skill,emptyPlay().root),degrees:10,eventTags:eventTags(skill),triggerMessage:'attack',declaredTargets:['key'],linkTargets:{key:'B'}}
    const history=Object.fromEntries(roll.effects.map(({tagName},i)=>[tagName,{key:'reaction_'+i,selectionIds:['key'],effectOutcome:'success',reactionValue:tagName==='Support'?7:10}]))
    globalThis.game={messages:[{id:'reaction',visible:true,isContentVisible:true,flags:{mutts:{rollCard:roll,selectedRecipients:{key:true},history}}}]}
    assert.deepEqual(reactionTotals(linkedRolls(parent),'B'),{opposing:10,support:7})
    history.Defend.effectOutcome='failure'
    assert.deepEqual(reactionTotals(linkedRolls(parent),'B'),{opposing:0,support:7})
  }
})

test('Entry expires only earlier work and a paid combat delay survives departure until combat ends',async t=>{
  const {rollExpired,checkRoll}=await import('../src/roll-status.js')
  const {game,fromUuidSync}=globalThis
  t.after(()=>Object.assign(globalThis,{game,fromUuidSync}))
  let entry
  const actor={uuid:'Actor.test',getFlag:(_,key)=>key==='combatEntry'?entry:undefined}
  const item={uuid:actor.uuid+'.Item.child',actor}
  globalThis.fromUuidSync=id=>id===actor.uuid?actor:id===item.uuid?item:undefined
  const combat={id:'fight',started:false,combatants:[{actor}]}
  globalThis.game={ready:true,combat,combats:new Map([[combat.id,combat]])}
  const earlier={roller:item.uuid,sceneRevision:'initial',delay:{when:'Indefinitely'}}
  const active={...earlier,encounterId:combat.id}
  assert.equal(rollExpired(earlier),false)
  combat.started=true
  assert.equal(rollExpired(earlier),true)
  assert.throws(()=>checkRoll({getFlag:()=>earlier},'apply'),/ended|expired/)
  assert.equal(rollExpired(active),false)
  entry={id:combat.id,revision:'initial'}
  combat.combatants=[]
  assert.equal(rollExpired(earlier),true)
  assert.equal(rollExpired(active),false)
  assert.equal(rollExpired({...earlier,previousEncounter:combat.id}),false)
  globalThis.game.combats.clear()
  assert.equal(rollExpired(active),true)
  assert.equal(rollExpired(active,combat.id),false)
  assert.equal(rollExpired({roller:'Actor.deleted'}),true)
})
