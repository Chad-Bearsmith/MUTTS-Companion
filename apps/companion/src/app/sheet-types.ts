import type { LibraryFolder } from '../domain/library-folders'
import type { Character } from '@mutts/core/domain/character'
import { sheetTypeKey, sheetTypeOptionKey } from '@mutts/core/domain/sheet-type'
import type { SheetType } from '@mutts/core/domain/sheet-type'
import type { ContentPack } from '@mutts/core/library/content-pack'
import { alphabetical } from './alphabetical'

export function installedSheetTypes(packs: readonly ContentPack[]) {
  const versions = packs.flatMap(({ manifest: { packId, contentVersion, rulesRevision }, sheetTypes }) =>
    (sheetTypes ?? []).map((definition) => ({ packId, contentVersion, rulesRevision, definition })))
  return alphabetical(versions, ({ definition }) => definition.name)
}

export function librarySheetTypes(packs: readonly ContentPack[], records: readonly Character[], folders: readonly LibraryFolder[] = []) {
  const types = new Map<string, SheetType | undefined>([['character', undefined], ['enemy', 'enemy']])
  const order = new Intl.Collator(undefined, { numeric: true })
  for (const type of installedSheetTypes(packs)) {
    const current = types.get(sheetTypeKey(type))
    if (typeof current !== 'object' || order.compare(current.contentVersion, type.contentVersion) < 0) types.set(sheetTypeKey(type), type)
  }
  for (const { sheet } of records) {
    if (!types.has(sheetTypeKey(sheet?.sheetType))) types.set(sheetTypeKey(sheet?.sheetType), sheet?.sheetType)
  }
  for (const { tab, type } of folders) {
    if (type && !types.has(tab)) types.set(tab, type)
  }
  return types
}

export function sheetTypeOptions(packs: readonly ContentPack[], saved?: SheetType) {
  const types = new Map<string, SheetType | undefined>([['character', undefined], ['enemy', 'enemy']])
  for (const type of installedSheetTypes(packs)) types.set(sheetTypeOptionKey(type), type)
  if (!types.has(sheetTypeOptionKey(saved))) types.set(sheetTypeOptionKey(saved), saved)
  return types
}

export function libraryHref(type?: SheetType) {
  const key = sheetTypeKey(type)
  return key === 'character' ? '#/' : `#/library/${encodeURIComponent(key)}`
}
