import { strict as assert } from 'node:assert'
import { test } from 'node:test'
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
