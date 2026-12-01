import assert from 'node:assert/strict'
import {test} from 'node:test'
import {activeTurn,awardKey,requireTurn} from '../src/turns.js'
import {newActor} from '../src/exchange.ts'

test('Combat Rules · Deployment, granted Surprise turns, normal rounds, and stale AP reminders',t=>{
  const phases={1:{mode:'deployment'},2:{mode:'surprise',granted:['scout']},3:{mode:'normal'}}
  const latest={scout:2}
  const character={...newActor('character','Scout'),uuid:'Actor.scout',documentName:'Actor'}
  const scout={id:'scout',actor:character}
  const guard={id:'guard',actor:{...newActor('enemy','Guard'),uuid:'Actor.guard',documentName:'Actor'}}
  const combat={id:'combat',started:true,round:1,turn:0,combatant:scout,turns:[scout,guard],
    combatants:new Map([['scout',scout],['guard',guard]]),getFlag:(_,key)=>key==='roundPhases'?phases:latest}
  const original=globalThis.game
  globalThis.game={combat,combats:new Map([['combat',combat]])}
  t.after(()=>{if(original===undefined)delete globalThis.game;else globalThis.game=original})

  assert.equal(activeTurn(character),undefined)
  combat.round=2
  const start=activeTurn(character)
  assert.equal(requireTurn(start),scout)
  scout.isDefeated=true
  assert.throws(()=>requireTurn(start),/expired/)
  scout.isDefeated=false
  combat.combatant=guard
  combat.turn=1
  assert.equal(activeTurn(guard.actor),undefined)
  assert.throws(()=>requireTurn(start),/expired/)
  const end={...start,type:'end'}
  assert.equal(requireTurn(end),scout)
  combat.combatant=scout
  combat.turn=0
  assert.equal(awardKey(activeTurn(character)),awardKey(start))
  assert.throws(()=>requireTurn(end),/expired/)
  combat.round=4
  latest.scout=4
  assert.notEqual(awardKey(activeTurn(character)),awardKey(start))
  assert.throws(()=>requireTurn(end),/expired/)
  scout.token={getFlag:()=> 'Item.independent'}
  assert.equal(activeTurn(character),undefined)
})

test('A sole Surprise actor can review end effects when they open the Normal round',t=>{
  const actor={uuid:'Actor.scout'},scout={id:'scout',actor},guard={id:'guard',actor:{uuid:'Actor.guard'}}
  const phases={2:{mode:'surprise',granted:['scout']},3:{mode:'normal'}}
  const combat={id:'fight',started:true,round:3,turn:0,turns:[scout,guard],combatant:scout,
    combatants:new Map([['scout',scout],['guard',guard]]),getFlag:(_,key)=>key==='roundPhases'?phases:{scout:3}}
  scout.parent=combat
  const original=globalThis.game
  t.after(()=>{if(original===undefined)delete globalThis.game;else globalThis.game=original})
  globalThis.game={combats:new Map([['fight',combat]])}
  const end={type:'end',round:2,combat:'fight',combatant:'scout',actor:actor.uuid}
  assert.equal(requireTurn(end,true),scout)
  assert.throws(()=>requireTurn(end),/expired/)
  phases[2].granted.push('guard')
  assert.throws(()=>requireTurn(end,true),/expired/)
})
