import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { findTags, loadReferencePack } from '../src/library/reference.ts'

const data = new URL('../data/', import.meta.url)
const fileIndex = ['tags/function.json', 'tags/range.json', 'tags/expertise.json', 'tags/flaw-function.json']
const files = Object.fromEntries(fileIndex.map((path) => [path, JSON.parse(readFileSync(new URL(path, data), 'utf8'))]))
const manifest = JSON.parse(readFileSync(new URL('manifest.json', data), 'utf8'))
const { tags } = loadReferencePack(manifest, files)

test('the first Tag batch covers each published source section and preserves its signed and inherent costs', () => {
  const rules = readFileSync(new URL('../docs/RULES.md', import.meta.url), 'utf8')
  assert.equal(manifest.rulesRevision, `sha256:${createHash('sha256').update(rules).digest('hex')}`)
  // docs/RULES.md → Function Tags, Range Tags, Expertise Tags and Flaw Function Tags.
  for (const section of ['Function Tags', 'Range Tags', 'Expertise Tags', 'Flaw Function Tags']) {
    const source = rules.split(`\n## ${section}\n`)[1].split(/\n#+ /)[0]
    const expected = [...source.matchAll(/^\*\*• (-?\d+|⏹) \\\[(.*?)\\\]:\*\*/gm)].map(([, amount, label]) => [
      label, amount === '⏹' ? { kind: 'inherent' } : { kind: 'fixed', amount: Number(amount), unit: 'BP' },
    ])
    assert.ok(expected.length > 0)
    assert.deepEqual(tags.filter((tag) => tag.section === section).map(({ label, cost }) => [label, cost]), expected)
  }
  assert.equal(tags.length, 18)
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
  assert.throws(() => loadReferencePack({ ...manifest, schemaVersion: 2 }, files), /manifest is invalid/)
})
