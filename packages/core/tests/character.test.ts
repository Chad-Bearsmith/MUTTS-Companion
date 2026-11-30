import assert from 'node:assert/strict'
import { test } from 'node:test'
import { normalizeCharacterName } from '@mutts/core/domain/character'

test('character names preserve accents and internal spacing while trimming the edges', () => {
  assert.equal(normalizeCharacterName('  Élan  II  '), 'Élan  II')
})

test('a blank character name is rejected', () => {
  assert.throws(() => normalizeCharacterName(' \t '), /Enter a character name/)
})
