import assert from 'node:assert/strict'
import {test} from 'node:test'
import {activeTurn,awardKey,cleanupParticipants,rememberDefeatedParticipants,registerTurns,requireTurn} from '../src/turns.js'
import {registerInitiative} from '../src/initiative.js'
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

test('End Scene/Combat routes each cleanup owner once, including Defeated and Independent tokens', t => {
  const gm = {id:'gm', active:true, isGM:true}, player = {id:'player', active:true}
  const users = [gm, player, {id:'offline', active:false}]
  users.activeGM = gm
  const game = {users, user:player}
  const actor = (uuid, type, owner) => ({
    uuid, type, get isOwner() { return game.user.isGM || game.user.id === owner },
    testUserPermission: u => u.id === owner,
  })
  const scout = actor('Actor.scout', 'character', 'player')
  const offline = actor('Actor.absent', 'character', 'offline')
  const sentry = actor('Actor.sentry', 'enemy', 'player')
  const previous = globalThis.game, resolve = globalThis.fromUuidSync
  t.after(() => { globalThis.game = previous; globalThis.fromUuidSync = resolve })
  globalThis.game = game
  globalThis.fromUuidSync = () => ({actor:scout})
  const independent = {token:{getFlag:()=>'Actor.scout.Item.partner'}}
  const combat = {combatants:[independent, {actor:scout,isDefeated:true}, {actor:offline}, {actor:sentry}, {}]}
  assert.deepEqual(cleanupParticipants(combat), [scout])
  assert.deepEqual(cleanupParticipants({combatants:[independent]}), [scout])
  game.user = gm
  assert.deepEqual(cleanupParticipants(combat), [offline, sentry])
  const removed=actor('Scene.a.Token.b.Actor.enemy','enemy','gm')
  const inherited=actor('Scene.a.Token.c.Actor.enemy','enemy','gm')
  removed.getFlag=inherited.getFlag=()=>({combats:['fight'],recipient:removed.uuid})
  assert.deepEqual(cleanupParticipants({id:'fight',combatants:[],scene:{tokens:[{actor:removed},{actor:inherited}]}}),[removed])
  game.user = {id:'observer'}
  assert.deepEqual(cleanupParticipants(combat), [])
})

test('Damage & Defeat · removed participants belong to their encounter and cleanup owner', async t => {
  const gm = {id:'gm', isGM:true}
  const player = {id:'player', active:true}
  const users = [gm, player]
  users.activeGM = gm
  const previous = globalThis.game, resolve = globalThis.fromUuidSync
  t.after(() => { globalThis.game = previous; globalThis.fromUuidSync = resolve })
  globalThis.game = {users, user:player}
  const character = {uuid:'Actor.scout', documentName:'Actor', type:'character', isOwner:true,
    testUserPermission:u => u === player}
  const synthetic = {...character, uuid:'Scene.a.Token.b.Actor.guard', type:'enemy'}
  const independent = {uuid:'Actor.scout.Item.partner', actor:character,
    system:{portable:JSON.stringify({session:{state:{defeated:true}}})}}
  const docs = new Map([character, synthetic, independent].map(doc => [doc.uuid, doc]))
  globalThis.fromUuidSync = uuid => docs.get(uuid)
  const roster = {}
  const combat = {started:true, combatants:[], getFlag:() => roster,
    update: changes => {
      for (const [path, uuid] of Object.entries(changes)) roster[path.split('.').pop()] = uuid
    }}
  const members = [
    {id:'native', actor:synthetic, isDefeated:true},
    {id:'skill', token:{getFlag:() => independent.uuid}},
    {id:'voluntary', actor:character},
  ]
  await rememberDefeatedParticipants({...combat, started:false}, members)
  assert.deepEqual(roster, {})
  await rememberDefeatedParticipants(combat, members)
  assert.deepEqual(roster, {native:synthetic.uuid, skill:character.uuid})
  combat.combatants = [{actor:character}]
  assert.deepEqual(cleanupParticipants(combat), [character])
  globalThis.game.user = gm
  assert.deepEqual(cleanupParticipants(combat), [synthetic])
  assert.deepEqual(cleanupParticipants({...combat, getFlag:() => ({})}), [])
  docs.delete(synthetic.uuid)
  assert.deepEqual(cleanupParticipants(combat), [])
})

test('Defeated participant flags are written by a GM after a player removes a combatant',async t=>{
  const saved={game:globalThis.game,Hooks:globalThis.Hooks,CONFIG:globalThis.CONFIG,fromUuidSync:globalThis.fromUuidSync}
  t.after(()=>Object.assign(globalThis,saved))
  const gm={id:'gm',isGM:true,isActiveGM:true}, player={id:'player'}, game={actors:[],scenes:[],user:player,users:new Map([['gm',gm],['player',player]])}
  const hooks={},writes=[],closed=[]
  const previous={document:globalThis.document,requestAnimationFrame:globalThis.requestAnimationFrame}
  t.after(()=>Object.assign(globalThis,previous))
  globalThis.requestAnimationFrame=()=>1
  globalThis.document={querySelectorAll:()=>[{dataset:{prompt:'start'},close:()=>closed.push('start')}]}
  game.messages=new Map([['start',{getFlag:(_,key)=>key==='turnPrompt'?{combat:'test',combatant:'guard',actor:'Actor.guard'}:undefined}]])
  game.combats=new Map([['test',{started:true,combatants:new Map()}]])
  // The same Controlled By scan runs at turn start. An Environmental Zone
  // on the Scene has no portable character sheet and must not abort the scan.
  const zone={uuid:'Actor.heat',type:'environment',system:{},items:[],effects:[]}
  const scene={tokens:[{actor:zone,getFlag:()=>undefined}]}
  const combat={started:true,scene,combatants:[],update:changes=>writes.push([game.user.id,changes])}
  const actor={uuid:'Actor.guard'}
  const member={parent:combat,id:'guard',isDefeated:true,actor}
  const CONFIG={Combat:{documentClass:class {}},Combatant:{documentClass:class {static _preDeleteOperation(){}}}}
  Object.assign(globalThis,{game,Hooks:{on:(key,fn)=>{
    const previous=hooks[key]
    hooks[key]=async(...args)=>{await previous?.(...args);await fn(...args)}
  }},CONFIG,fromUuidSync:()=>actor})
  registerInitiative()
  registerTurns()
  const before=user=>CONFIG.Combatant.documentClass._preDeleteOperation([member],{parent:combat},user)
  await before(player)
  await hooks.deleteCombatant(member,{},player.id)
  assert.deepEqual(closed,['start'])
  assert.deepEqual(writes,[])
  game.user=gm
  await hooks.deleteCombatant(member,{},player.id)
  assert.deepEqual(writes,[['gm',{'flags.mutts.defeatedParticipants.guard':actor.uuid}]])
  // GM-initiated removals retain the pre-delete snapshot without a duplicate post-delete write.
  await before(gm)
  await hooks.deleteCombatant(member,{},gm.id)
  assert.equal(writes.length,2)
})
