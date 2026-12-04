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
  const [chapter, editedTag, removedCondition] = comparePublications(baseline, next)
  assert.match(chapter.summary, /Renamed from “Rest”.*Two Intervals/)
  assert.deepEqual([chapter.before, chapter.after], ['One Interval.', 'Two Intervals.'])
  assert.equal(editedTag.summary, 'Updated cost.')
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
