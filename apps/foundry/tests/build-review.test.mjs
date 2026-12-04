import assert from 'node:assert/strict'
import {test} from 'node:test'
import {reference} from '../src/exchange.ts'
import {reviewBuild,validateBuildNumbers} from '../src/build-review.js'

test('Review preserves drafts, unrelated document edits, and subordinate identities',()=>{
  const base={name:'Mark',tags:[{id:'a',label:'A'},{id:'b',label:'B'}],entity:{skills:[{id:'s',name:'Scout',buildPoints:30}]}}
  const draft=globalThis.structuredClone(base),latest=globalThis.structuredClone(base)
  draft.name='My Mark';draft.tags[0].label='Draft A';draft.entity.skills[0].buildPoints=40
  latest.name='Current Mark';latest.tags[1].label='New B';latest.tags.push({id:'c',label:'C'})
  const review=reviewBuild(base,draft,latest)
  assert.deepEqual(review.entry,{...draft,name:latest.name,tags:[draft.tags[0],...latest.tags.slice(1)]})
  assert.deepEqual(review.changes.filter(c=>c.conflict).map(c=>c.label),['Name'])
  const keep=new Set(review.changes.filter(c=>c.conflict).map(c=>c.key))
  assert.equal(reviewBuild(base,draft,latest,keep).entry.name,'My Mark')
})

test('Remote deletion of a locally edited Tag is an explicit conflict',()=>{
  const base={tags:[{id:'a',label:'Charge'}]}, draft={tags:[{id:'a',label:'Charge 3'}]}, latest={tags:[]}
  const review=reviewBuild(base,draft,latest)
  assert.deepEqual(review.entry,latest)
  assert.equal(review.changes[0].conflict,true)
  assert.deepEqual(reviewBuild(base,draft,latest,new Set([review.changes[0].key])).entry,draft)
})

test('Changed numeric bindings are validated across nested Tags and subordinate builds',()=>{
  const def=reference.tags.find(t=>t.id==='restriction.charges')
  const tag={id:'charges',category:def.category,label:def.label,reference:{packId:reference.manifest.id,
    contentVersion:reference.manifest.contentVersion,rulesRevision:reference.manifest.rulesRevision,definitionId:def.id},variables:[{name:'N',value:'11'}]}
  const wrapper={id:'wrapper',label:'Custom',variables:[],nestedTag:tag}
  const base={name:'Parent',tags:[],entity:{flaws:[],skills:[{id:'child',name:'Child',tags:[wrapper]}]}}
  const entry=globalThis.structuredClone(base), n=entry.entity.skills[0].tags[0].nestedTag.variables[0]
  assert.doesNotThrow(()=>validateBuildNumbers(reference,base,entry))
  for(const invalid of ['0','12','2.5']){n.value=invalid;assert.throws(()=>validateBuildNumbers(reference,base,entry),/Child.*whole number.*maximum 10/)}
  for(const valid of ['1','10','']){n.value=valid;assert.doesNotThrow(()=>validateBuildNumbers(reference,base,entry))}
})
