// SRD 44 · Final Degrees of Success, Reaction Skills, Banes and Boons, Flaw Tags.
import test from 'node:test'
import assert from 'node:assert/strict'
import {emptyPlay,type PaidSkillUse,type Effect} from '@mutts/core/domain/play'
import {emptySheet,type Skill} from '@mutts/core/domain/sheet'
import {declareCompulsion} from '@mutts/core/library/compulsion'
import {tag} from './activation-fixture.ts'
import {conditionPin,resolveCorePlay} from '../src/library/core.ts'
import {conditionKey} from '../src/library/condition-groups.ts'
import {applyScheduled,previewUse,resolveUse} from '../src/library/fdos.ts'
import {skillEffectOptions} from '../src/library/skill-use.ts'
import {removalFinal} from '../src/library/removal.ts'
import {applyCommand,type Room,type Participant} from '../src/shared/model.ts'
import {startTasks} from '../src/shared/turn-review.ts'
import {reactionEvents} from '../src/shared/targets.ts'

function effect(id:string,current=5,variable=''):Effect{
  return {id:crypto.randomUUID(),name:variable||id,variable,current,kind:id.startsWith('bane')?'Bane':'Boon',
    source:'Spell',static:false,active:true,baseline:null,catalog:{...conditionPin,definitionId:'condition.'+id}}
}
function actor(...effects:Effect[]){
  const sheet=emptySheet(),play=emptyPlay()
  sheet.stamina.total=51
  sheet.health.total=50
  play.root.damage=20
  play.root.effects=effects
  return {id:crypto.randomUUID(),name:'Scout',sheet,play,createdAt:'',updatedAt:'',revision:1,
    initiative:50,position:2,surprise:false,tie:0,targets:{}} satisfies Participant
}
function encounter(a:Participant,...others:Participant[]):Room{
  a.review={reactionMode:'Guided'}
  return {actors:[a,...others],turn:a.id,round:3,gmKey:'gm',owners:{},numbers:{},revision:1}
}
function skill(...tags:string[]):Extract<Skill,{total:number|null}>{
  return {id:crypto.randomUUID(),name:'Watch',function:'Reaction',description:'',total:60,buildPoints:null,tags:tags.map(t=>tag(t))}
}
function use(id:string,key:string):PaidSkillUse{
  return {id:crypto.randomUUID(),useId:crypto.randomUUID(),range:'any',eventTags:[key],options:[],
    combat:{...(key==='move'&&{movement:true}),tags:[],unreducable:false,total:50,history:[],remaining:[id]}}
}
function flaws(a:ReturnType<typeof actor>,rules:string[][]){
  a.sheet.flaws=rules.map(([name,x])=>({id:crypto.randomUUID(),description:'',name,magnitude:5,flawPoints:5,
    bane:tag('bane.immobile'),tags:[tag('flaw.n-'+name,{N:'5',...(x&&{X:x})})]}))
  a.play=resolveCorePlay(a.play,a.sheet)
}

