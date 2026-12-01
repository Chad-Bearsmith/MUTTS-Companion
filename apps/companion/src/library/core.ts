import { conditions, manifest, tagFiles } from '@mutts/data'
import { packLockKey } from '@mutts/core/domain/sheet'
import type { CharacterSheet } from '@mutts/core/domain/sheet'
import type { PlayState } from '@mutts/core/domain/play'
import { syncAutomaticPlay } from '@mutts/core/library/automatic-play'
import { loadConditionReference } from '@mutts/core/library/condition-reference'
import { loadReferencePack } from '@mutts/core/library/reference'

export const coreReference = loadReferencePack(manifest, tagFiles)
export const coreConditions = loadConditionReference(conditions)
export const conditionPin = {
  packId: coreConditions.id, contentVersion: coreConditions.contentVersion, rulesRevision: coreConditions.rulesRevision,
}
export const conditionCatalogKey = packLockKey(conditionPin)
export function resolveCorePlay(play: PlayState, sheet: CharacterSheet) {
  return syncAutomaticPlay(play, sheet, coreReference, [], coreConditions)
}
