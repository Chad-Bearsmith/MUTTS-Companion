import assert from 'node:assert/strict'
import test from 'node:test'
import { rollProfile } from '../src/chat-card.js'
import { cleanupDialog } from '../src/cleanup.js'
import { setImprovement } from '../src/play.js'
import { improvementPlan, sessionScopes } from '../src/progression.js'
import { markCritical } from '../src/roll.js'

// Enemy progression follows the owner-confirmed exception to Skill Improvement.
test('Enemy and Enemy-owned Independent rolls never mark Improvement', async () => {
  const enemy = { type:'enemy', isOwner:true }
  for (const doc of [enemy, { actor:enemy, type:'skill', isOwner:true }]) {
    const snapshot = { ...rollProfile({id:'stamina'}, {improvement:[]}, enemy.type), critical:true }
    assert.equal(snapshot.improvement, null)
    await markCritical(doc, snapshot)
    await setImprovement(doc, {id:'stamina'}, 'pending')
  }
  assert.equal(rollProfile({id:'stamina'}, {improvement:[]}).improvement, 'Unmarked')
})

test('legacy Enemy marks cannot award BP to the Enemy or its Independent Skills', () => {
  const marked = id => ({improvement:[{skillId:id, status:'pending', name:id}]})
  const sheet = {sheetType:'enemy', skills:[{id:'scout', entity:{skills:[{id:'dash'}]}}]}
  const play = {root:marked('stamina'), independent:[{id:'scout', state:marked('dash')}]}
  assert.deepEqual(improvementPlan(sheet, play, sessionScopes(sheet, play)), [])
  assert.equal(cleanupDialog({type:'enemy', isOwner:true}, true), undefined)
})
