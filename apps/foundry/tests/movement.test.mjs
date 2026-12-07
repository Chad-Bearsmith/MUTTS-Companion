import test from 'node:test'
import assert from 'node:assert/strict'
import {moveTo,zone} from '../src/movement.js'
import {recipientValue} from '../src/recipient-values.js'

// SRD Combat Zones, [Move To], and Immobile. Movement may proceed in either direction.
test('Move To requires two declared zones and accounts for the mover’s prevented distance',()=>{
  assert.equal(zone(''),null)
  assert.equal(moveTo(0,5,0),null)
  assert.equal(moveTo(2,6,0),null)
  assert.deepEqual(moveTo('2','5',1),{attempted:3,prevented:1,moved:2,end:4})
  assert.deepEqual(moveTo(5,2,2),{attempted:3,prevented:2,moved:1,end:4})
  assert.deepEqual(moveTo(1,3,8),{attempted:2,prevented:2,moved:0,end:1})
  assert.deepEqual(moveTo(4,4,2),{attempted:0,prevented:0,moved:0,end:4})
})

test('A recipient inherits shared FDoS and retains a signed individual offset',()=>{
  assert.equal(recipientValue(15,0),15)
  assert.equal(recipientValue(10,3),13)
  assert.equal(recipientValue(15,3),18)
  assert.equal(recipientValue(2,-4),0)
  assert.equal(recipientValue(10,-4),6)
})
