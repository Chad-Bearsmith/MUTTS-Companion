import assert from 'node:assert/strict'
import { test } from 'node:test'
import { parseTextSheets, textSheetRecord } from '../src/library/text-sheets.ts'

test('ranked TXT keeps printed base totals, named Z Tags, ranges and nested bindings', () => {
  const { sheets, preamble } = parseTextSheets([
    '\uFEFFSurveyor [E Rank] – Robin', '• 50(60) Stamina', '------',
    '• 70 Trail Sign [E Rank] [Action] – [Attack] [0] [Cumulative Beacon Boon] [1 Charge]',
    '• Illuminate [E Rank] [Passive] – Magnitude 10 [Boost Stamina] [Beacon Boon]',
    '• Exposed [F Rank] [Flaw] [Over 50% Wounded] – Magnitude 0 [Glare Bane]',
    '------------------------------', 'Scout [F Rank]', '• 30 Health',
  ].join('\r\n'))
  assert.deepEqual(preamble, [])
  assert.deepEqual(sheets.map(s => s.name), ['Robin [E Rank]', 'Scout [F Rank]'])
  const draft = sheets[0]
  assert.deepEqual(draft.notes, [])
  for (const type of ['enemy', 'character'] as const) {
    const { sheet, play } = textSheetRecord(draft, type)
    assert.equal(sheet.sheetType, type === 'enemy' ? 'enemy' : undefined)
    assert.equal(sheet.description, 'Surveyor [E Rank] – Robin')
    assert.deepEqual(sheet.stamina, { buildPoints: null, total: 50 })
    const [action, passive] = sheet.skills
    assert.equal(action.function, 'Action')
    assert.equal(action.name, 'Trail Sign [E Rank]')
    assert.equal(action.description, '')
    assert.equal(passive.name, 'Illuminate [E Rank]')
    assert.equal(action.total, 70)
    assert.equal(action.buildPoints, null)
    assert.deepEqual(action.tags.map(t => t.reference?.definitionId), ['effect.attack', 'range.same-zone', 'boon.cumulative-x', 'restriction.charges'])
    assert.equal(action.tags[2].nestedTag?.reference?.definitionId, 'boon.z-boon')
    assert.deepEqual(passive.tags[1].variables, [{ name: 'Z', value: 'Beacon' }])
    assert.equal(play.root.effects.find(e => e.name === 'Beacon')?.baseline, 10)
    const flaw = sheet.flaws[0]
    assert.equal(flaw.name, 'Exposed [F Rank]')
    assert.equal(flaw.magnitude, 0)
    assert.equal(flaw.flawPoints, null)
    assert.equal(flaw.bane?.reference?.definitionId, 'bane.z-bane')
    assert.deepEqual(flaw.bane?.variables, [{ name: 'Z', value: 'Glare' }])
    assert.deepEqual(flaw.tags[0].variables, [{ name: 'N', value: '5' }])
  }
})

test('unmatched lines, unclassified Tags and printed discrepancies survive review and import', () => {
  const { sheets } = parseTextSheets('Watcher [F Rank]\n• 40(47) Health\n• 35 Listen [Reaction] – [Bespoke Timing]\nField note about the encounter.')
  const draft = sheets[0]
  assert.equal(draft.notes.length, 3)
  assert.match(draft.sheet.description, /Field note about the encounter/)
  assert.match(draft.sheet.description, /40\(47\).*calculates 40/)
  assert.equal(draft.sheet.skills[0].tags[0].label, 'Bespoke Timing')
  assert.equal(textSheetRecord(draft, 'character').play.root.effects.length, 0)
})

test('an unrecognized named condition binds Z in its condition slot or by its declared kind', () => {
  const { sheets: [draft] } = parseTextSheets([
    'Channeler [E Rank]', '• Reservoir [Passive] – Magnitude 2 [Moonwater Boon]',
    '• Ripple [Passive] – Magnitude 3 [Silver Tide]', '• 35 Pour [Action] – [Moonwater]',
    '• Chill [Flaw] – Magnitude 0 [Cold Echo]',
  ].join('\n'))
  assert.deepEqual(draft.sheet.skills.map(skill => skill.tags[0].reference?.definitionId), Array(3).fill('boon.z-boon'))
  assert.deepEqual(draft.sheet.flaws[0].bane?.variables, [{ name: 'Z', value: 'Cold Echo' }])
})
