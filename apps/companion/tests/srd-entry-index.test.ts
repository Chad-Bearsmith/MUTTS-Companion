import assert from 'node:assert/strict'
import test from 'node:test'
import { chapterSections } from '@mutts/data/rulebook'
import { exampleEntry, indexRulebook, searchRulebook } from '../src/app/srd-entry-index.ts'

test('authored example labels and the original bold-list notation share a destination', () => {
  const expected = { title: 'Fire Bolt', id: 'actions-example-fire-bolt' }
  assert.deepEqual(exampleEntry('actions', '**• 60 Fire Bolt [Action] – [Attack] [Fire]**'), expected)
  assert.deepEqual(exampleEntry('actions', '> • **60 Fire Bolt** [Action] – [Attack] [Fire]'), expected)
  const used = new Set<string>()
  assert.deepEqual(exampleEntry('actions', '• **60 Fire Bolt** [Action]', used), expected)
  assert.deepEqual(exampleEntry('actions', '• **70 Fire Bolt** [Action]', used), { ...expected, id: expected.id + '-2' })
  assert.equal(exampleEntry('actions', '• Apply [Fire] to this target.'), undefined)
})

test('an exact heading or example outranks prose and nested descriptions lead to their own entry', () => {
  const chapter = { id: 'skills', title: 'Skills', parent: null, body: '# Skills\n\nA wolf can Bite.\n\n## Actions:\n\nLook up Fire Bolt here.\n\n• **60 Fire Bolt** [Action]\n\n> Blast a target with [Fire](tag:damage.fire).\n\n> • **25 Bite** [Action]\n\n> Attack with fangs.' }
  const records = indexRulebook([{ ...chapter, sections: chapterSections(chapter) }])
  assert.equal(searchRulebook(records, 'bite')[0].id, 'actions-example-bite')
  assert.equal(searchRulebook(records, 'fangs')[0].id, 'actions-example-bite')
  assert.equal(searchRulebook(records, 'Fire Bolt')[0].id, 'actions-example-fire-bolt')
  assert.equal(searchRulebook(records, 'actions')[0].id, 'actions')
  assert.deepEqual(searchRulebook(records, 'damage.fire'), [])
  assert.ok(searchRulebook(records, 'Fire Bolt')[0].excerpt.includes('[Fire]'))
})
