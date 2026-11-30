import assert from 'node:assert/strict'
import { test } from 'node:test'
import { emptySheet } from '@mutts/core/domain/sheet'
import type { SubordinateSkill } from '@mutts/core/domain/sheet'
import { allocateBuildBP } from '@mutts/core/library/build-profile'

test('R27 spends dedicated BP first, then general BP and earned Flaw BP, with overflow shown', () => {
  const sheet = emptySheet()
  const skill = (kind: Exclude<SubordinateSkill['function'], 'Passive'>, buildPoints: number): SubordinateSkill => ({
    id: crypto.randomUUID(), name: kind, function: kind, description: '', tags: [], total: null, buildPoints,
  })
  const defend = skill('Reaction', 75)
  defend.tags = [{ id: crypto.randomUUID(), label: 'Defend', category: 'Opposition', variables: [], cost: 20 }]
  sheet.skills = [skill('Expertise', 100), skill('Expertise', 100), skill('Expertise', 50), defend,
    skill('Action', 100), skill('Action', 100), skill('Action', 100)]
  sheet.flaws = [{ id: crypto.randomUUID(), name: 'Flaw', description: '', flawPoints: 40, magnitude: null, tags: [], bane: null }]
  assert.deepEqual(allocateBuildBP(sheet, { expertise: 200, defend: 100, general: 300, flaws: 200 }), {
    spent: { expertise: 200, defend: 75, general: 300, flaws: 40 },
    remaining: { expertise: 0, defend: 25, general: 0, flaws: 0 },
    uncovered: 10,
  })
})
