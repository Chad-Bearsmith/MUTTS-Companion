import test from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { EncounterStorage, privatePart, stageEncounter } from './storage.js'
import { encounterParts, differences, applyUpdate } from '../../apps/companion/src/shared/parts.ts'

function database() {
  const db = new DatabaseSync(':memory:')
  const sql = {exec(statement, ...args) {
    const rows = db.prepare(statement).all(...args)
    return Object.assign(rows, {toArray:() => rows, one:() => rows[0]})
  }}
  return {sql, transactionSync(f) {
    db.exec('BEGIN')
    try { const value = f(); db.exec('COMMIT'); return value }
    catch (error) { db.exec('ROLLBACK'); throw error }
  }}
}

test('migrate an existing room once and write only changed combat sections', () => {
  const db = database()
  const actor = {id:'a', revision:1, targets:{}, sheet:{art:'P'.repeat(200001)},
    play:{root:{damage:0}, independent:[{id:'child',state:{damage:1}}]}}
  const original = {actors:[actor], turn:null, round:1, revision:19, gmKey:'private', owners:{a:'player'}, numbers:{}}
  const sql = db.sql
  sql.exec('CREATE TABLE parts(n INTEGER PRIMARY KEY, body TEXT)')
  sql.exec('CREATE TABLE version(rev INTEGER)')
  const text = JSON.stringify(original)
  sql.exec('INSERT INTO parts VALUES(0,?),(100000,?)',text.slice(0,100000),text.slice(100000))
  sql.exec('INSERT INTO version VALUES(19)')
  const records = new EncounterStorage(db)
  assert.deepEqual(records.load(), original)
  assert.deepEqual(new EncounterStorage(db).load(),original)
  assert.equal(records.lastChange(), null)
  sql.exec('CREATE TABLE writes(name TEXT)')
  for (const [op, row] of [['INSERT','NEW'],['UPDATE','NEW'],['DELETE','OLD']]) {
    sql.exec('CREATE TRIGGER watch' + op + ' AFTER ' + op + ' ON sections BEGIN INSERT INTO writes VALUES(' + row + '.name); END')
  }
  const touched = () => sql.exec('SELECT name FROM writes').map(r => r.name).sort()
  const turn = {...original, turn:'a',revision:20}
  records.commit(differences(encounterParts(original),encounterParts(turn)),400)
  assert.deepEqual(touched(),['turn'])
  assert.equal(records.lastChange(),400)
  sql.exec('DELETE FROM writes')
  const next = structuredClone(turn)
  next.revision++
  next.actors[0].revision++
  next.actors[0].play.independent[0].state.damage++
  const change = differences(encounterParts(turn),encounterParts(next))
  records.commit(change,600)
  assert.deepEqual(touched(),['a/child','a/info','turn'])
  const {gmKey, numbers, owners, ...publicTurn} = turn
  const view = applyUpdate({...publicTurn,gm:false,owned:['a']}, {...change, revision:21})
  assert.deepEqual(view.actors,next.actors)
  assert.deepEqual(view.owned,['a'])
  assert.ok(!JSON.stringify(change).includes('private'))
  assert.deepEqual(new EncounterStorage(db).load(),next)
  assert.throws(() => records.commit({remove:['private'],put:[['bad','x'.repeat(6*1024*1024)]]},700), /storage is full/)
  assert.deepEqual(new EncounterStorage(db).load(),next)
  assert.deepEqual(privatePart(next),{gmKey,owners,numbers})
  records.clear()
  assert.equal(new EncounterStorage(db).load(),null)
})

test('unknown codes leave no tables and a hosted instance survives hibernation', () => {
  const db = database()
  const records = new EncounterStorage(db)
  assert.equal(records.load(),null)
  assert.deepEqual([...db.sql.exec("SELECT name FROM sqlite_master WHERE type='table'")],[])
  const room = {actors:[], turn:null, round:1, revision:1, gmKey:'seat', owners:{}, numbers:{}, instance:'first'}
  const sections = encounterParts(room)
  sections.set('private', privatePart(room))
  records.commit({put:[...sections],remove:[]},1000)
  assert.deepEqual(new EncounterStorage(db).load(),room)
})

