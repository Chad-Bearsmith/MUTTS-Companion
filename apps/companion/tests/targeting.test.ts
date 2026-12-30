import test from 'node:test'
import assert from 'node:assert/strict'
import { emptyPlay } from '@mutts/core/domain/play'
import type { Skill } from '@mutts/core/domain/sheet'
import { targeting } from '@mutts/core/library/targeting'
import { tag } from './activation-fixture.ts'
import { acceptsEvent, eventTags, reactionTotals, reactionHints, triggerRole } from '@mutts/core/library/reactions'
import { paySkill } from '../src/library/skill-use.ts'
import { isPlayState } from '@mutts/core/domain/play-validation'
import { example } from './activation-fixture.ts'
import { responses,waitingOn } from '../src/shared/responses.ts'
import { reactionEvents,reactionLinks } from '../src/shared/targets.ts'

const source = { key: 'me', side: 'red', zone: 1, state: emptyPlay().root }
const rows = [
  source,
  { ...source, key: 'friend' },
  { ...source, key: 'near', zone: 2, side: 'blue' },
  { ...source, key: 'far', zone: 3 },
]
function rules(...tags: Skill['tags']) {
  return targeting({ function: 'Action', tags } as Skill, source, rows)
}
test('Range Tags combine exact distances, include self in 0, and respect restrictions', () => {
  const r = rules(tag('range.distance-2'), tag('range.same-zone'))
  assert.equal(r.problem(['me']), '')
  assert.equal(r.problem(['friend']), '')
  assert.equal(r.problem(['near']), 'Out of Range')
  assert.equal(r.problem(['far']), '')
  assert.ok(r.problem(['friend', 'far']))
  assert.ok(rules(tag('restriction.others')).problem(['me']))
  assert.ok(rules(tag('restriction.if-target-wounded')).problem(['friend']))
  assert.ok(rules(tag('restriction.if-target-not-defeated')).problem(['near']))
})
test('Multiple Targets · zones, subsets, all occupants, optional self and Automatic', () => {
  const multi = rules(tag('unique.multitarget-n', { N: '1' }))
  assert.equal(multi.problem(['friend', 'me']), '')
  assert.ok(multi.problem(['friend', 'near']))
  const blast = tag('unique.explosive-n', { N: '1' })
  assert.deepEqual(rules(blast).expand(['friend']), ['friend'])
  assert.ok(rules(blast).problem(['me']))
  assert.deepEqual(rules(blast, tag('restriction.self-destructive')).expand(['friend']), ['friend', 'me'])
  assert.equal(rules(tag('restriction.automatic')).expand([]).length, 4)
})

test('Reactions use the recorded source and recipients unless Dynamic or Target Self applies', () => {
  const trigger = { source: 'near', recipients: ['friend'] }
  function reaction(...tags: Skill['tags']) {
    return targeting({ function: 'Reaction', tags } as Skill, source, rows, false, trigger)
  }
  assert.equal(reaction().problem(['far']), 'Outside Trigger')
  assert.equal(reaction(tag('restriction.source-only')).problem(['friend']), 'Outside Trigger')
  assert.equal(reaction(tag('restriction.source-only')).problem(['near']), '')
  assert.equal(reaction(tag('restriction.recipient-only')).problem(['near']), 'Outside Trigger')
  assert.equal(reaction(tag('restriction.recipient-only')).problem(['friend']), '')
  assert.equal(reaction(tag('unique.dynamic')).problem(['far']), '')
  assert.equal(reaction(tag('unique.target-self')).problem(['me']), '')
})

const counter = (...ids:string[]): Skill => ({
  id:crypto.randomUUID(), name:'Counter', description:'', buildPoints:100, total:50,
  function:'Reaction', tags:ids.map(id=>tag(id)),
})

test('Reaction Skills · automatic selection needs a trigger and respects its participants', () => {
  const skill=counter('trigger.on-move','restriction.automatic')
  const manual=targeting(skill,source,rows)
  assert.deepEqual(manual.expand([]),[])
  assert.equal(manual.problem(['friend','near']),'')
  const trigger={source:'near',recipients:['near']}
  assert.deepEqual(targeting(skill,source,rows,false,trigger).expand([]),['near'])
})

