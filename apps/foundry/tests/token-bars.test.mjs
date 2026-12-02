import assert from 'node:assert/strict'
import {test} from 'node:test'
import {newActor} from '../src/exchange.ts'
import {actorBar, registerTokenBars} from '../src/token-bars.js'

test('token bars use sheet thresholds and native payment amounts can exceed the AP threshold', async t => {
  const previous = {CONFIG:globalThis.CONFIG, Hooks:globalThis.Hooks}
  t.after(() => Object.assign(globalThis, previous))
  globalThis.CONFIG = {
    Token:{documentClass:class {}},
    Actor:{trackableAttributes:{}, documentClass:class {
      async update(changes) { this.system.portable = changes['system.portable'] }
      getFlag() { return undefined }
    }}
  }
  globalThis.Hooks = {call:() => true}
  registerTokenBars()
  const actor = Object.assign(new globalThis.CONFIG.Actor.documentClass(), newActor('character','Scout'), {
    isOwner:true, documentName:'Actor'
  })
  const data = JSON.parse(actor.system.portable)
  Object.assign(data.play.root,{ap:2, apThreshold:4, damage:0, defeatThreshold:15})
  actor.system.portable = JSON.stringify(data)
  assert.deepEqual(actorBar(actor,'actionPoints'), {value:2,max:4})
  await actor.modifyTokenAttribute('actionPoints',5,true)
  assert.deepEqual(actorBar(actor,'actionPoints'), {value:7,max:4})
  await actor.modifyTokenAttribute('damageValue',18)
  assert.deepEqual(actorBar(actor,'damageValue'), {value:15,max:15})
  assert.equal(JSON.parse(actor.system.portable).play.root.defeated,true)
  actor.isOwner = false
  await assert.rejects(actor.modifyTokenAttribute('damageValue',1),/owner/)
})
