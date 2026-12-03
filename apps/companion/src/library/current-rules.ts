import type { Character } from '@mutts/core/domain/character'
import type { ManualTag, PackLock } from '@mutts/core/domain/sheet'
import { sheetPackLocks, sheetTagUses } from '@mutts/core/domain/sheet'
import { tagSnapshot } from '@mutts/core/library/reference'
import { conditionPin, coreConditions, coreReference, resolveCorePlay } from './core.ts'

const { manifest, tags } = coreReference
const definitions = new Map(tags.map(tag => [tag.id, tag]))
const corePin = { packId: manifest.id, contentVersion: manifest.contentVersion, rulesRevision: manifest.rulesRevision }
const attribution = `${manifest.source.title} by ${manifest.source.attribution} · ${manifest.source.license} · Formatting adapted`

function needsRefresh(saved: PackLock, current: PackLock) {
  if (saved.packId !== current.packId) return false
  if (saved.contentVersion === current.contentVersion) return saved.rulesRevision !== current.rulesRevision
  // An older open tab or offline install can encounter a sheet saved by a newer app.
  return saved.contentVersion.localeCompare(current.contentVersion, 'en', { numeric: true }) < 0
}

// Called on detached storage records and validated import copies. Resolve official
// definitions before display, calculation or export without creating a user edit.
export function refreshOfficialRules<T extends Pick<Character, 'sheet' | 'play' | 'packLocks'>>(record: T): T {
  let changed = false
  if (record.sheet) {
    for (const { tag } of sheetTagUses(record.sheet)) {
      for (let item: ManualTag | undefined = tag; item; item = item.nestedTag) {
        const ref = item.reference
        if (!ref || !needsRefresh(ref, corePin)) continue
        const definition = definitions.get(ref.definitionId)
        if (!definition || definition.category === 'Function') continue
        item.label = definition.label
        item.category = definition.category
        item.reference = { ...corePin, definitionId: ref.definitionId, snapshot: tagSnapshot(definition, attribution) }
        changed = true
      }
    }
    if (changed) record.packLocks = sheetPackLocks(record.sheet)
  }
  if (record.play) {
    for (const state of [record.play.root, ...record.play.independent.map(entry => entry.state)]) {
      for (const effect of state.effects) {
        const ref = effect.catalog
        if (!ref || !needsRefresh(ref, conditionPin)) continue
        const definition = coreConditions.conditions.find(item => item.id === ref.definitionId && item.kind === effect.kind)
        if (!definition) continue
        effect.catalog = { ...conditionPin, definitionId: definition.id }
        if (definition.label !== 'Z') effect.name = definition.label
        changed = true
      }
    }
    if (changed && record.sheet) record.play = resolveCorePlay(record.play, record.sheet)
  }
  return record
}
