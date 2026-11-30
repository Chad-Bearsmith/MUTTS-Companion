import conditions from '../../../../data/conditions/reference.json'
import manifest from '../../../../data/manifest.json'
import { packLockKey } from '../domain/sheet'
import type { CharacterSheet } from '../domain/sheet'
import type { PlayState } from '../domain/play'
import { syncAutomaticPlay } from './automatic-play'
import type { ContentPack } from './content-pack'
import { loadConditionReference } from './condition-reference'
import { loadReferencePack } from './reference'

const modules = import.meta.glob('../../../../data/tags/*.json', { eager: true, import: 'default' })
const files = Object.fromEntries(Object.entries(modules).map(([path, data]) =>
  [path.replace('../../../../data/', ''), data],
))

export const coreReference = loadReferencePack(manifest, files)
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
