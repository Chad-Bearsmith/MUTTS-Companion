import assert from 'node:assert/strict'
import {test} from 'node:test'
import {newActor} from '../src/exchange.ts'
import {actorBar, registerTokenBars} from '../src/token-bars.js'

test('MUTTS bars display sheet values and thresholds without accepting token edits', async t => {
  const previous = {CONFIG:globalThis.CONFIG, Hooks:globalThis.Hooks}
  t.after(() => Object.assign(globalThis, previous))
  globalThis.CONFIG = {
    Token:{objectClass:class {}, documentClass:class {
      getBarAttribute(attribute) { return {attribute, editable:true} }
    }},
    Actor:{trackableAttributes:{}, documentClass:class {
      modifyTokenAttribute(attribute) { return attribute }
    }}
  }
  globalThis.Hooks = {on() {}}
  registerTokenBars()
  const actor = Object.assign(new globalThis.CONFIG.Actor.documentClass(), newActor('character','Scout'))
  const data = JSON.parse(actor.system.portable)
  Object.assign(data.play.root,{ap:7, apThreshold:4, damage:3, defeatThreshold:15})
  actor.system.portable = JSON.stringify(data)
  const token = new globalThis.CONFIG.Token.documentClass()
  for (const attribute of ['actionPoints','damageValue']) {
    assert.equal(token.getBarAttribute(attribute).editable, false)
    assert.equal(await actor.modifyTokenAttribute(attribute,1), actor)
  }
  assert.deepEqual(actorBar(actor,'actionPoints'), {value:7,max:4})
  assert.deepEqual(actorBar(actor,'damageValue'), {value:3,max:15})
  assert.equal(token.getBarAttribute('other').editable,true)
  assert.equal(await actor.modifyTokenAttribute('other',1),'other')
})

test('canvas stacks visible MUTTS bars above the artwork and preserves the native name position', t => {
  const previous = {CONFIG:globalThis.CONFIG, Hooks:globalThis.Hooks, canvas:globalThis.canvas}
  t.after(() => Object.assign(globalThis, previous))
  globalThis.CONFIG = {
    Token:{objectClass:class { _applyRenderFlags() {} },documentClass:class {}},
    Actor:{trackableAttributes:{}, documentClass:class {}},
  }
  globalThis.Hooks = {on() {}}
  globalThis.canvas = {dimensions:{size:68}}
  registerTokenBars()
  const token = new globalThis.CONFIG.Token.objectClass()
  const graphic = () => ({
    position:{set(x,y) { Object.assign(this,{x,y}) }},
    get y() { return this.position.y },
    clear() {}, beginFill() { return this }, endFill() { return this },
    drawRoundedRect() { return this }, drawRect() { return this },
  })
  Object.assign(token,{
    document:{getSize:() => ({width:68,height:68}),
      bar1:{attribute:'damageValue',value:0,max:10},bar2:{attribute:'actionPoints',value:5,max:4}},
    bars:{visible:true,bar1:graphic(),bar2:graphic()},
    nameplate:{y:71},tooltip:{y:-2},levelIndicator:{y:-14},
  })
  for (const [index,key] of ['bar1','bar2'].entries()) {
    token._drawBar(index, token.bars[key], token.document[key])
    assert.equal(token.bars[key].y, -18)
  }
  token._applyRenderFlags({refreshSize:true})
  assert.equal(token.nameplate.y,71)
  assert.equal(token.tooltip.y,-20)
  token.bars.visible = false
  token._applyRenderFlags({refreshState:true})
  assert.equal(token.tooltip.y,-2)
  assert.equal(token.levelIndicator.y,-14)
  token.document.bar1.max = 0
  token._drawBar(1, token.bars.bar2, token.document.bar2)
  assert.equal(token.bars.bar2.y,-13)
})
