import test from 'node:test'
import assert from 'node:assert/strict'
import {flawCardEntries,effectIndex,matchesIncoming,matchesUse,skillOutcome} from '../src/flaw-triggers.js'

// SRD, Flaw Tags, and Skill Rules → Final Degrees of Success.
test('5 On Damage belongs only to the recipient of successfully resolved Damage, including success at zero',()=>{
  const damage={action:'damage',tagName:'Piercing'}
  assert.ok(matchesIncoming('flaw.n-on-damage','',damage,true))
  assert.equal(matchesIncoming('flaw.n-on-damage','',{action:'move'},true),false)
  assert.equal(matchesIncoming('flaw.n-on-damage','',damage,false),false)
  assert.ok(matchesIncoming('flaw.n-on-x','Piercing',damage,true,'Damage'))
  assert.equal(matchesIncoming('flaw.n-on-x','Piercing',damage,true,'Bane'),false)
  assert.ok(matchesIncoming('flaw.n-on-x','Sustenance',{action:'condition.boon.z',tagName:'Sustenance Boon',conditionName:'Sustenance'},true,'Boon'))
})
test('When checks the declared Skill or exact bound Tag, the roller’s outcome, and actual Summon deployment',()=>{
  const roll={name:'Lunge',flawSkillTags:['Move To']}
  assert.ok(matchesUse('flaw.n-when-x','Move To',roll))
  assert.equal(matchesUse('flaw.n-when-x','Move',roll),false)
  assert.equal(matchesUse('flaw.n-when-x-success','Move To',roll,undefined),false)
  assert.ok(matchesUse('flaw.n-when-x-failure','Lunge',roll,'failure'))
  assert.equal(matchesUse('flaw.n-when-failure','',roll,'success'),false)
  assert.equal(matchesUse('flaw.n-when-summon','',roll),false)
  assert.ok(matchesUse('flaw.n-when-summon-x','Hound',{summoned:true,skillName:'Hound'}))
})
test('Partial, mixed, and unknown effect results do not establish Skill-wide success or failure',()=>{
  const roll={degrees:10,effects:[{},{}]}, ok={info:{effectOutcome:'success'}},fail={info:{effectOutcome:'failure'}}
  assert.equal(skillOutcome(roll,[ok],false),undefined)
  assert.equal(skillOutcome(roll,[ok,{}],true),undefined)
  assert.equal(skillOutcome(roll,[ok,fail],true),undefined)
  assert.equal(skillOutcome(roll,[fail,fail],true),'failure')
  assert.equal(skillOutcome({degrees:0,effects:[]},[],true),'success')
})
test('Flaw and follow-up receipts never become new primary effect occurrences',()=>{
  const roll={multiremoval:true,effects:[{action:'damage'},{action:'remove'}]}
  assert.equal(effectIndex('card','card_0',roll),0)
  assert.equal(effectIndex('card','card_1_1234567890abcdef',roll),1)
  for(const key of ['card_0_flaw_1234567890abcdef','card_0_event','card_1_1234567890abcdef_flaw_1234567890abcdef','card_22','other_0'])assert.equal(effectIndex('card',key,roll),undefined)
})

test('A grouped Flaw card keeps confirmed rows, drops ineligible pending rows and adds a later occurrence once',()=>{
  const old=['resolved','stale','still pending'].map(key=>({key}))
  const recent=[{key:'still pending',label:'Piercing Damage'},{key:'later'},{key:'later'}]
  const rows=flawCardEntries(old,recent,key=>key==='resolved')
  assert.deepEqual(rows,[old[0],recent[0],recent[1]])
  assert.deepEqual(flawCardEntries(rows,recent,key=>key==='resolved'),rows)
})

test('Selections · per-condition receipts belong only to the declared Remove effect, including Automatic',()=>{
  const roll={removals:{},automatic:true,effects:[{action:'damage'},{action:'remove'}]}
  assert.equal(effectIndex('card','card_1_0123456789abcdef',roll),1)
  assert.equal(effectIndex('card','card_0_0123456789abcdef',roll),undefined)
  assert.equal(effectIndex('card','card_1_0123456789abcdef_event',roll),undefined)
})

test('Edition 47 · one named Summon follows the chosen Skill across duplicate names and renames',()=>{
  const bound={kind:'Skill',id:'chosen'}
  const other={summoned:true,skillName:'Prism',skillId:'other'}
  const selected={summoned:true,skillName:'Glass',skillId:'chosen'}
  assert.equal(matchesUse('flaw.n-when-summon-x','Prism',other,undefined,bound),false)
  assert.equal(matchesUse('flaw.n-when-summon-x','Prism',selected,undefined,bound),true)
  for(const rule of ['flaw.n-per-summon','flaw.n-while-summon-x']){
    assert.equal(matchesUse(rule,'Prism',selected,undefined,bound),false)
    assert.equal(matchesUse(rule,'Prism',other),false)
  }
})
