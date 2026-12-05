import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { test } from 'node:test'
import { publishedCore, publishedConditions } from '@mutts/data'
import { chapters, chapterSections } from '@mutts/data/rulebook'
import { loadReferencePack } from '@mutts/core/library/reference'
import { loadConditionReference } from '@mutts/core/library/condition-reference'
import release from '../../data/releases/srd.json' with { type: 'json' }

test('the published rulebook shares valid catalog definitions and uniquely addressable chapters and sections', () => {
  assert.equal(release.schemaVersion, 1)
  const parents = chapters.filter(chapter => chapter.parent === null).map(chapter => chapter.id)
  assert.ok(parents.length)
  assert.equal(new Set(chapters.map(c => c.id)).size, chapters.length)
  for (const chapter of chapters) {
    assert.ok(chapter.parent === null || parents.includes(chapter.parent))
    const sections = chapterSections(chapter)
    assert.ok(sections.length)
    assert.equal(new Set(sections.map(s => s.id)).size, sections.length)
  }
  const tags = loadReferencePack(publishedCore.manifest, publishedCore.tagFiles)
  const conditions = loadConditionReference(publishedConditions)
  for (const [id, edit] of Object.entries(release.tags)) assert.equal(tags.tags.some(tag => tag.id === id), edit !== null)
  for (const [id, edit] of Object.entries(release.conditions)) assert.equal(conditions.conditions.some(c => c.id === id), edit !== null)
  if (release.edition) {
    const { chapters, tags, conditions } = release
    assert.equal(release.rulesRevision, 'sha256:' + createHash('sha256').update(JSON.stringify({ chapters, tags, conditions })).digest('hex'))
  }
})