test('Trigger Tags · type, initiator, recipient and self-trigger are independent checks', () => {
  const move={source:'me',recipients:['me']}
  const event={source:'near',recipients:['me']}
  const s=counter('trigger.on-reaction','restriction.reactive')
  assert.equal(acceptsEvent(s,'me',move,undefined,['other','move']),false)
  assert.equal(acceptsEvent(s,'me',event,undefined,['other','move']),false)
  assert.equal(acceptsEvent(s,'me',event,s.id,eventTags(s)),true)
  const self=counter('trigger.on-action','trigger.on-reaction','restriction.self-active')
  assert.equal(acceptsEvent(self,'me',move,self.id,eventTags(self)),false)
  assert.equal(acceptsEvent(self,'me',move,'other',['action']),true)
  assert.equal(acceptsEvent(self,'me',event,'other',['action']),false)
  for (const [id, expected] of [['if-targeted',true],['if-not-targeted',false]] as const) {
    assert.equal(acceptsEvent(counter('trigger.on-all','restriction.'+id),'me',event,'other',['action']),expected)
  }
})

test('Reaction Skills · one payment per Skill and recorded event even after another receipt replaces it', () => {
  const actor=example(),skill=counter('trigger.on-move','effect.move','range.any')
  actor.sheet.skills.push(skill)
  const row={...actor,review:{lastMove:{round:3,revision:1}}}
  const [move]=reactionEvents([row],3,skill,row.id)
  const pay=(id:string)=>paySkill(row.play,skill,undefined,'ap','parent',undefined,undefined,
    crypto.randomUUID(),3,'Ordinary',undefined,[row.id],move.trigger,id)
  row.play=pay(move.id)
  assert.deepEqual(reactionEvents([row],3,skill,row.id),[])
  row.play=pay('another')
  assert.equal(isPlayState(row.play,row.sheet),true)
  assert.throws(()=>pay(move.id),/trigger/)
  assert.equal(row.play.root.ap,1)
})

test('Environmental Zones · any covered Zone at an exact allowed distance qualifies', () => {
  const skill={function:'Action',tags:[tag('effect.remove-bane'),tag('range.distance-1')]} as Skill
  const from={key:'me',zone:4}
  const check=(coverage:number[])=>targeting(skill,from,[{key:'ground',zone:3,coverage}]).problem(['ground'])
  assert.equal(check([2]),'Out of Range')
  assert.equal(check([4]),'Out of Range')
  assert.equal(check([2,3]),'')
  assert.equal(check([5]),'')
})

// SRD 42 · Trigger Tags, If Success, If Failure and Innate Trigger Loops.
test('mixed results match the relevant effect, not a different successful Tag on that recipient',()=>{
  const source='near', recipients=['friend','me']
  const event={source,recipients,initial:0,outcomes:{success:recipients,failure:['friend']},effects:[
    {keys:['damage','x:piercing'],failed:true,target:'friend'},
    {keys:['bane','x:blind'],failed:false,target:'friend'},
    {keys:['damage','x:piercing'],failed:false,target:'me'},
  ]}
  const drain=counter('restriction.if-success')
  drain.tags.push(tag('trigger.on-x',{X:'Piercing'}))
  const keys=['action','damage','attack','bane','x:piercing']
  assert(!acceptsEvent(drain,'me',{source,recipients,initial:0},'s',keys))
  assert(acceptsEvent(drain,'me',event,'s',keys))
  assert(!acceptsEvent(drain,'me',{...event,effects:event.effects.slice(0,2)},'s',keys))
  assert(acceptsEvent(counter('trigger.on-all','restriction.if-initial-success'),'me',{source,recipients,initial:0},'s',keys))
  assert(acceptsEvent(counter('trigger.on-all','restriction.if-initial-failure'),'me',{source,recipients,initial:-20},'s',keys))
  assert(!acceptsEvent(counter('trigger.on-all','opposition.defend'),'me',event,'s',keys))
})

test('Innate chains permit B → C → B once, then stop before repeating B → C',()=>{
  const b=counter('trigger.on-reaction','unique.innate'), c=counter('trigger.on-reaction','unique.innate')
  const first='me/'+b.id,second='friend/'+c.id
  const event={source:'friend',recipients:['me'],innateChain:[second,first]}
  assert(acceptsEvent(b,'me',event,c.id,eventTags(c)))
  assert(!acceptsEvent(c,'friend',{...event,source:'me',innateChain:[first,second,first]},b.id,eventTags(b)))
})

