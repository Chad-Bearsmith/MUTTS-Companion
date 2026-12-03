import { publishedConditions, publishedCore } from '@mutts/data'
import { packLockKey } from '@mutts/core/domain/sheet'
import type { CharacterSheet } from '@mutts/core/domain/sheet'
import type { PlayState } from '@mutts/core/domain/play'
import { syncAutomaticPlay } from '@mutts/core/library/automatic-play'
import { loadConditionReference } from '@mutts/core/library/condition-reference'
import { loadReferencePack } from '@mutts/core/library/reference'

import { modifiedTotal, effectiveThresholds, sheetUniversalTotal, skillBase } from '@mutts/core/library/skill-totals'
import { skillCost } from '@mutts/core/library/build-cost'
import { resolvePassiveConditions } from './passive-conditions.ts'

export const coreReference = loadReferencePack(publishedCore.manifest, publishedCore.tagFiles)
export const coreConditions = loadConditionReference(publishedConditions)
export const conditionPin = {
  packId: coreConditions.id, contentVersion: coreConditions.contentVersion, rulesRevision: coreConditions.rulesRevision,
}
export const conditionCatalogKey = packLockKey(conditionPin)
export function resolveCorePlay(play: PlayState, sheet: CharacterSheet, summary?: { owner?: string; entries: Map<string, string> }) {
  return syncAutomaticPlay(play, sheet, coreReference, [], coreConditions, (state, owners, previous, independent) => {
    const base = independent ? skillBase(independent, skillCost(coreReference, independent), sheet).total : sheetUniversalTotal(sheet, 'health')
    return resolvePassiveConditions(state, owners, previous, coreReference, effects => {
      const health = modifiedTotal(base, { id: 'health', universal: true, tags: independent?.tags }, effects, conditionCatalogKey)
      return effectiveThresholds(state, health, undefined, independent ? undefined : sheet).defeat
    }, summary?.owner === independent?.id ? summary?.entries : undefined)
  })
}
