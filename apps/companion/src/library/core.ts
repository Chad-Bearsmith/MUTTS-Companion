import { conditions, manifest, tagFiles } from '@mutts/data'
import { packLockKey } from '../domain/sheet'
import type { CharacterSheet } from '../domain/sheet'
import type { PlayState } from '../domain/play'
import { syncAutomaticPlay } from './automatic-play'
import type { ContentPack } from './content-pack'
import { loadConditionReference } from './condition-reference'
import { loadReferencePack } from './reference'

export const coreReference = loadReferencePack(manifest, tagFiles)
export const coreConditions = loadConditionReference(conditions)
export const conditionPin = {
  packId: coreConditions.id, contentVersion: coreConditions.contentVersion, rulesRevision: coreConditions.rulesRevision,
}
export const conditionCatalogKey = packLockKey(conditionPin)
export function resolveCorePlay(play: PlayState, sheet: CharacterSheet, installed: readonly ContentPack[]) {
  return syncAutomaticPlay(play, sheet, coreReference, installed, coreConditions)
}
export const bundledPackEnvironment = {
  rulesRevision: coreReference.manifest.rulesRevision,
  availablePacks: [coreReference.manifest, coreConditions].map(({ id, contentVersion, rulesRevision }) =>
    ({ packId: id, contentVersion, rulesRevision }),
  ),
}