test('Multiremoval applies each group adjustment once and excludes its own reduction',()=>{
  const pick=effect('bane.immobile'),reduce=effect('bane.reduce-remove-bane')
  const paid=use('target','remove-bane')
  const check=(e:Effect,n:number)=>removalFinal(paid,[pick,e],conditionKey(pick),false,n)
  assert.equal(check(reduce,4),-1)
  assert.equal(check(effect('boon.amplify-remove-bane'),-5),0)
  assert.equal(check(effect('boon.hidden'),6),1)
  assert.equal(removalFinal(paid,[reduce],conditionKey(reduce),false,1),1)
  paid.combat!.unreducable=true
  assert.equal(check(reduce,4),4)
})
test('Hidden adjusts Move, Support and Opposition independently, preserving the signed result',()=>{
  for(const key of ['support','defend','oppose','move'])for(const n of [-1,0,1]){
    const a=actor(effect('boon.hidden')),paid=use(a.id,key)
    a.play.root.skillUses=[paid]
    const result=resolveUse(paid,{key:a.id,name:a.name,sheet:a},'sender',{target:a.id,mode:'apply',fdos:n+5,bindings:{}})
    const row=result.acknowledge(a.play).root.skillUses![0].combat!.resolved![0]
    assert.equal(row.fdos,n,key)
    assert.equal(row.success,n>=0,key)
    if(key==='move'&&n<0)assert.match(row.summary,/Move failed.*-1/)
  }
})
test('Compel retains the declared Tag when the displayed compulsion changes',()=>{
  const a=actor(effect('boon.reduce-x',5,'Compel'))
  const paid=use(a.id,'bane'),modifiers:NonNullable<typeof paid.combat>['modifiers']=[]
  const options=skillEffectOptions({...skill('bane.compel'),function:'Action'},[],[],modifiers)
  paid.options=declareCompulsion(options,'Rest')
  paid.combat!.modifiers=modifiers
  const preview=previewUse(paid,{key:a.id,name:a.name,sheet:a},'sender',{target:a.id,mode:'apply',fdos:4,bindings:{}})
  assert.equal(preview.results[0].row.fdos,-1)
})
for(const heal of [false,true])for(const immediate of [false,true])
  test((heal?'Regenerate':'Recurring Fire')+(immediate?' on application':' at start of turn')+' uses adjusted outcomes',()=>{
    for(const n of [-1,0,1]){
      const e=heal?effect('boon.regenerate'):effect('bane.recurring-x',5,'Fire')
      const a=actor(heal?effect('bane.reduce-recover',5-n):effect('boon.reduce-x',5-n,'Fire'))
      flaws(a,[['on-damage'],['on-x','Fire']])
      const room=encounter(a)
      const base={type:'turn-task' as const,id:a.id,revision:a.revision,round:3}
      if(immediate){
        a.play.root=applyScheduled(a.play.root,e)
        const cmd={...base,action:'application' as const,event:a.play.root.applications![0].id}
        applyCommand(room,'gm',cmd)
        assert.throws(()=>applyCommand(room,'gm',{...cmd,revision:a.revision}))
      }else{
        a.play.root.effects.push(e)
        applyCommand(room,'gm',{...base,action:'complete',key:startTasks(a).effects[0].task})
      }
      assert.equal(a.play.root.damage,20+(heal?-1:1)*Math.max(0,n))
      const check=(when:string)=>reactionEvents(room.actors,3,skill(heal?'trigger.on-recover':'trigger.on-damage','restriction.if-'+when),a.id).length
      assert.equal(check('success'),Number(n>=0))
      assert.equal(check('failure'),Number(n<0))
      assert.equal(a.play.root.flawEvents?.length??0,!heal&&n>=0?2:0)
    }
  })
for(const stat of ['Stamina','Health'])test(stat+' Flaws wait for the final result',()=>{
  for(const [initial,opposing,support] of [[1,2,0],[-1,0,1],[0,0,0]]){
    const a=actor(),b=actor(),room=encounter(a,b)
    flaws(a,[['when-success'],['when-failure'],['when-x-success',stat],['when-x-failure',stat]])
    if(stat==='Health')Object.assign(a.play.root,{defeated:true,damage:250})
    const r=startTasks(a).rolls.find(r=>r.stat===stat)!
    const sk=skill('trigger.on-'+stat.toLowerCase(),opposing?'opposition.oppose':'effect.support','unique.innate','range.any')
    b.sheet.skills=[sk]
    const cmd=()=>({type:'turn-task' as const,action:'complete' as const,id:a.id,revision:a.revision,round:3,key:r.key})
    applyCommand(room,'gm',{...cmd(),entry:{raw:r.total-initial,mode:'Ordinary'}})
    const task=room.actors[0].review!.reactionTask!
    if(task.success===undefined){
      assert.ok(a.play.root.flawEvents!.every(e=>e.waitFor===task.id))
      const paid=use(a.id,opposing?'oppose':'support')
      paid.combat!.remaining=[]
      paid.combat!.resolved=[{id:a.id,name:a.name,summary:'',opposing:0,support:0,mode:'apply',link:support||opposing,fdos:support||opposing}]
      b.play.root.skillUses=[{...paid,id:sk.id,round:3,triggerId:task.id,reactedTo:[task.id],result:{title:'Resolved'}}]
      applyCommand(room,'gm',cmd())
    }
    const result=initial+support-opposing>=0?'Success':'Failure'
    assert.deepEqual(a.play.root.flawEvents?.map(e=>e.trigger),['5 When '+result,'5 When '+stat+' '+result])
  }
})

