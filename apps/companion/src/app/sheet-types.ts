import { sheetTypeKey } from '@mutts/core/domain/sheet-type'
import type { SheetType } from '@mutts/core/domain/sheet-type'

export const sheetTypes = new Map<string, 'enemy' | undefined>([['character', undefined], ['enemy', 'enemy']])

export function libraryHref(type?: SheetType) {
  const key = sheetTypeKey(type)
  return key === 'character' ? '#/' : `#/library/${encodeURIComponent(key)}`
}
