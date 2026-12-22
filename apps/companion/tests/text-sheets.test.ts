import assert from 'node:assert/strict'
import { test } from 'node:test'
import { skillCost, flawCost, editableTagCost } from '@mutts/core/library/build-cost'
import { coreReference } from '../src/library/core.ts'
import { textTagCandidates } from '@mutts/core/library/text-tags'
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
  const chargesPrice = editableTagCost(coreReference, draft.sheet.skills[0].tags[3])
  assert.ok(chargesPrice !== null)
  const trailSignCost = 50 + chargesPrice
  assert.equal(draft.notes.length, trailSignCost < 0 ? 2 : 1)
  assert.ok(draft.notes.some(note => /Exposed.*Flaw Point/.test(note)))
  if (trailSignCost < 0) assert.ok(draft.notes.some(note => /Trail Sign.*negative Tag total requires GM approval/.test(note)))
  for (const type of ['enemy', 'character'] as const) {
    const { sheet, play } = textSheetRecord(draft, type)
    assert.equal(sheet.sheetType, type === 'enemy' ? 'enemy' : undefined)
    assert.equal(sheet.description, 'Surveyor [E Rank] – Robin')
    assert.deepEqual(sheet.stamina, { buildPoints: 50, total: null })
    const [action, passive] = sheet.skills
    assert.equal(action.function, 'Action')
    assert.equal(action.name, 'Trail Sign [E Rank]')
    assert.equal(action.description, '')
    assert.equal(passive.name, 'Illuminate [E Rank]')
    if (trailSignCost < 0) {
      assert.equal(action.total, 70)
      assert.equal(action.buildPoints, null)
      assert.ok(!action.gmApprovedNegativeCost)
    } else {
      assert.equal(action.total, null)
      assert.equal(action.buildPoints, 70 + trailSignCost)
      assert.equal(skillCost(coreReference, action).skillTotal, 70)
    }
    assert.equal(passive.buildPoints, 75)
    assert.equal(skillCost(coreReference, passive).staticMagnitude, 10)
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

test('TXT calculates a zero net Tag cost and keeps a negative cost pending GM approval', () => {
  const { sheets: [draft] } = parseTextSheets([
    'Scout [F Rank]', '• 70 Ready [Action] – [Cooldown 1]', '• 70 Wait [Action] – [Cooldown 2]',
  ].join('\n'))
  const [ready, wait] = draft.sheet.skills
  assert.equal(ready.function, 'Action')
  assert.equal(wait.function, 'Action')
  assert.equal(ready.buildPoints, 70)
  assert.equal(ready.total, null)
  assert.equal(wait.buildPoints, null)
  assert.equal(wait.total, 70)
  assert.ok(!wait.gmApprovedNegativeCost)
  assert.equal(draft.notes.length, 1)
  assert.match(draft.notes[0], /Wait.*negative Tag total requires GM approval/)
})

test('unmatched lines, unclassified Tags and printed discrepancies survive review and import', () => {
  const { sheets } = parseTextSheets('Watcher [F Rank]\n• 40(47) Health\n• 35 Listen [Reaction] – [Bespoke Timing]\nField note about the encounter.')
  const draft = sheets[0]
  assert.equal(draft.notes.length, 4)
  assert.match(draft.notes.join(" "), /Review Tag costs.*Bespoke Timing/)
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


test('TXT reconstructs the printed base, tracks actual expenditure, and keeps unresolved entries playable', () => {
  const { sheets: [{ sheet, notes }] } = parseTextSheets([
    'Scout [F Rank]', '• 90(105) Health',
    '• 70(85) Strike [Action] – [Attack] [Bludgeoning] [0]',
    '• 75 Scout [Expertise] – [Limited]',
    '• Sluggish [Flaw] – Magnitude 5 [Hinder Initiative]',
    '• 20 Unpriced [Action] – [Unknown]',
  ].join('\n'))
  assert.equal(sheet.health.buildPoints, 90)
  const [strike, expertise, unresolved] = sheet.skills
  assert.equal(strike.buildPoints, 100)
  assert.equal(expertise.buildPoints, 100)
  strike.buildPoints! += 5
  assert.equal(skillCost(coreReference, strike).skillTotal, 75)
  assert.equal(unresolved.buildPoints, null)
  assert.equal(unresolved.function === 'Action' && unresolved.total, 20)
  assert.ok(notes.some(note => note.includes('Unknown')))
  assert.ok(sheet.flaws[0].flawPoints !== null)
  assert.equal(flawCost(coreReference, sheet.flaws[0]).staticMagnitude, 5)
})

test('recognizes labeled, Markdown, and section-based sheets without naming a sheet after its Skill', () => {
  const source = ['Scout', 'Skills', '40 Track [Expertise] – [Limited]', '30 Health', '',
    '## Keeper [E Rank]', 'Health: 42', 'Stamina 35', '### Expertise Skills', 'Survey: 40 BP',
    'Name: Warden', 'Stamina = 28', 'Skills:', 'Read Tracks (Expertise) 40', 'Hide | Expertise | 36 | Limited',
    'Passive Skills:', 'Omen: Magnitude 5 [Moon Boon]', 'Flaws:', 'Marked: Magnitude 5 [Moon Bane]',
    'Notes:', 'Walks alone.']
  const { sheets } = parseTextSheets(source.join('\n'))
  assert.deepEqual(sheets.map(d => d.name), ['Scout', 'Keeper [E Rank]', 'Warden'])
  assert.equal(sheets[0].sheet.skills[0].name, 'Track')
  assert.equal(sheets[0].sheet.health.buildPoints, 30)
  assert.equal(sheets[1].sheet.health.buildPoints, 42)
  assert.equal(sheets[1].sheet.stamina.buildPoints, 35)
  assert.equal(sheets[1].sheet.skills[0].buildPoints, 40)
  assert.deepEqual(sheets[2].sheet.skills.map(s => s.name), ['Read Tracks', 'Hide', 'Omen'])
  assert.equal(sheets[2].sheet.skills[2].tags[0].reference?.definitionId, 'boon.z-boon')
  assert.equal(sheets[2].sheet.flaws[0].bane?.reference?.definitionId, 'bane.z-bane')
  assert.equal(sheets[2].sheet.description, 'Walks alone.')
})

test('reviewing source lines can rename, split, assign totals and keep prose', () => {
  const { sheets } = parseTextSheets('Name: A\nHealth: 30\nsecond record?!\nHP thirty\nrare weather', {
    0: { role: 'Sheet Name', value: 'Robin [E Rank]', amount: '', tags: '' },
    2: { role: 'Sheet Name', value: 'Scout', amount: '', tags: '' },
    3: { role: 'Health', value: '', amount: '30', tags: '' },
    4: { role: 'Details', value: 'rare weather', amount: '', tags: '' },
  })
  assert.deepEqual(sheets.map(d => [d.name, d.startLine, d.endLine]), [['Robin [E Rank]', 0, 2], ['Scout', 2, 5]])
  assert.equal(sheets[1].sheet.health.buildPoints, 30)
  assert.equal(sheets[1].sheet.description, 'rare weather')
})

test('a missing sheet title can be supplied without consuming its first stat', () => {
  const { sheets } = parseTextSheets('Health: 35\nStamina: 20', {
    0: { role: 'Start Sheet Before Line', value: 'Robin', amount: '', tags: '' },
  })
  assert.equal(sheets[0].name, 'Robin')
  assert.equal(sheets[0].sheet.health.buildPoints, 35)
  assert.equal(sheets[0].sheet.stamina.buildPoints, 20)
  assert.deepEqual([sheets[0].startLine, sheets[0].endLine], [0, 2])
})

test('SRD 34 · printed modifiers only bind to Functions with rolls', () => {
  for (const name of ['Boost', 'Hinder', 'Fortune', 'Misfortune']) {
    const read = (x: string) => textTagCandidates(name + ' ' + x, tag => tag.id.endsWith('-x-function'), new Map(), () => crypto.randomUUID())[0]
    for (const x of ['Action', 'Reaction', 'Expertise', 'Universal']) assert.equal(read(x)?.variables[0].value, x)
    for (const x of ['Passive', 'Independent']) assert.equal(read(x), undefined)
  }
})

test('TXT sheet preview requires a choice for ambiguous Flaw bindings before saving', () => {
  const source = 'Warwolf [E Rank]\nNerves [Flaw] [10 When Failure] – Magnitude 1 [Misfortune Stamina]'
  const [draft] = parseTextSheets(source).sheets
  assert.throws(() => textSheetRecord(draft, 'enemy'), /definition/)
  const [choice] = draft.choices
  const [resolved] = parseTextSheets(source, {}, { [choice.key]:'flaw-bane.misfortune-x' }).sheets
  assert.equal(textSheetRecord(resolved, 'enemy').sheet.flaws[0].flawPoints, 260)
})

test('TXT sheets preserve Independent builds and explicitly attributed descriptions', () => {
  const [draft] = parseTextSheets('Courier [F Rank]\n50 Scout [Independent]\n  65 Ember [Action] [Attack] [Fire] [1]\n  Description: Fine sparks.\n  Nerves [Flaw] Magnitude 1 [Blind]\n55 Dash [Action] [Move]').sheets
  const { sheet } = textSheetRecord(draft, 'character')
  assert.equal(sheet.skills.length, 2)
  assert.equal(sheet.flaws.length, 0)
  const [parent] = sheet.skills
  assert.equal(parent.function, 'Independent')
  assert.equal(parent.entity?.skills[0].description, 'Fine sparks.')
  assert.equal(parent.entity?.skills[0].buildPoints, 95)
  assert.equal(parent.entity?.flaws[0].name, 'Nerves')
})

test('TXT sheets keep bracketed names without declaring conditions or adding Tags', () => {
  const [draft] = parseTextSheets([
    'Keeper [E Rank]',
    '90 Fang of the Bog [Artifact] [E Rank] [Action] – [Attack] [Piercing] [Recurring Acid] [Transferable] [No Improvement] [0]',
    '50 Scout [Moonwater Boon] [Independent]',
    '  40(45) Watch [Relic] [Reaction] [Moonwater]',
  ].join('\n')).sheets
  const [fang, scout] = textSheetRecord(draft, 'enemy').sheet.skills
  assert.equal(fang.name, 'Fang of the Bog [Artifact] [E Rank]')
  assert.equal(skillCost(coreReference, fang).skillTotal, 90)
  assert.equal(fang.tags.length, 6)
  assert.equal(scout.name, 'Scout [Moonwater Boon]')
  assert.equal(scout.function, 'Independent')
  const watch = scout.entity!.skills[0]
  assert.equal(watch.name, 'Watch [Relic]')
  assert.equal(watch.tags.length, 1)
  assert.equal(watch.tags[0].category, null)
})
