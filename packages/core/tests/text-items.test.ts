import assert from 'node:assert/strict'
import { test } from 'node:test'
import { copyEntries, isSkillEntry } from '../src/library/item-exchange.ts'
import { parseTextItems } from '../src/library/text-items.ts'

const next = () => crypto.randomUUID()
const action = 'Ember Lance [E Rank] [Action] – [Attack] [Fire] [1]'
const flaw = 'Frayed Nerves [Flaw] – [10 When Failure] – Magnitude 1 [Misfortune Stamina]'

test('Creating Skills · base totals, explicit investments and printed adjustments are distinct', () => {
  const { rows, errors } = parseTextItems(['\uFEFF• 65 ' + action, '95 BP ' + action, '75 BP ' + action, '65(80) ' + action,
    'Beacon [Passive] – Magnitude 10 [Boost Stamina]', '260 FP Frayed Nerves [Flaw] – [10 When Failure] [Blind]'].join('\r\n'), next)
  assert.deepEqual(errors, [])
  const copy = copyEntries(rows.map(r => r.entry), next)
  assert.deepEqual(copy.skills.map(s => s.buildPoints), [95,95,75,95,70])
  assert.equal(copy.skills[0].name, 'Ember Lance [E Rank]')
  assert.match(rows[3].notes.join(' '), /base total of 65/)
  assert.equal(copy.flaws[0].flawPoints, 260)
})

test('Creating Flaws · distinguish Flaw-specific and Universal X before pricing a nested Flaw', () => {
  const text = ['50 Partner [Independent]', 'Description: Scouts ahead.', '\t65 ' + action, '\tTwo sparks.', '\t' + flaw, '65 ' + action, flaw].join('\n')
  const preview = parseTextItems(text, next, 'skills')
  assert.equal(preview.rows.length, 2)
  assert.match(preview.notice, /1 Flaw/)
  const [choice] = preview.rows[0].choices
  assert.equal(choice.selected, '')
  assert.equal(choice.options.length, 2)
  for (const [id, fp] of [['flaw-bane.misfortune-x', 260], ['bane.misfortune-x-universal-or-category', 265]] as const) {
    const { rows, errors } = parseTextItems(text, next, 'skills', { [choice.key]:id })
    assert.deepEqual(errors, [])
    const [parent] = copyEntries([rows[0].entry], next).skills
    assert.equal(parent.function, 'Independent')
    assert.equal(parent.description, 'Scouts ahead.')
    assert.equal(parent.entity?.skills[0].description, 'Two sparks.')
    assert.equal(parent.entity?.skills[0].buildPoints, 95)
    assert.equal(parent.entity?.flaws[0].flawPoints, fp)
    assert.equal(parent.entity?.flaws[0].bane?.reference?.definitionId, id)
  }
  const flaws = parseTextItems(text, next, 'flaws')
  assert.equal(flaws.rows.length, 1)
  assert.equal(flaws.rows[0].choices[0].selected, '')
})

test('TXT import flags incomplete entries and invalid nesting, preserves manual Tags and resets approvals', () => {
  for (const source of ['', '50 Health', '-10 BP Ember [Action]', '50 Pet [Independent]\n  40 Pup [Independent]', '65 ' + action + '\nMissing [Reaction]']) {
    assert.ok(parseTextItems(source, next).errors.length)
  }
  const { rows } = parseTextItems('65 Spark [Action] [Bespoke]\n70 Ready [Action] [Cooldown 1]', next)
  assert.equal(rows[0].entry.tags[0].category, null)
  assert.ok(rows[0].notes.length)
  assert.ok(isSkillEntry(rows[1].entry))
  assert.equal(rows[1].entry.tags[0].creditConfirmed, undefined)
})
