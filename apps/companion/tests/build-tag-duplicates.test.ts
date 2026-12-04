import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Flaw, ManualTag } from '@mutts/core/domain/sheet'
import { corePin, coreReference } from '@mutts/core/library/official-rules'
import { tagSnapshot } from '@mutts/core/library/reference'
import { alreadyAddedTag, newDuplicateTag } from '../src/app/build-tag-duplicates.ts'

test('R28 checks the current entry and preserves saved duplicates and custom Tags', () => {
  const definition = coreReference.tags.find(tag => tag.id === 'flaw.permanent')!
  const first: ManualTag = { id: 'first', category: 'Flaw', label: definition.label, variables: [],
    reference: { ...corePin, definitionId: definition.id, snapshot: tagSnapshot(definition, '') } }
  const saved: Flaw = { id: 'flaw', name: 'Old Flaw', description: '', flawPoints: 40, magnitude: null, bane: null,
    tags: [first, { ...first, id: 'second' }] }
  const custom: ManualTag = { id: 'custom', category: 'Flaw', label: definition.label, variables: [] }
  assert.equal(alreadyAddedTag(definition, [custom]), false)
  assert.equal(alreadyAddedTag(definition, saved.tags), true)
  assert.equal(newDuplicateTag([{ ...saved, tags: [...saved.tags, custom] }], [saved]), undefined)
  const extra = { ...first, id: 'third' }
  assert.match(newDuplicateTag([{ ...saved, tags: [...saved.tags, extra] }], [saved]) ?? '', /Permanent is already added to Old Flaw/)
  assert.equal(newDuplicateTag([saved, { ...saved, id: 'other', tags: [extra] }], [saved]), undefined)
})
