import assert from 'node:assert/strict'
import test from 'node:test'
import { displayEffectGroups } from '../src/effect-panel.js'
import { conditionGroups } from '../src/play.js'
import { rollProfile } from '../src/chat-card.js'
import { alphabetical, tagLabels } from '../src/skill-tags.js'

test('Skill names use natural order with blank drafts last, preserving document order', () => {
  const entries = ['Survey 10', '', 'survey 2', 'Assist'].map(name => ({ name }))
  assert.deepEqual(alphabetical(entries).map(e => e.name), ['Assist', 'survey 2', 'Survey 10', ''])
  assert.equal(entries[0].name, 'Survey 10')
})

test('Tags follow Function categories, displayed bindings and printed Range labels', () => {
  const tag = (category, label, variables = []) => ({ category, label, variables })
  const entry = { function: 'Reaction', tags: [
    tag('Range', '0'), tag('Restriction', 'Range Finder'), tag('Opposition', 'Defend'),
    tag('Trigger', 'On X', [{name:'X', value:'Strike'}]), tag('Trigger', '[On Attack]'),
    tag('Expertise', 'Specialty'), tag(null, 'Custom'),
  ] }
  const original = globalThis.structuredClone(entry)
  assert.deepEqual(tagLabels(entry), ['[On Attack]', 'On Strike', 'Defend', 'Range Finder', '0', 'Specialty', 'Custom'])
  const profile = rollProfile(entry, {improvement:[]})
  assert.deepEqual(profile.displayTags, tagLabels(entry))
  assert.equal(profile.tags[0], 'Range 0')
  assert.deepEqual(entry, original)
})

test('Effects and sidebar sort condition and source names without reordering stored effects', () => {
  const effect = (kind, name, source, current) => ({kind, name, source, current, active:true})
  const effects = [effect('Boon','Shield','Skill',2), effect('Bane','Slow','Trap 10',2),
    effect('Bane','Fatigue','Flaw',1), effect('Bane','Slow','trap 2',3), effect('Boon','Alert','Training',0)]
  const original = globalThis.structuredClone(effects)
  const groups = displayEffectGroups(effects)
  assert.deepEqual(groups.map(g => g.name), ['Fatigue','Slow','Alert','Shield'])
  assert.deepEqual(groups[1].sources.map(e => e.source), ['trap 2','Trap 10'])
  assert.equal(groups[1].value, 4)
  assert.equal(groups[1].first, effects[1])
  const active = conditionGroups(effects)
  assert.deepEqual(active.map(g => g.name), ['Fatigue','Slow','Shield'])
  assert.equal(active[1].source, 'trap 2 · Trap 10')
  assert.deepEqual(effects, original)
})

test('Sidebar links find the exact full group even when its first source is inactive',()=>{
  const source=(id,variable,active)=>({id,variable,active,kind:'Boon',name:'Boost X',source:'Training',current:3})
  const effects=[source('off','Health',false),source('stamina','Stamina',true),source('on','Health',true)]
  const cards=displayEffectGroups(effects)
  const rail=conditionGroups(effects)
  const link=rail.find(row=>row.name==='Boost Health')
  assert.equal(link.sourceId,'on')
  assert.equal(cards.find(g=>g.sources.some(s=>s.id===link.sourceId)).first.id,'off')
})
