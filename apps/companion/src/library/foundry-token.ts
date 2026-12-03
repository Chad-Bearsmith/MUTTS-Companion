import type { CharacterSheet } from '@mutts/core/domain/sheet'
import { isEnemy } from '@mutts/core/domain/sheet-type'

export function foundryTokenSettings(sheet: CharacterSheet) {
  const enemy = isEnemy(sheet.sheetType)
  return sheet.foundryToken ?? { actorLink: !enemy, appendNumber: enemy }
}