test('host Character sources survive storage without entering public roster changes', () => {
  const records = new EncounterStorage(database())
  const room = {actors:[{id:'copy', targets:{}}], turn:null, round:1, revision:2,
    gmKey:'seat', owners:{copy:'seat'}, numbers:{}, hostCharacters:{copy:'local-sheet'},departed:[{id:'guest',source:'local-sheet-2',owner:'seat',revision:7}]}
  const sections = encounterParts(room)
  assert.ok(!JSON.stringify([...sections]).includes('local-sheet'))
  sections.set('private', privatePart(room))
  records.commit({put:[...sections],remove:[]},1000)
  assert.deepEqual(records.load(),room)
})

test('Returning Characters wait only for their own saved progress, including after hibernation',()=>{
  const db=database(),storage=new EncounterStorage(db)
  const record={id:'return1',sourceId:'Ada',play:{root:{damage:1}}}
  storage.enqueue([{instance:'a',seat:'host',record}],100)
  const next=new EncounterStorage(db)
  assert.equal(next.pendingSheet('a','host','Ada',101),true)
  assert.equal(next.pendingSheet('a','host','Bob',101),false)
  assert.equal(next.pendingSheet('b','host','Ada',101),false)
  assert.equal(next.pendingSheet('a','guest','Ada',101),false)
  next.pickup('a','host','return1',102)
  assert.equal(next.pendingSheet('a','host','Ada',103),false)
})

test('combat returns are private to a seat and instance until acknowledged or expired', () => {
  const db = database()
  const records = new EncounterStorage(db)
  const record = {id:'a', sheet:{art:'X'.repeat(300001)}}
  records.enqueue([{instance:'first',seat:'owner',record}],100)
  const resumed = new EncounterStorage(db)
  assert.deepEqual(resumed.pickup('second','owner',null,101),[])
  assert.deepEqual(resumed.pickup('first','visitor',null,101),[])
  resumed.pickup('first','visitor','a',101)
  assert.deepEqual(resumed.pickup('first','owner',null,101),[record])
  resumed.pickup('first','owner','a',102)
  assert.deepEqual(resumed.pickup('first','owner',null,103),[])
  resumed.enqueue([{instance:'second',seat:'owner',record}],200)
  const due = 200 + 7 * 86400000
  assert.equal(resumed.expire(due-1),due)
  assert.deepEqual(resumed.pickup('second','owner',null,due),[])
  assert.equal(resumed.expire(due),null)
})

test('an empty roster keeps pending delays private across Worker hibernation until the next join',()=>{
  const db=database()
  const records=new EncounterStorage(db)
  const waitingDelays=[{key:'pending',kind:'skill',counted:3,left:1},{key:'scheduled',kind:'effect',counted:3,left:1}]
  const room={actors:[],turn:null,round:4,revision:8,gmKey:'host',owners:{},numbers:{},waitingDelays}
  const sections=encounterParts(room)
  assert.ok(!JSON.stringify([...sections]).includes('pending'))
  sections.set('private',privatePart(room))
  records.commit({put:[...sections],remove:[]},1000)
  assert.deepEqual(new EncounterStorage(db).load(),room)
  delete room.waitingDelays
  records.commit({put:[['private',privatePart(room)]],remove:[]},1001)
  assert.deepEqual(new EncounterStorage(db).load(),room)
})

test('A rejected GM decision preserves the pending die and Autonomous grant for retry', () => {
  const db=database(), records=new EncounterStorage(db)
  const review={gmRoll:{command:{entry:{raw:22}}}, autonomousDue:[{id:'pet',ap:2}], autonomousGranted:[], automatic:[]}
  const actor={id:'a',revision:1,targets:{},review}
  const room={actors:[actor],round:3,revision:1,turn:'a',gmKey:'gm',owners:{a:'player'},numbers:{}}
  records.commit({put:[...encounterParts(room),['private',privatePart(room)]],remove:[]},1)
  const before=structuredClone(room)
  function save(tooLarge) {
    const staged=stageEncounter(room)
    const next=staged.actors[0].review
    assert.equal(next.gmRoll.command.entry.raw,22)
    delete next.gmRoll
    next.autonomousGranted.push(next.autonomousDue.shift().id)
    next.automatic.push('Autonomous · +2 AP')
    if(tooLarge)staged.actors[0].sheet={art:'P'.repeat(5*1024*1024)}
    staged.revision++
    records.commit(differences(encounterParts(room),encounterParts(staged)),2)
    return staged
  }
  assert.throws(()=>save(true),/storage is full/)
  assert.deepEqual(room,before)
  assert.deepEqual(new EncounterStorage(db).load(),before)
  const saved=save(false)
  assert.deepEqual(new EncounterStorage(db).load(),saved)
  assert.deepEqual(saved.actors[0].review.autonomousGranted,['pet'])
})
