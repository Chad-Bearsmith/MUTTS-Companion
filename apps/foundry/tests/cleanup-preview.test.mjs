import assert from 'node:assert/strict'
import test from 'node:test'
import { emptyPlay } from '@mutts/core/domain/play'
import { emptySheet } from '@mutts/core/domain/sheet'
import { cleanupSources } from '../src/cleanup.js'

// Scene and Session cleanup: list only sources actually changed by the preview.
test('cleanup review distinguishes static restoration, temporary removal and protected sources',()=>{
  const record={sheet:emptySheet(),play:emptyPlay()}
  const effect={name:'Reduce Fire',source:'Guard',kind:'Boon',active:true,static:true,baseline:8,current:1}
  record.play.root.effects=[
    {...effect,id:'restored'}, {...effect,id:'unchanged',current:8}, {...effect,id:'protected',noReset:true},
    {...effect,id:'removed',static:false,baseline:null}, {...effect,id:'session',static:false,baseline:null,automation:{cleanup:'session'}}
  ]
  const original=globalThis.structuredClone(record)
  const scene=cleanupSources(record,false,false)
  assert.deepEqual(scene.removed.map(row=>row.effect.id),['removed'])
  assert.deepEqual(scene.restored.map(row=>[row.effect.id,row.before,row.effect.current]),[['restored',1,8]])
  assert.deepEqual(cleanupSources(record,true,false).removed.map(row=>row.effect.id),['removed','session'])
  assert.deepEqual(record,original)
})
