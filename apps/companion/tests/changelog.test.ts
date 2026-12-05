import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { reviewChange, suggestedSummary } from '../../../packages/data/rule-change-summary.ts'
import { comparePublications } from '../config/changelog.ts'

const page = { id: 'rest', parent: null, title: 'Rest', body: '# Rest\n\nOne Interval.' }
const tag = { id: 'free', label: 'N Free', cost: 1 }
const condition = { id: 'fatigue', label: 'Fatigue', kind: 'Bane', ruleText: 'Original wording.' }
const baseline = { edition: 1, chapters: [page], tags: { free: tag }, conditions: { fatigue: condition } }

test('a new publication summarizes chapters, catalog edits and removals using stable IDs', () => {
  const next = { edition: 2, chapters: [{ ...page, title: 'Resting', body: '# Rest\n\nTwo Intervals.' }],
    tags: { free: { ...tag, cost: 2 } }, conditions: {} }
  const [renamed, chapter, editedTag, removedCondition] = comparePublications(baseline, next)
  assert.match(renamed.summary, /Renamed from “Rest”/)
  assert.match(chapter.summary, /Two Intervals/)
  assert.deepEqual([chapter.before, chapter.after], ['One Interval.', 'Two Intervals.'])
  assert.equal(editedTag.summary, 'Cost changed from 1 to 2.')
  assert.equal(removedCondition.id, 'fatigue')
  assert.match(removedCondition.summary, /Removed/)
})

test('formatting, page placement and order are distinguished from unchanged content', () => {
  assert.deepEqual(comparePublications(baseline, { ...baseline, edition: 2 }), [])
  const extra = { ...page, id: 'sleep', title: 'Sleep' }
  const original = { ...baseline, chapters: [page, extra] }
  const formatted = { ...page, body: '# Rest\n\n**One Interval.**' }
  const reordered = comparePublications(original, { ...baseline, chapters: [extra, formatted] })
  assert.deepEqual(reordered.map(c => c.summary), ['Updated formatting.', 'Reordered pages under the Rulebook root.'])
  const moved = comparePublications(original, { ...baseline, chapters: [page, { ...extra, parent: 'rest' }] })
  assert.equal(moved[0].summary, 'Moved under Rest.')
  assert.equal(comparePublications(baseline, original).length, 1)
})

test('long passage summaries retain the specific words that changed', () => {
  const prefix = 'Existing rule text. '.repeat(30)
  const revise = (tail: string) => ({ ...baseline, chapters: [{ ...page, body: prefix + tail }] })
  const [change] = comparePublications(revise('10 BP.'), revise('15 BP.'))
  assert.match(change.summary, /15 BP/)
  assert.match(change.before!, /10 BP/)
})

test('independent edits under one heading stay separate and references are editorial', () => {
  const compare = (body: string) => ({...baseline, chapters:[{...page, body}]})
  const [a, b, c] = comparePublications(compare('## Recovery\nRestore 5 BP.\nKeep this.\nTake 2 turns.\n## Reference\nChoose a target. See Range in Skill Rules.'),
    compare('## Recovery\nRestore 7 BP.\nKeep this.\nTake 3 turns.\n## Reference\nChoose a target.'))
  assert.equal(a.section,'Recovery')
  assert.match(a.summary,/5 BP.*7 BP/)
  assert.match(b.summary,/2 turns.*3 turns/)
  assert.ok(c.editorial)
  assert.match(c.summary,/Removed the cross-reference/)
})

test('moving a rule to a new page keeps its destination and any simultaneous numeric edit', () => {
  const old = { ...baseline, chapters:[{...page, body:'# Rest\n\n## Training\n\nSpend 2 BP.'}] }
  const next = { ...baseline, chapters:[{...page, body:'# Rest'}, {id:'advancement', parent:null, title:'Advancement', body:'# Advancement\n\n## Training\n\nSpend 4 BP.'}] }
  const changes = comparePublications(old, next)
  assert.ok(changes.some(c => c.id === 'advancement' && c.section === 'Training' && c.summary === 'Moved here from Rest.'))
  assert.ok(changes.some(c => c.id === 'advancement' && c.before === 'Spend 2 BP.' && c.after === 'Spend 4 BP.'))
  assert.ok(!changes.some(c => c.summary.includes('Removed')))
})

test('rule-aware summaries report verified values and preserve qualifiers', () => {
  const suggest = (before:string,after:string,id='skill-rules',section='Skill Stunting') =>
    suggestedSummary({kind:'chapter',id,title:'Rules',section,summary:'Factual wording comparison',before,after})
  const formula = (n:number,tags:string) => 'To do so you must accept a Skill Total Penalty on that roll equal to -('+n+' + '+tags+' you are temporarily applying).'
  const old = formula(25,'the costs of all Tags'), next = formula(10,'the total cost of the Tags')
  assert.equal(suggest(old,next),'The base Skill Stunt penalty decreased from 25 to 10. Temporary Tag costs still apply.')
  assert.equal(suggest(next,old),'The base Skill Stunt penalty increased from 10 to 25. Temporary Tag costs still apply.')
  for (const unsafe of [next.replace(' + ',' - '),next.replace('the Tags','some Tags'),next+' Only when Wounded.']) {
    assert.equal(suggest(old,unsafe),'Factual wording comparison')
  }
  assert.equal(suggest('Defeat Threshold = Health Skill Total ×3','Defeat Threshold = Health Skill Total ×2'),
    'Defeat Threshold now uses 2 times the Health Skill Total (previously 3 times).')
  assert.equal(suggest('This Skill costs 1 Action Point to use in combat.','This Skill costs 2 Action Points to use in combat.'),
    'This Skill costs 2 Action Points (previously 1 Action Point) to use in combat.')
  assert.equal(suggest('If Damage Value is at least 10, apply Fatigue.','If Damage Value is at least 20, apply Fatigue.'),
    'If Damage Value is at least 20 (previously 10), apply Fatigue.')
  assert.equal(suggest('Recover at the start of each turn.','Recover at the end of each turn.'),'Recover at the end of each turn (previously “at the start of each turn”).')
  assert.equal(suggest('This Skill costs 2 BP.','This Skill costs 2 AP.'),'Factual wording comparison')
  assert.equal(suggest('This Skill costs 1 AP.','This Skill costs 2 AP while Wounded.'),'Factual wording comparison')
})

test('a qualified rule inside a reference sentence stays in the rules comparison', () => {
  const snapshot = (body: string) => ({...baseline, chapters: [{...page,body}]})
  const [change] = comparePublications(snapshot('Choose a target. See Range; you must choose before rolling.'),
    snapshot('Choose a target. See Range; you may choose after rolling.'))
  const reviewed = reviewChange(change)
  assert.ok(!reviewed.editorial)
  assert.equal(reviewed.summary, 'Text edited.')
  assert.match(reviewed.after!, /after rolling/)
  assert.equal(reviewChange(change, 'My existing note.').summary,'My existing note.')
})

test('wording-only replacements keep the full comparison and any author summary', () => {
  const snapshot = (body: string) => ({...baseline, chapters:[{...page,body}]})
  const previous = 'The system uses a D100 engine.'
  const published = 'MUTTS uses a D100 engine for resolution.'
  const [raw] = comparePublications(snapshot(previous), snapshot(published))
  assert.deepEqual(reviewChange(raw), {...raw, summary:'Text edited.', before:previous, after:published})
  const author = '“Old wording” → “My wording”'
  assert.equal(reviewChange(raw, author).summary, author)
})
