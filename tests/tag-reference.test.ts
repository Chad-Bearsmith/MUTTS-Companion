import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { findTags, loadReferencePack } from '../src/library/reference.ts'

const data = new URL('../data/', import.meta.url)
const firstBatch = ['tags/function.json', 'tags/range.json', 'tags/expertise.json', 'tags/flaw-function.json']
const fileIndex = [...firstBatch, 'tags/effect.json', 'tags/restriction.json', 'tags/reward-restriction.json']
const files = Object.fromEntries(fileIndex.map((path) => [path, JSON.parse(readFileSync(new URL(path, data), 'utf8'))]))
const manifest = JSON.parse(readFileSync(new URL('manifest.json', data), 'utf8'))
const { tags } = loadReferencePack(manifest, files)

test('complete catalog sections preserve source coverage and signed and inherent costs', () => {
  const rules = readFileSync(new URL('../docs/RULES.md', import.meta.url), 'utf8')
  assert.equal(manifest.rulesRevision, `sha256:${createHash('sha256').update(rules).digest('hex')}`)
  // docs/RULES.md → Function Tags, Range Tags, Expertise Tags, Flaw Function Tags and Effect Tags.
  for (const section of ['Function Tags', 'Range Tags', 'Expertise Tags', 'Flaw Function Tags', 'Effect Tags']) {
    const source = rules.split(`\n## ${section}\n`)[1].split(/\n#+ /)[0]
    const expected = [...source.matchAll(/^\*\*• (-?\d+|⏹) \\\[(.*?)\\\]:\*\*/gm)].map(([, amount, label]) => [
      label, amount === '⏹' ? { kind: 'inherent' } : { kind: 'fixed', amount: Number(amount), unit: 'BP' },
    ])
    assert.ok(expected.length > 0)
    assert.deepEqual(tags.filter((tag) => tag.section === section).map(({ label, cost }) => [label, cost]), expected)
  }
  assert.equal(tags.length, 29)
})

test('Tag searches combine bracketed terms, categories and contexts', () => {
  assert.deepEqual(findTags(tags, ' [SELF    only] ', 'Range', 'Skill').map(({ id }) => id), ['range.self-only'])
  assert.deepEqual(findTags(tags, '', 'Function', 'Flaw').map(({ id }) => id), ['flaw.function'])
  assert.equal(findTags(tags, 'Self', 'Expertise', '').length, 0)
})

test('the bundled reference loader detects missing files, duplicate IDs and unsupported manifests', () => {
  assert.throws(() => loadReferencePack(manifest, { ...files, 'tags/range.json': undefined }), /Missing Tag reference file/)
  const functionTags = files['tags/function.json']
  assert.throws(() => loadReferencePack(manifest, {
    ...files, 'tags/function.json': [...functionTags, functionTags[0]],
  }), /Duplicate Tag definition/)
  assert.throws(() => loadReferencePack({ ...manifest, schemaVersion: 99 }, files), /manifest is invalid/)
})


test('parameterized entries preserve published formulas, contexts, and confirmed bounds', () => {
  const rules = readFileSync(new URL('../docs/RULES.md', import.meta.url), 'utf8')
  const review = readFileSync(new URL('../docs/RULES_REVIEW.md', import.meta.url), 'utf8')
  // docs/RULES_REVIEW.md → Designer decision log R13.
  assert.match(review, /Charges and Uses each allow integer N from 1 through 10, inclusive/)
  const restrictions = [
    { id: 'restriction.charges', label: 'N Charges', factor: 5, context: 'Skill' },
    { id: 'reward.uses', label: 'N Uses', factor: 25, context: 'Reward' },
  ]
  for (const { id, label, factor, context } of restrictions) {
    const definition = tags.find((tag) => tag.id === id)
    const expression = `-((11-N)×${factor})`
    assert.ok(rules.includes(`${expression} \\[${label}\\]`))
    assert.deepEqual(definition?.cost, { kind: 'formula', expression, unit: 'BP' })
    assert.deepEqual(definition?.contexts, [context])
    assert.deepEqual(definition?.parameters.map((parameter) =>
      parameter.kind === 'integer' ? [parameter.name, parameter.minimum, parameter.maximum] : [],
    ), [['N', 1, 10]])
  }
  const remove = tags.find((tag) => tag.id === 'effect.remove-specific')
  assert.deepEqual(remove?.parameters, [{ name: 'X', kind: 'tag', categories: ['Bane', 'Boon'] }])
  assert.deepEqual(tags.find((tag) => tag.id === 'effect.support')?.functions, ['Reaction'])
  assert.deepEqual(findTags(tags, 'Uses', 'Restriction', 'Reward').map(({ id }) => id), ['reward.uses'])
})

test('schema 1 remains readable and schema 2 rejects malformed parameter metadata', () => {
  const original = Object.fromEntries(firstBatch.map((path) => [path, files[path]]))
  assert.equal(loadReferencePack({ ...manifest, schemaVersion: 1, files: firstBatch }, original).tags.length, 18)
  assert.throws(() => loadReferencePack({ ...manifest, schemaVersion: 1 }, files), /Invalid Tag definition/)
  const [charges] = files['tags/restriction.json']
  const broken = { ...charges, parameters: [{ ...charges.parameters[0], minimum: 11 }] }
  assert.throws(() => loadReferencePack(manifest, { ...files, 'tags/restriction.json': [broken] }), /Invalid Tag definition/)
})
