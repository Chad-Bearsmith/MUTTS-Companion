import { defaultFoundryToken } from '@mutts/core/domain/sheet'
import type { CharacterSheet } from '@mutts/core/domain/sheet'
import { isEnemy } from '@mutts/core/domain/sheet-type'

export function foundryTokenSettings(sheet: CharacterSheet) {
  return sheet.foundryToken ?? { ...defaultFoundryToken, actorLink: !isEnemy(sheet.sheetType) }
}
