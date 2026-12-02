import assert from 'node:assert/strict'
import test from 'node:test'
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