test('a Critical Failure adjusted to zero cannot Interpose or Resuscitate',async()=>{
  const {successfulOpposition}=await import('../src/shared/targets.ts')
  for(const critical of [true,false]){
    const a=actor()
    a.play.root.defeated=true
    const paid=use(a.id,'defend')
    paid.combat!.recovery='resuscitate'
    if(critical)paid.roll={choice:'Exhausted',degrees:-2,raw:88,die:88,receipt:'Critical Failure'}
    a.play.root.skillUses=[paid]
    const result=resolveUse(paid,{key:a.id,name:a.name,sheet:a},'sender',{target:a.id,mode:'apply',fdos:0,bindings:{}})
    const target=result.apply!(a.play)
    assert.equal(target.root.damage,20)
    assert.equal(target.root.defeated,critical)
    assert.deepEqual(successfulOpposition(result.acknowledge(a.play).root.skillUses![0]),critical?[]:[a.id])
  }
})

// Edition 50 · Expertise Skills in Combat, Reactions and the final Flaw trigger.
import {fresh} from '../src/library/stunting.ts'
import {isPlayState} from '@mutts/core/domain/play-validation'
import {responses} from '../src/shared/responses.ts'
for(const delayed of [false,true])for(const oppose of [false,true]){
  test('Expertise stays targetless through '+(delayed?'release':'use')+' and waits for '+(oppose?'Oppose':'Support'),()=>{
    const a=actor(effect('bane.blind',20),effect('bane.hinder',10)), b=actor(),room=encounter(a,b)
    const expertise={...skill('expertise.broad',...delayed?['unique.delay']:[]),function:'Expertise' as const,name:'Read'}
    const reaction=skill('trigger.on-other','restriction.recipient-only',oppose?'opposition.oppose':'effect.support','range.same-zone')
    a.sheet.skills=[expertise]
    b.sheet.skills=[reaction]
    flaws(a,[['when-success'],['when-failure']])
    a.play.root.ap=b.play.root.ap=3
    const pay={type:'combat-pay' as const,id:a.id,skill:expertise.id,useId:crypto.randomUUID(),
      payment:'ap',pool:'parent',stunt:fresh(),assistedRemove:true as const,targets:[],damageId:'',
      difficulty:5,otherTarget:true,entry:{raw:oppose?54:56,mode:'Ordinary'},...(delayed&&{timing:{when:'Indefinitely',deferred:false}})}
    const receipt=()=>a.play.root.skillUses![0]
    assert.throws(()=>applyCommand(room,'gm',{...pay,targets:[a.id]}),/cannot target/)
    applyCommand(room,'gm',pay)
    assert.equal(a.play.root.ap,2)
    assert.equal(receipt().declared,undefined)
    assert.equal(receipt().roll?.degrees,oppose?1:-1)
    assert.ok(isPlayState(a.play,a.sheet))
    if(delayed){
      assert.equal(responses(room.actors,3).length,0)
      const release={type:'release-delay' as const,id:a.id,skill:expertise.id,useId:pay.useId,targets:[]}
      assert.throws(()=>applyCommand(room,'gm',{...release,targets:[b.id]}),/cannot target/)
      applyCommand(room,'gm',release)
    }
    assert.equal(receipt().result,undefined)
    assert.deepEqual(responses(room.actors,3).map(r=>r.targets),[[a.id]])
    assert.ok(a.play.root.flawEvents!.every(e=>e.waitFor===pay.useId))
    const value=oppose?2:1
    const response={...pay,id:b.id,skill:reaction.id,useId:crypto.randomUUID(),targets:[a.id],triggerId:pay.useId,
      entry:{raw:60-value,mode:'Ordinary'},timing:undefined,otherTarget:false,difficulty:0}
    applyCommand(room,'gm',response)
    assert.equal(receipt().result,undefined)
    applyCommand(room,'gm',{type:'combat-resolve',id:b.id,skill:reaction.id,useId:response.useId,
      input:{mode:'apply',target:a.id,bindings:{},fdos:value}})
    const final=oppose?'Failure':'Success'
    assert.equal(receipt().result?.title,final)
    assert.ok(receipt().result?.detail?.endsWith((oppose?'-1':'0')+' Final DoS'))
    assert.deepEqual(a.play.root.flawEvents?.map(e=>e.trigger),['5 When '+final])
    assert.equal(a.play.root.ap,2)
    assert.equal(b.play.root.ap,2)
    assert.ok(isPlayState(a.play,a.sheet))
    const after=skill('trigger.on-other','restriction.if-'+final.toLowerCase(),'range.any','effect.recover')
    assert.deepEqual(reactionEvents(room.actors,3,after,b.id).find(e=>e.id===pay.useId)?.trigger.recipients,[a.id])
  })
}

