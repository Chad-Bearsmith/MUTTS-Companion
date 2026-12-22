import assert from 'node:assert/strict'
import test from 'node:test'
import { attachedEntries, copyEntries, itemFile, itemWarnings, parseItems } from '@mutts/core/library/item-exchange'
import { corePin, coreReference } from '@mutts/core/library/official-rules'
import { tagSnapshot } from '@mutts/core/library/reference'
import type { ManualTag, Skill, Flaw } from '@mutts/core/domain/sheet'

const id = () => crypto.randomUUID()
const base = { name: 'Ember Lance', description: 'A spear of fire.', tags: [] }
const skill: Skill = { ...base, id: id(), function: 'Action', total: 52, buildPoints: 95 }
const flaw: Flaw = { ...base, id: id(), name: 'A debt', flawPoints: 12, magnitude: 4, bane: {
  id:id(), label:'Pursued', category:'Bane', variables:[{ name:'X', value:'Duel' }], cost:-2,
} }

function tag(definitionId: string, x?: string): ManualTag {
  const def = coreReference.tags.find(t => t.id === definitionId)!
  if (def.category === 'Function') throw new Error('Wrong test Tag.')
  return { id:id(), label:def.label, category:def.category, variables:x ? [{name:'X',value:x}] : [],
    reference:{ ...corePin, definitionId, snapshot:tagSnapshot(def, 'Test') } }
}

test('Independent builds travel without session data, local layout or unrelated approvals. Child IDs and nested Tags are fresh.', () => {
  const nestedTag = tag('damage.fire')
  const child = { ...skill, gmApprovedNegativeCost:true, tags:[{ ...tag('effect.attack'), nestedTag, creditConfirmed:true }] }
  const art = 'data:image/png;base64,aW1n'
  const independent: Skill = { ...skill, id:id(), function:'Independent', entity:{
    skills:[child], flaws:[flaw], art, flawAllowance:14, showStaticAddButtons:true,
  } }
  const file = JSON.stringify(itemFile([independent]))
  const entries = parseItems(file)
  const copy = copyEntries(entries, id).skills[0]
  assert.ok(copy.function === 'Independent' && copy.entity)
  assert.equal(copy.entity.art, art)
  assert.equal(copy.entity.flawAllowance, 14)
  assert.equal(copy.entity.showStaticAddButtons, undefined)
  const sub = copy.entity.skills[0]
  assert.notEqual(sub.id, child.id)
  assert.equal(sub.gmApprovedNegativeCost, undefined)
  assert.equal(sub.tags[0].creditConfirmed, undefined)
  assert.notEqual(sub.tags[0].nestedTag?.id, nestedTag.id)
  assert.deepEqual(sub.tags[0].nestedTag?.reference, nestedTag.reference)
  assert.equal(child.tags[0].creditConfirmed, true)
  assert.notEqual(copy.entity.flaws[0].bane?.id, flaw.bane?.id)
  assert.deepEqual(copy.entity.flaws[0].bane?.variables, flaw.bane?.variables)
  assert.equal(copy.entity.flaws[0].bane?.cost, -2)
  assert.equal(copy.entity.flaws[0].magnitude, 4)
  assert.throws(() => copyEntries(entries, id, true), /Independent/)
})

test('Wealth & Rewards · Attached To X follows the copied Transferable Skill even when both names already exist', () => {
  const parent = { ...skill, tags:[tag('reward-unique.transferable')] }
  const child = { ...skill, id:id(), name:'Afterburn', tags:[tag('reward-unique.attached-to-x', parent.id)] }
  const file = itemFile([parent,child,flaw])
  const copy = copyEntries(parseItems(JSON.stringify(file), 'skills'),id)
  assert.equal(copy.flaws.length,0)
  assert.equal(file.skills[0].tags[0].creditConfirmed, undefined)
  assert.ok(copy.skills.every(s => s.tags[0].creditConfirmed))
  assert.ok(!itemWarnings(copy.skills[0], copy.skills).some(w => /approval/.test(w)))
  assert.deepEqual(attachedEntries(copy.skills[0], [parent, child, ...copy.skills]), [copy.skills[1]])
  assert.equal(itemWarnings(child, []).some(w => w.includes('Attached To')),true)
  assert.equal(parseItems(JSON.stringify(file),'flaws')[0].name,flaw.name)
})

test('A recorded fallback without BP survives. Reject unknown versions, Universal Skills, active state and malformed entries.', () => {
  const file = itemFile([{...skill, buildPoints:null}])
  assert.deepEqual(file.skills[0],{...skill, buildPoints:null})
  const invalid = [{...file, schemaVersion:2}, {...file, play:{}}, {...file,skills:[{...skill,function:'Universal'}]},
    {...file,skills:[{...skill,session:{}}]}, {...file,skills:[{...skill,buildPoints:-1}]}, {...file,skills:[skill, skill]},
    {...file,skills:[{...skill,function:'Independent',entity:{skills:[],flaws:[],flawAllowance:null,art:'https://example.com'}}]}]
  for (const data of invalid) assert.throws(()=>parseItems(JSON.stringify(data)))
  assert.throws(()=>parseItems(JSON.stringify(file),'flaws'), /no Flaws/)
  assert.throws(()=>parseItems('{'), /JSON/)
})

test('JSON intake calculates fresh approvals, without approving a missing binding or changing the source', () => {
  const cooldown = { ...tag('restriction.cooldown-2'), creditConfirmed: false }
  const source = { ...skill, tags:[cooldown], gmApprovedNegativeCost:false }
  const data = itemFile([source])
  const preview = parseItems(JSON.stringify(data))
  const copy = copyEntries(preview,id)
  for (const entry of [preview[0], copy.skills[0]]) {
    assert.ok('function' in entry)
    assert.equal(entry.tags[0].creditConfirmed,true)
    assert.equal(entry.gmApprovedNegativeCost,true)
  }
  assert.equal(source.tags[0].creditConfirmed,false)
  assert.equal(source.gmApprovedNegativeCost,false)
  const incomplete = copyEntries([{ ...skill, tags:[tag('reward-unique.attached-to-x', ' ')] }],id).skills[0]
  assert.equal(incomplete.tags[0].creditConfirmed, undefined)
})