test('Unreactable allows only eligible Opposition, and Defend and Oppose cannot substitute for each other',()=>{
  const event={source:'near',recipients:['me']}
  const check=(id:string,...keys:string[])=>acceptsEvent(counter('trigger.on-all',id),'me',event,'a',keys)
  assert(check('opposition.defend','attack','x:unreactable'))
  assert(!check('opposition.defend','attack','x:undefendable'))
  assert(!check('effect.support','attack','x:unreactable'))
  assert(!check('opposition.oppose','damage'))
  assert(check('opposition.oppose','move'))
  assert(!check('opposition.oppose','move','x:unopposable'))
})

test('Reaction Skills · recorded Piercing Damage still matches its Tag and timing',()=>{
  const event={source:'other',recipients:['me']}
  const specific=counter('effect.recover')
  specific.tags.push(tag('trigger.on-x',{X:'Piercing'}))
  const keys=['damage','x:piercing']
  assert(acceptsEvent(specific,'me',event,undefined,keys))
  assert(!acceptsEvent(specific,'me',event,undefined,['damage','x:fire']))
  const defend=counter('trigger.on-attack','opposition.defend')
  assert(acceptsEvent(defend,'me',event,undefined,keys))
  assert(!acceptsEvent(counter('trigger.on-damage','effect.support'),'me',event,undefined,keys))
  assert(!acceptsEvent(defend,'me',{...event,outcomes:{success:['me'],failure:[]}},undefined,keys))
})

test('SRD 42 · an optional Pass cannot hide an Automatic Reaction that becomes affordable',()=>{
  const a=example()
  const optional=counter('trigger.on-move','effect.move','range.any','unique.innate')
  const auto=counter('trigger.on-move','effect.move','range.any','restriction.automatic')
  a.sheet.skills.push(optional,auto)
  const actor={...a,review:{lastMove:{round:3,revision:1},reactionPasses:[] as string[]}}
  actor.play.root.ap=0
  const offered=responses([actor],3).filter(r=>!r.blocked)
  assert.deepEqual(offered.map(r=>r.row.skill.id),[optional.id])
  actor.review.reactionPasses.push(offered[0].key)
  actor.play.root.ap=1
  assert.equal(waitingOn([actor],3)?.row.skill.id,auto.id)
  assert.deepEqual(responses([actor],3).filter(r=>!r.passed&&!r.blocked).map(r=>r.row.skill.id),[auto.id])
})

test('SRD 42 · Delay preserves qualified success and failure recipients through backup',()=>{
  for(const restriction of ['restriction.if-success','restriction.if-failure']){
    const a=example(),skill=counter('trigger.on-attack','effect.attack','range.any','unique.delay',restriction)
    a.sheet.skills.push(skill)
    const trigger={source:'near',recipients:['me','friend'],outcomes:{success:['friend'],failure:['me']}}
    const play=paySkill(a.play,skill,undefined,'ap','parent',{remaining:[],tags:[],history:[],total:50,
      unreducable:false,delay:{when:'Next turn',limit:1,deferred:true}},undefined,crypto.randomUUID(),3,'Ordinary',undefined,[],trigger,'event')
    assert(isPlayState(play,a.sheet))
    const snapshot=play.root.skillUses![0].reactionTrigger!
    const rules=targeting(skill,source,rows,false,snapshot)
    assert.equal(rules.problem(['friend'])==='',restriction.endsWith('success'))
    assert.equal(rules.problem(['me'])==='',restriction.endsWith('failure'))
    assert.equal(triggerRole(snapshot,'near'),'Initiator')
    assert.equal(triggerRole(snapshot,'friend'),'Recipient')
  }
})

test('SRD 42 · Interpose against the initiator survives a second redirect, recipient-only opposition stays local',()=>{
  const a=example(),b=example()
  const guard=counter('trigger.on-attack','opposition.defend','unique.interpose','restriction.recipient-only')
  assert.equal(reactionHints(guard),'Recipient Only · Interpose')
  function defend(actor:typeof a,id:string,value:number){
    actor.play.root.skillUses=[{id:guard.id,useId:actor.id,range:'any',options:[],triggerId:'bite',eventTags:['defend','interposing'],
      result:{title:'Resolved',detail:'Guard'},combat:{remaining:[],tags:[],history:[],total:75,unreducable:false,
        resolved:[{id,mode:'apply',opposing:0,support:0,name:id,summary:'Guard',fdos:value}]}}]
  }
  defend(a,'hound',21)
  defend(b,a.id,11)
  const parent={id:'attack',useId:'bite',range:'any' as const,options:[],redirects:[
    {reaction:a.id,from:['rowan'],to:a.id},{reaction:b.id,from:[a.id],to:b.id},
  ]}
  const damage=()=>45-reactionTotals(reactionLinks([a,b],parent,'hound'),b.id).opposing
  assert.equal(damage(),13)
  defend(a,'rowan',21)
  assert.equal(damage(),34)
})

