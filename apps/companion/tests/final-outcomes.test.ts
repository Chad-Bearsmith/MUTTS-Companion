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