test('Edition 50 · Assisted and Manual tasks accept a skip but never an invented roll result',()=>{
  for(const mode of ['Assisted','Manual'] as const){
    const a=actor(),b=actor(),room=encounter(a,b)
    room.actors[0].review={reactionMode:mode}
    const expertise={...skill('expertise.broad'),function:'Expertise' as const}
    a.sheet.skills=[expertise]
    b.sheet.skills=[skill('trigger.on-all','opposition.oppose','range.any')]
    a.play.root.ap=b.play.root.ap=2
    const id=crypto.randomUUID()
    const pay={type:'combat-pay' as const,id:a.id,skill:expertise.id,useId:id,targets:[],
      payment:'ap',pool:'parent',stunt:fresh(),assistedRemove:true as const,damageId:'',entry:{raw:57,mode:'Ordinary'}}
    room.turn=b.id
    assert.throws(()=>applyCommand(room,'gm',pay),/your turn/)
    room.turn=a.id
    applyCommand(room,'gm',pay)
    const resolve={type:'resolve' as const,id:a.id,skill:expertise.id,useId:id,
      mode:'table' as const,amount:0,option:'',binding:'',target:''}
    const result=()=>a.play.root.skillUses?.[0].result
    assert.equal(result(),undefined)
    assert.throws(()=>applyCommand(room,'gm',{...resolve,mode:'miss'}),/pending Expertise/)
    applyCommand(room,'gm',resolve)
    assert.equal(result()?.title,'Success')
    assert.throws(()=>applyCommand(room,'gm',resolve),/already been resolved/)
    assert.equal(a.play.root.ap,1)
  }
})

test('Edition 50 · outside combat an Expertise delay saves the roll without AP or a target',async()=>{
  const {paySkill,replaceUse}=await import('../src/library/skill-use.ts')
  const {prepareCombatUse,releaseDelayed}=await import('../src/library/fdos.ts')
  const {resolveExpertise}=await import('../src/library/pending-resolution.ts')
  const a=actor()
  const expertise={...skill('expertise.broad','unique.delay'),function:'Expertise' as const}
  a.sheet.skills=[expertise]
  flaws(a,[['when-success'],['when-failure']])
  a.play.root.ap=0
  const timing={when:'Indefinitely',deferred:false}
  const {combat}=prepareCombatUse(expertise,fresh(),'',60,[],[],timing)
  const id=crypto.randomUUID()
  // Criticals and Action Points · a forged table choice cannot claim AP was lost.
  assert.throws(()=>paySkill(a.play,expertise,undefined,'ap','parent',combat,undefined,id,undefined,'Ordinary',
    {sheet:a.sheet,entry:{raw:100,mode:'Ordinary',choice:'Overextended Effort'},base:60,ignored:[]},[]),/Critical outcome/)
  const paid=paySkill(a.play,expertise,undefined,'ap','parent',combat,undefined,id,undefined,'Ordinary',
    {sheet:a.sheet,entry:{raw:41,mode:'Ordinary'},base:60,ignored:[]},[])
  assert.ok(isPlayState(paid,a.sheet))
  assert.equal(paid.root.ap,0)
  assert.ok(paid.root.flawEvents!.every(e=>e.waitFor===id))
  const released=releaseDelayed(paid.root.skillUses![0],a.id,[],[])
  const final=replaceUse(paid.root,resolveExpertise(released,[],a.id))
  assert.equal(final.skillUses![0].result?.detail,'19 Final DoS')
  assert.deepEqual(final.flawEvents?.map(e=>e.trigger),['5 When Success'])
})