test('Reaction Skills · automatic offers require the responder to meet their own restrictions',()=>{
  const a=example()
  const make=(id:string)=>counter('trigger.on-move','range.any','effect.move','unique.innate','restriction.automatic',id)
  const skills=['if-wounded','if-not-wounded','if-defeated','if-not-defeated','if-x'].map(id=>make('restriction.'+id))
  skills[4].tags[skills[4].tags.length-1]=tag('restriction.if-x',{X:'Blind'})
  a.sheet.skills=skills
  const actor={...a,review:{lastMove:{round:3,revision:1}}}
  const offered=()=>responses([actor],3).map(r=>skills.indexOf(r.row.skill))
  assert.deepEqual(offered(),[1,3])
  actor.play.root.damage=1
  assert.deepEqual(offered(),[0,3])
  actor.play.root.defeated=true
  assert.deepEqual(offered(),[0,2])
})

test('Combat Zones · area targeting requires placement only for tracked combatants',()=>{
  const loose=[{key:'a'},{key:'b'}]
  for(const id of ['unique.explosive-n','unique.multitarget-n']){
    const skill={function:'Action',tags:[tag(id,{N:'1'})]} as Skill
    const area=targeting(skill,source,[...rows,...loose],false,undefined,true)
    assert.equal(area.problem(['a','b']),'Combat Zone Required')
    assert.equal(area.problem(['near','a']),'Combat Zone Required')
    assert.equal(area.problem(['near']),'')
    assert.equal(targeting(skill,source,loose).problem(['a']),'')
  }
  assert.equal(targeting({function:'Action',tags:[tag('range.any')]} as Skill,source,loose,false,undefined,true).problem(['a']),'')
})

test('Interacting with Environmental Zones · area targets share in-range slots and each blast includes every source once', () => {
  const field = [...rows, { key:'fog', coverage:[2,3] }, { key:'west', coverage:[2] }, { key:'east', coverage:[3] }]
  const area = (kind: string, n = 1, range = 'range.any') => targeting({
    ...counter(), function:'Action', total:60,
    tags:[tag('effect.remove-bane'), tag(range), tag('unique.'+kind+'-n',{N:String(n)})],
  }, source, field, false, undefined, true)
  for (const kind of ['multitarget','explosive']) {
    const rules = area(kind)
    assert.match(rules.problem(['west','east'])!, /Too many Combat Zones/)
    assert.match(rules.problem(['near','east'])!, /Too many Combat Zones/)
    assert.equal(rules.problem(['fog','near','west']), '')
    assert.equal(rules.problem(['east','fog','far']), '')
    assert.equal(area(kind,1,'range.distance-1').reasons.get('east'), 'Out of Range')
  }
  const multi = area('multitarget')
  assert.equal(multi.problem(['fog','near']), '')
  const blast = area('explosive')
  assert.deepEqual(blast.expand(['near']), ['near','fog','west'])
  assert.deepEqual(blast.expand(['west']), ['west','near','fog'])
  assert.match(blast.problem(['near','west'])!, /every eligible/)
  assert.deepEqual(blast.choices([], 'fog'), [
    {zone:2, targets:['fog','near','west']}, {zone:3, targets:['fog','far','east']},
  ])
  assert.deepEqual(area('explosive',1,'range.distance-1').expand(['fog']), ['fog','near','west'])
  const two = area('explosive',2)
  const both = two.expand(['near','far'])
  assert.deepEqual(both,['near','far','fog','west','east'])
  assert.deepEqual(two.toggle(both,'west'), ['far','fog','east'])
  assert.equal(two.problem(both),'')
})

test('SRD 42 · an unselected Remove has no outcome to borrow from Move',()=>{
  const event={source:'caster',recipients:['ally'],outcomes:{success:['ally'],failure:[]},
    effects:[{target:'ally',keys:['move'],failed:false}]}
  const keys=['action','remove-bane','move']
  const react=counter('trigger.on-remove-bane','restriction.if-success')
  assert.equal(acceptsEvent(react,'me',event,'s',keys),false)
  assert.equal(acceptsEvent(counter('trigger.on-action','restriction.if-success'),'me',event,'s',keys),true)
  assert.equal(acceptsEvent(counter('trigger.on-remove-bane'),'me',{source:'caster',recipients:['ally']},'s',keys),true)
})

