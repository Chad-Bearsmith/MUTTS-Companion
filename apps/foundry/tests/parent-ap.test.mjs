import assert from 'node:assert/strict'
import { test } from 'node:test'
import { newActor } from '../src/exchange.ts'
import { gameplayBackup } from '../src/play.js'
import { parentAPMeter } from '../src/sheet-model.js'

test('committed Parent AP changes refresh every open dependent card and preserve Independent-only views', async t => {
  const previous = globalThis.foundry
  t.after(() => {globalThis.foundry = previous})
  const instances = new Map()
  globalThis.foundry = {applications:{instances, sheets:{ItemSheetV2:class {}}}}
  const {MuttsItemSheet} = await import('../src/item-sheet.js')
  const actor = {...newActor('character','Courier'), uuid:'Actor.courier'}
  const priorGame=globalThis.game
  t.after(()=>{globalThis.game=priorGame})
  globalThis.game={combat:{started:true,round:2,combatants:[{actor}]}}
  const signature = () => parentAPMeter(actor, gameplayBackup(actor).characters[0]).signature
  const add = (name, parent, hasCard = true) => {
    const app = Object.create(MuttsItemSheet.prototype)
    const card = {dataset:{parentApMeter:signature()}}
    Object.assign(app,{document:{actor:parent}, rendered:true, updates:0,
      element:{querySelector:()=>hasCard ? card : null},
      render(){this.updates++;card.dataset.parentApMeter=signature()}})
    instances.set(name,app)
    return app
  }
  const first = add('Autonomous',actor), second = add('Independent',actor)
  const other = add('Other Parent',{uuid:'Actor.other'})
  const selfDirected = add('Self-Directed',actor,false)
  const data = JSON.parse(actor.system.portable)
  data.play.root.ap = 4
  actor.system.portable = JSON.stringify(data)
  MuttsItemSheet.refreshParent(actor,{system:{portable:actor.system.portable}})
  MuttsItemSheet.refreshParent(actor,{system:{portable:actor.system.portable}})
  assert.deepEqual([first,second,other,selfDirected].map(app=>app.updates),[1,1,0,0])
})
