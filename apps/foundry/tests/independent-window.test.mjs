import assert from 'node:assert/strict'
import test from 'node:test'
import { editorWindow, independentPosition } from '../src/sheet-shell.js'

test('Skill and Flaw editors fit short screens and respect explicit sizes', () => {
  Object.assign(globalThis,{innerWidth:1280,innerHeight:800})
  assert.deepEqual(editorWindow({}).position,{width:660,height:640})
  assert.deepEqual(editorWindow({position:{height:700}}).position,{width:660,height:700})
  Object.assign(globalThis,{innerWidth:640,innerHeight:600})
  assert.deepEqual(editorWindow({}).position,{width:640,height:564})
})

test('an Independent opens at full sheet size and remembers its editor separately', () => {
  Object.assign(globalThis,{innerWidth:1380,innerHeight:940})
  const editor=independentPosition(null,true)
  assert.deepEqual(editor,{width:660,height:640})
  const build=independentPosition({...editor,left:360,top:150},false)
  assert.deepEqual(build,{width:1100,height:850,left:140,top:45})
  const resized=independentPosition(build,true,{width:700,height:650})
  assert.deepEqual(resized,{width:700,height:650,left:340,top:145})
  assert.deepEqual(independentPosition(resized,false,build),build)
  Object.assign(globalThis,{innerWidth:960,innerHeight:720})
  assert.deepEqual(independentPosition(resized,false,build),{width:960,height:676,left:0,top:44})
})
