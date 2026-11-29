import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync, readdirSync } from 'node:fs'
import { test } from 'node:test'
import { findTags, loadReferencePack } from '../src/library/reference.ts'

const data = new URL('../data/', import.meta.url)
const fileIndex = readdirSync(new URL('tags/', data)).map((name) => `tags/${name}`)
const files = Object.fromEntries(fileIndex.map((path) => [path, JSON.parse(readFileSync(new URL(path, data), 'utf8'))]))
const manifest = JSON.parse(readFileSync(new URL('manifest.json', data), 'utf8'))
const rules = readFileSync(new URL('../docs/RULES.md', import.meta.url), 'utf8')
const { tags } = loadReferencePack(manifest, files)

test('every published Skill, Flaw and Reward Tag definition matches its source text and reference cost', () => {
  assert.equal(manifest.rulesRevision, `sha256:${createHash('sha256').update(rules).digest('hex')}`)
  const sections = [
    ['Skill Tags', ['Function', 'Trigger', 'Opposition', 'Effect', 'Damage', 'Bane', 'Boon', 'Unique', 'Restriction', 'Range', 'Independent', 'Expertise']],
    ['Flaw Tags', ['Flaw Function', 'Flaw', 'Bane']],
    ['Wealth & Rewards', ['Unique', 'Restriction', 'Independent']],
  ] as const
  let total = 0
  for (const [group, categories] of sections) {
    const chapter = rules.split(`\n# ${group}\n`)[1].split(/\n# /)[0]
    for (const category of categories) {
      const heading = `${category} Tags`
      const section = chapter.split(`\n## ${heading}\n`)[1].split(/\n## /)[0]
      const name = (group === 'Skill Tags' && category !== 'Restriction') || category === 'Flaw Function'
        ? heading : `${group} → ${heading}`
      const unit = group === 'Flaw Tags' ? 'Flaw Points' : 'BP'
      const expected = [...section.matchAll(/^\*\*• (.+?) \\\[(.*?)\\\]:\*\* (.+)$/gm)].map(([, cost, label, body]) => {
        const compiledCost = cost === '⏹' ? { kind: 'inherent' } : /^-?\d+$/.test(cost)
          ? { kind: 'fixed', amount: Number(cost), unit }
          : { kind: 'formula', expression: cost, unit }
        const text = body.replaceAll('\\[', '[').replaceAll('\\]', ']').replaceAll('**', '').replace(/<\/?u>/g, '').trim()
        return { label, cost: compiledCost, text }
      })
      assert.ok(expected.length > 0, `Empty source section: ${name}`)
      assert.deepEqual(tags.filter((tag) => tag.section === name).map(({ label, cost, ruleText }) =>
        ({ label, cost, text: ruleText })), expected, name)
      total += expected.length
    }
  }
  assert.equal(tags.length, total)
  assert.equal(tags.length, 220)
  assert.match(manifest.sections['Damage Tags'], /additional Damage Tags cost 5/)
  assert.equal(tags.filter((tag) => tag.label === 'No Improvement' && tag.contexts.includes('Reward')).length, 2)
  assert.equal(tags.filter((tag) => tag.label === 'Boost X' && tag.category === 'Boon').length, 3)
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
  const review = readFileSync(new URL('../docs/RULES_REVIEW.md', import.meta.url), 'utf8')
  // docs/RULES_REVIEW.md → Designer decision log R13.
  assert.match(review, /Charges and Uses each allow integer N from 1 through 10, inclusive/)
  for (const [id, factor, context] of [['restriction.charges', 5, 'Skill'], ['reward.uses', 25, 'Reward']]) {
    const definition = tags.find((tag) => tag.id === id)
    assert.deepEqual(definition?.cost, { kind: 'formula', expression: `-((11-N)×${factor})`, unit: 'BP' })
    assert.deepEqual(definition?.contexts, [context])
    assert.deepEqual(definition?.parameters.map((parameter) =>
      parameter.kind === 'integer' ? [parameter.name, parameter.minimum, parameter.maximum] : [],
    ), [['N', 1, 10]])
  }
  const remove = tags.find((tag) => tag.id === 'effect.remove-specific')
  assert.deepEqual(remove?.parameters, [{ name: 'X', kind: 'tag', categories: ['Bane', 'Boon'] }])
  assert.deepEqual(tags.find((tag) => tag.id === 'effect.support')?.functions, ['Reaction'])
  assert.ok(findTags(tags, 'Uses', 'Restriction', 'Reward').some(({ id }) => id === 'reward.uses'))
})

test('the original manifest formats remain readable and invalid parameter bounds fail safely', () => {
  const { id, name, contentVersion, rulesRevision, dependencies, source, support } = manifest
  const former = {
    id, name, contentVersion, rulesRevision, dependencies, schemaVersion: 1,
    source: { title: source.title, path: source.path, license: source.license },
    support: { ...support, description: 'summary' },
    files: ['tags/function.json'],
  }
  const original = files['tags/function.json'].map(({ ruleText, ...record }: { ruleText: string }) =>
    ({ ...record, summary: ruleText }),
  )
  assert.equal(loadReferencePack(former, { 'tags/function.json': original }).tags.length, 6)
  assert.equal(loadReferencePack({ ...former, schemaVersion: 2 }, { 'tags/function.json': original }).tags.length, 6)

  const restrictions = files['tags/restriction.json']
  const [charges] = restrictions
  const broken = { ...charges, parameters: [{ ...charges.parameters[0], minimum: 11 }] }
  assert.throws(() => loadReferencePack(manifest, {
    ...files, 'tags/restriction.json': [broken, ...restrictions.slice(1)],
  }), /Invalid Tag definition/)
})
