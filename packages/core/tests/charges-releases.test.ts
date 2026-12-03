import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { test } from 'node:test'
import { publishedCore } from '@mutts/data'
import { chargesCatalog } from '../../data/charges.ts'
import releases from '../../data/releases/charges.json' with { type: 'json' }
import base from '../../data/manifest.json' with { type: 'json' }
import type { ChargesFields } from '../../data/charges.ts'
import { findLinkedTag, loadReferencePack } from '@mutts/core/library/reference'
import { editableTagCost } from '@mutts/core/library/build-cost'
import type { ManualTag } from '@mutts/core/domain/sheet'

test('published Charges retain historical definitions and stable pins', () => {
  const draft = { label: 'N Charges', rule: 'Updated text.', min: 2, max: 9, rate: 7, intro: 'Updated introduction.' }
  const revision = 'sha256:' + 'a'.repeat(64)
  const catalog = chargesCatalog([{ draft, rulesRevision: revision }])
  assert.equal(catalog.manifest.sections['Skill Tags → Restriction Tags'], draft.intro)
  assert.equal(catalog.definition.cost.expression, '-((11-N)×7)')
  assert.equal(catalog.history.get('1.0.0/' + base.rulesRevision)?.cost.expression, '-((11-N)×5)')
  assert.throws(() => chargesCatalog([{ draft: { ...draft, min: 10 }, rulesRevision: revision }]))
})

test('the current bundle resolves each published Charges price and the original offline pin', () => {
  const pack = loadReferencePack(publishedCore.manifest, publishedCore.tagFiles)
  const pins = [{ contentVersion: base.contentVersion, rulesRevision: base.rulesRevision, n: 3, rate: 5 }]
  const history: { rulesRevision: string; draft: ChargesFields }[] = releases
  history.forEach(({ rulesRevision, draft }, index) => {
    const digest = createHash('sha256').update(JSON.stringify([draft.label, draft.rule, draft.min, draft.max, draft.rate, draft.intro])).digest('hex')
    assert.equal(rulesRevision, 'sha256:' + digest)
    pins.push({ contentVersion: `1.0.${index + 1}`, rulesRevision, n: draft.min, rate: draft.rate })
  })
  for (const { contentVersion, rulesRevision, n, rate } of pins) {
    const tag: ManualTag = { id: 'charges', category: 'Restriction', label: 'N Charges', variables: [{ name: 'N', value: String(n) }],
      reference: { packId: 'mutts.core', definitionId: 'restriction.charges', contentVersion, rulesRevision,
        snapshot: { label: 'N Charges', description: 'Charges', printedCost: '', section: 'Restriction Tags', attribution: 'Core' } } }
    assert.equal(findLinkedTag(pack, tag)?.id, 'restriction.charges')
    assert.equal(editableTagCost(pack, tag), (n - 11) * rate)
  }
})
