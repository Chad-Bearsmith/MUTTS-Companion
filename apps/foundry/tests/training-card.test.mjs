import assert from 'node:assert/strict'
import test from 'node:test'
import { improvementCard } from '../src/cleanup.js'

const actor={name:'A & B'}
const first={label:'Health',before:99,target:99,price:2,bp:3,outcome:'Critical Success',die:44}

test('End Session reports payment, skips and mark cleanup',()=>{
  const html=improvementCard(actor,[{...first,label:'<Guard>'}],{
    cost:2,wealth:10,plan:[{label:'Track',skip:'No Improvement'}]})
  assert.match(html,/End Session.*Training · 2¤ spent · Wealth 10 → 8/)
  assert.match(html,/&lt;Guard&gt;.*✓ Applied · \+3 BP.*Track · No Improvement.*Improvement marks cleared/)
  assert.doesNotMatch(html,/mc-training|marks unchanged/)
  assert.match(improvementCard(actor,[],{}),/No Improvement rolls/)
})
