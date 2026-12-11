import type { ReferenceTag } from '@mutts/core/library/reference'

// See Banes & Boons → Banes and Boons for the X binding in each condition.
export const conditionCategories: Partial<Record<string, readonly ReferenceTag['category'][]>> = {
  'condition.bane.amplify-x': ['Damage', 'Bane'],
  'condition.bane.amplify-remove-x': ['Boon'],
  'condition.bane.erase-x': ['Boon'],
  'condition.bane.inactivate-x': ['Boon'],
  'condition.bane.recurring-x': ['Damage'],
  'condition.bane.reduce-x': ['Boon'],
  'condition.bane.reduce-remove-x': ['Bane'],
  'condition.boon.amplify-x': ['Boon'],
  'condition.boon.amplify-remove-x': ['Bane'],
  'condition.boon.reduce-x': ['Damage', 'Bane'],
  'condition.boon.reduce-remove-x': ['Boon'],
}
