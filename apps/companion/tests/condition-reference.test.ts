import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { findConditions, loadConditionReference } from '../src/library/condition-reference.ts'

const json = JSON.parse(readFileSync(new URL('../../../data/conditions/reference.json', import.meta.url), 'utf8'))
const reference = loadConditionReference(json)

test('the condition catalog preserves the full Banes & Boons chapter and its source revision', () => {
  const rules = readFileSync(new URL('../../../docs/RULES.md', import.meta.url), 'utf8')
  assert.equal(reference.rulesRevision, `sha256:${createHash('sha256').update(rules).digest('hex')}`)
  const chapter = rules.split('\n# Banes & Boons\n')[1].split(/\n# /)[0]
  const plain = (text: string) => text.replaceAll('\\[', '[').replaceAll('\\]', ']')
  assert.deepEqual(reference.rules,
    [...chapter.split('\n## Banes\n')[0].matchAll(/^• (.+)$/gm)].map(([, text]) => plain(text)))
  assert.equal(reference.rules.length, 7)

  for (const [kind, count] of [['Bane', 25], ['Boon', 18]] as const) {
    const section = chapter.split(`\n## ${kind}s\n`)[1].split(/\n## /)[0]
    const expected = [...section.matchAll(/^\*\*• ([^:]+):\*\* (.+)$/gm)].map(([, label, ruleText]) =>
      ({ label, ruleText: plain(ruleText) }),
    )
    assert.equal(expected.length, count)
    assert.deepEqual(reference.conditions.filter((condition) => condition.kind === kind)
      .map(({ label, ruleText }) => ({ label, ruleText })), expected)
  }
})

test('condition search supports rule text, case-insensitivity and same-name entries across kinds', () => {
  const { conditions } = reference
  assert.deepEqual(findConditions(conditions, ' [COMPULSION] ', 'Bane').map(({ id }) => id), ['condition.bane.compel-x'])
  assert.deepEqual(findConditions(conditions, 'compulsion', 'Boon'), [])
  const matches = findConditions(conditions, 'Amplify X', '').filter(({ label }) => label === 'Amplify X')
  assert.deepEqual(matches.map(({ id }) => id), ['condition.bane.amplify-x', 'condition.boon.amplify-x'])
  assert.notEqual(matches[0].ruleText, matches[1].ruleText)
})

test('the condition catalog loader rejects duplicate IDs, mismatched kinds and unsupported schemas', () => {
  const [first, ...rest] = reference.conditions
  assert.throws(() => loadConditionReference({ ...reference, conditions: [first, first, ...rest] }), /duplicate IDs/)
  assert.throws(() => loadConditionReference({ ...reference, conditions: [{ ...first, kind: 'Boon' }, ...rest] }), /invalid/)
  assert.throws(() => loadConditionReference({ ...reference, schemaVersion: 99 }), /invalid/)
})
