import type { SheetLayout } from './sheet-layout.ts'
import type { PackLock } from './sheet.ts'

export interface SheetTypeDefinition {
  id: string
  name: string
  plural: string
  base: 'character' | 'enemy'
  layout?: SheetLayout
}

export type SheetType = 'enemy' | (PackLock & { definition: SheetTypeDefinition })
export const enemyTiers = ['Basic', 'Heroic', 'Legendary', 'Mythic'] as const
export const enemyThreats = ['Foe', 'Elite', 'Boss'] as const
export interface EnemyProfile {
  tier: typeof enemyTiers[number]
  threat: typeof enemyThreats[number]
}

export const creationPackages = [
  'Flexible Basic Package', 'Flexible Heroic Package', 'Flexible Legendary Package',
  'Well-Rounded Basic Package', 'Well-Rounded Heroic Package', 'Well-Rounded Legendary Package',
] as const
export type CreationPackage = typeof creationPackages[number]

export function isEnemy(type?: SheetType) {
  return type === 'enemy' || (typeof type === 'object' && type.definition.base === 'enemy')
}

export function sheetTypeKey(type?: SheetType) {
  return typeof type === 'object' ? `${type.packId}/${type.definition.id}` : type ?? 'character'
}

export function sheetTypeOptionKey(type?: SheetType) {
  return typeof type === 'object' ? `${sheetTypeKey(type)}@${type.contentVersion}/${type.rulesRevision}` : sheetTypeKey(type)
}

export function sheetTypeName(type?: SheetType) {
  return typeof type === 'object' ? type.definition.name : type === 'enemy' ? 'Enemy' : 'Character'
}

export function sheetTypePlural(type?: SheetType) {
  return typeof type === 'object' ? type.definition.plural : type === 'enemy' ? 'Enemies' : 'Characters'
}
