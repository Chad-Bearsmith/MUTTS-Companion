import assert from 'node:assert/strict'
import test from 'node:test'
import { improvementCard } from '../src/cleanup.js'

const actor={name:'A & B'}
const first={label:'Health',before:99,target:99,price:2,activities:1,bp:3,outcome:'Critical Success',die:44}

test('Extended Downtime keeps repeated Skills in order and totals the actual costs across BP tiers',()=>{
  const second={...first,before:102,target:102,price:10,activities:2,bp:2,outcome:'Success',die:23}
  const html=improvementCard(actor,[first,second])
  assert.match(html,/Extended Downtime.*Skill Improvement.*A &amp; B/)
  assert.equal(html.match(/<details class="mc-action mc-applied">/g).length,2)
  assert.match(html,/Health.*✓ Applied · \+3 BP.*D100 44 · Target 99 · BP 99 → 102.*Health.*✓ Applied · \+2 BP.*BP 102 → 104/)
  assert.match(html,/12¤ paid · 3 activities · Session marks unchanged/)
  assert.doesNotMatch(html,/marks cleared/)
})

test('End Session keeps its own payment, skips and mark cleanup in the shared card layout',()=>{
  const html=improvementCard(actor,[{...first,label:'<Guard>',activities:undefined}],{
    cost:2,wealth:10,plan:[{label:'Track',skip:'No Improvement'}]})
  assert.match(html,/End Session.*Training · 2¤ spent · Wealth 10 → 8/)
  assert.match(html,/&lt;Guard&gt;.*✓ Applied · \+3 BP.*Track · No Improvement.*Improvement marks cleared/)
  assert.doesNotMatch(html,/mc-training|marks unchanged/)
  assert.match(improvementCard(actor,[],{}),/No Improvement rolls/)
})
