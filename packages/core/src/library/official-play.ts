import { applyResolvedFlaws } from './play-flaws.ts'
import type { Character } from '../domain/character.ts'
import { conditionPin, coreConditions, coreReference, refreshRuleLinks } from './official-rules.ts'
import { packLockKey } from '@mutts/core/domain/sheet'
import type { CharacterSheet, IndependentSkill } from '@mutts/core/domain/sheet'
import type { EntityPlay, PlayState } from '@mutts/core/domain/play'
import { syncAutomaticPlay } from '@mutts/core/library/automatic-play'

import { modifiedTotal, effectiveThresholds, sheetUniversalTotal, skillBase } from '@mutts/core/library/skill-totals'
import { incomingSkill, skillCost } from '@mutts/core/library/build-cost'
import { resolvePassiveConditions } from './passive-conditions.ts'

export const conditionCatalogKey = packLockKey(conditionPin)
export function defeatLimit(sheet: CharacterSheet, state: EntityPlay, independent?: IndependentSkill) {
  const base = independent ? skillBase(independent, skillCost(coreReference, independent), sheet).total : sheetUniversalTotal(sheet, 'health')
  const health = modifiedTotal(base, { id: 'health', universal: true, tags: independent?.tags }, state.effects, conditionCatalogKey)
  return effectiveThresholds(state, health, undefined, independent ? undefined : sheet).defeat
}

export function resolveCorePlay(play: PlayState, sheet: CharacterSheet, summary?: { owner?: string; entries: Map<string, string> }) {
  return syncAutomaticPlay(play, sheet, coreReference, [], coreConditions, (state, owners, previous, independent) => {
    const base = independent ? skillBase(independent, skillCost(coreReference, independent), sheet).total : sheetUniversalTotal(sheet, 'health')
    const resolve = (state: EntityPlay, report = false) => resolvePassiveConditions(state, owners, previous, coreReference, effects => {
      const health = modifiedTotal(base, { id: 'health', universal: true, tags: independent?.tags }, effects, conditionCatalogKey)
      return effectiveThresholds(state, health, undefined, independent ? undefined : sheet).defeat
    }, report && summary?.owner === independent?.id ? summary?.entries : undefined)
    // Check the final state, including changes made while a delayed Skill was waiting.
    if (state.flawEvents?.some(e=>!e.receipt && !e.waitFor))
      state = applyResolvedFlaws(sheet,resolve(state),independent?.id)
    return resolve(state,true)
  })
}

export function refreshOfficialRules<T extends Pick<Character, 'sheet' | 'play' | 'packLocks' | 'rulesRevision'>>(record: T): T {
  if (refreshRuleLinks(record) && record.sheet && record.play) record.play = resolveCorePlay(record.play, record.sheet)
  return record
}

// Run only when bringing a sheet or library into the app, never when opening a saved sheet.
export function prepareSheetImport<T extends Pick<Character, 'sheet' | 'play' | 'packLocks' | 'rulesRevision'>>(record: T): T {
  refreshOfficialRules(record)
  const { sheet, play } = record
  if (!sheet) return record
  const skills = sheet.skills.map(skill => incomingSkill(coreReference, skill, true))
  if (skills.some((skill, i) => skill !== sheet.skills[i])) {
    sheet.skills = skills
    if (play) record.play = resolveCorePlay(play, sheet)
  }
  return record
}