// SRD 50 · Expertise, paying Skill costs and delayed trigger timing.
test('Table Expertise pays once, including with Exhausting, and expires on entry without an early trigger',async()=>{
  const {paySkill,paymentOptions}=await import('../src/library/skill-use.ts')
  const {prepareCombatUse}=await import('../src/library/fdos.ts')
  const {combatPlay}=await import('../src/library/combat-copy.ts')
  const a=actor(),b=actor()
  const s={...skill('expertise.broad','unique.delay'),function:'Expertise' as const}
  s.tags.push(tag('restriction.charges',{N:'1'}),tag('restriction.draining-n',{N:'5'}),tag('restriction.exhausting-n',{N:'2'}))
  a.sheet.skills=[s]
  flaws(a,[['when-success'],['when-failure']])
  a.play=resolveCorePlay(a.play,a.sheet)
  a.play.root.ap=0
  const outside=paymentOptions(s,a.play,undefined,'ap','parent',false)
  assert.equal(outside.plan.available,true)
  assert.equal(outside.plan.points,0)
  assert.equal(paymentOptions(s,a.play,undefined,'ap','parent',true).plan.points,2)
  const id=crypto.randomUUID()
  function pay(delayed:boolean,play=a.play){
    const timing=delayed?{when:'Indefinitely',deferred:false}:undefined
    const {combat}=prepareCombatUse(s,fresh(),'',60,[],[],timing)
    return paySkill(play,s,undefined,'ap','parent',combat,undefined,id,undefined,'Ordinary',
      {sheet:a.sheet,entry:{raw:41,mode:'Ordinary'},base:60,ignored:[]},[])
  }
  const immediate=pay(false)
  assert.equal(immediate.root.damage,25)
  assert.equal(immediate.root.ap,0)
  assert.equal(immediate.root.trackers.find(t=>t.skillId===s.id)?.count,0)
  assert.deepEqual(immediate.root.flawEvents?.map(e=>e.trigger),['5 When Success'])
  assert.throws(()=>pay(false,immediate),/cannot be paid/)
  const paid=pay(true)
  const enemy=combatPlay(paid,true)
  assert.equal(enemy.root.skillUses?.length??0,0)
  assert.equal(enemy.root.flawEvents?.length,0)
  assert.deepEqual(combatPlay(paid,false,true).root.skillUses,paid.root.skillUses)
  const entered=combatPlay(paid,false)
  assert.equal(entered.root.skillUses?.length??0,0)
  assert.equal(entered.root.flawEvents?.length,0)
  assert.deepEqual(entered.root.trackers,paid.root.trackers)
  assert.equal(entered.root.damage,25)
  // A delay created in this combat can still be released exactly once.
  a.play=paid
  const room=encounter(a,b)
  const support=skill('trigger.on-other','effect.support','range.any')
  b.sheet.skills=[support]
  b.play.root.ap=3
  const events=()=>reactionEvents(room.actors,3,support,b.id).filter(e=>e.id===id)
  assert.equal(events().length,0)
  const release={type:'release-delay' as const,id:a.id,skill:s.id,useId:id,targets:[]}
  applyCommand(room,'gm',release)
  const use=a.play.root.skillUses![0]
  assert.equal(use.result,undefined)
  assert.equal(use.eventRound,3)
  assert.deepEqual(events()[0].trigger.recipients,[a.id])
  assert.deepEqual(use.roll,paid.root.skillUses![0].roll)
  assert.ok(a.play.root.flawEvents!.every(e=>e.waitFor===id))
  assert.equal(a.play.root.damage,25)
  assert.equal(a.play.root.ap,0)
  assert.throws(()=>applyCommand(room,'gm',release))
  assert.ok(isPlayState(a.play,a.sheet))
})

test('Staging holds legacy Skill options and applications until actual combat entry',async()=>{
  const {combatPlay,hasUnresolved}=await import('../src/library/combat-copy.ts')
  const {emptyEntityPlay}=await import('@mutts/core/domain/play')
  const a=actor(effect('bane.immobile',4))
  const play=a.play
  play.independent.push({id:crypto.randomUUID(),state:emptyEntityPlay(3)})
  for(const state of [play.root,play.independent[0].state]){
    state.skillUses=[{id:crypto.randomUUID(),range:'any',options:[effect('boon.regenerate',3)]}]
    state.applications=[{id:crypto.randomUUID(),magnitude:5,damage:'Fire'}]
    state.damage=11
  }
  const staging=combatPlay(play,false,true)
  assert.ok(hasUnresolved(staging))
  assert.equal(staging.independent[0].state.ap,0)
  assert.deepEqual(staging.root.skillUses,play.root.skillUses)
  for(const enemy of [false,true]){
    const live=combatPlay(staging,enemy)
    assert.equal(hasUnresolved(live),false)
    for(const state of [live.root,live.independent[0].state]){
      assert.equal(state.skillUses,undefined)
      assert.equal(state.applications,undefined)
      if(!enemy)assert.equal(state.damage,11)
    }
    assert.equal(live.root.effects[0].current,4)
  }
})
