import assert from 'node:assert/strict'
import test from 'node:test'
import { effectDisclosures } from '../src/effect-disclosures.js'

test('condition disclosure choices survive reopening and stay local to the world, user and sheet', () => {
  const stored = new Map()
  const storage = { getItem: key => stored.get(key), setItem: (key,val) => stored.set(key,val), removeItem: key => stored.delete(key) }
  const prefs = (world='world', user='gm', sheet='Actor.a') => effectDisclosures(world,user,sheet,storage)
  const pair = [{id:'first'}, {id:'second'}]
  const other = [{id:'third'}]
  assert.equal(prefs().isOpen(pair), false)
  const firstView = prefs(), secondView = prefs()
  firstView.setOpen(pair,true)
  secondView.setOpen(other,true)
  assert.equal(prefs().isOpen([pair[1]]), true)
  assert.equal(prefs('other').isOpen(pair), false)
  assert.equal(prefs('world','player').isOpen(pair), false)
  assert.equal(prefs('world','gm','Actor.a.Item.b').isOpen(pair), false)
  prefs().setOpen(pair,false)
  assert.equal(prefs().isOpen(pair), false)
  assert.equal(prefs().isOpen(other), true)
})