// SRD · Range Tags and Interacting with Environmental Zones.
test('tracked numeric range needs a known distance for non-self targets',()=>{
  const caster={key:'caster',zone:2},other={key:'other'}
  const rule=(range:string,from= caster as {key:string;zone?:number},to:{key:string;zone?:number;coverage?:number[]}=other,tracked=true)=>
    targeting({tags:[tag(range)]} as Skill,from,[to],false,undefined,tracked).problem([to.key],true)
  assert.match(rule('range.distance-4')??'',/Range/)
  assert.match(rule('range.same-zone',other,{key:'five',zone:5})??'',/Range/)
  assert.match(rule('range.distance-4',caster,{key:'zone',coverage:[]})??'',/Zone/)
  assert.ok(!rule('range.same-zone',other,other))
  assert.ok(!rule('range.any'))
  assert.ok(!rule('range.distance-4',caster,other,false))
  assert.ok(!rule('range.distance-1',caster,{key:'zone',coverage:[3,5]}))
})

test('Edition 45 · dual roles, forced roles and independent event requirements',()=>{
  const event={source:'me',recipients:['me','friend','near'],outcomes:{success:['near'],failure:['me','friend']}}
  const role=(...ids:string[])=>targeting(counter('effect.support','range.any',...ids),source,rows,false,event)
  assert.deepEqual(role().roles('me'),['Initiator','Recipient'])
  assert.deepEqual(role('restriction.source-only').roles('me'),['Initiator'])
  assert.deepEqual(role('restriction.recipient-only').roles('me'),['Recipient'])
  assert.deepEqual(role('restriction.recipient-only','restriction.source-only').roles('me'),['Initiator','Recipient'])
  assert.throws(()=>role('restriction.recipient-only').roleFor(['me'],'Initiator'),/role/)
  const automatic=role('restriction.automatic','restriction.if-success')
  assert.deepEqual(automatic.expand([]),['me','near'])
  assert.deepEqual(automatic.roles('me'),['Initiator'])
  assert.equal(role('restriction.automatic').roleFor(['me','friend','near']),'Initiator')
  assert.equal(role('restriction.automatic').roleFor(['me','friend','near'],'Recipient'),'Initiator')
  const mixed=counter('range.any','effect.recover','restriction.if-success')
  mixed.tags.push(tag('restriction.if-recipient-x',{X:'Blind'}))
  const roster=structuredClone(rows)
  roster[1].state=emptyPlay().root
  roster[1].state.effects.push({id:crypto.randomUUID(),kind:'Bane',name:'Blind',static:false,active:true,baseline:null,current:5,source:'Test'})
  const result=targeting(mixed,source,roster,false,event)
  assert.equal(result.problem(['me']),'')
  assert.ok(result.problem(['friend']))
  assert.ok(result.problem(['near']))
  assert.deepEqual(result.roles('me'),['Initiator'])
})

test('Edition 46 · only matching Trigger Tags can widen If Success or If Failure',()=>{
  for(const failed of [true,false]){
    const event={source:'near',recipients:['friend'],outcomes:{success:['friend'],failure:['friend']},
      effects:[{target:'friend',keys:['damage','x:piercing'],failed},{target:'friend',keys:['bane','x:blind'],failed:!failed}]}
    const keys=['action','attack','damage','x:piercing','bane','x:blind']
    for(const extra of ['reaction','health','other','action','bane']){
      const skill=counter('restriction.automatic','restriction.recipient-only',failed?'restriction.if-success':'restriction.if-failure','trigger.on-'+extra)
      skill.tags.push(tag('trigger.on-x',{X:'Piercing'}))
      assert.equal(acceptsEvent(skill,'me',event,'bite',keys),['action','bane'].includes(extra),extra)
    }
  }
})

test('Edition 46 · missing trigger participants cannot establish conditions, private rows remain reviewable',()=>{
  for(const role of ['source','recipient']){
    const skill=counter('range.any')
    skill.tags.push(tag('restriction.if-'+role+'-x',{X:'Blind'}))
    const event={source:role==='source'?'absent':'near',recipients:role==='recipient'?['friend','absent']:['friend']}
    assert.ok(targeting(skill,source,rows,false,event,true).triggerProblem)
    assert.ok(targeting(skill,source,[...rows,{key:'absent',removed:true}],false,event,true).triggerProblem)
    assert.equal(targeting(skill,source,[...rows,{key:'absent'}],false,event,true).triggerProblem,'')
  }
})
