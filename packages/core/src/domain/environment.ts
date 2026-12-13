// Environmental Effects → Creating Environmental Zones. These modify the occupant only.
const personal = new Set([
  'condition.bane.amplify-environmental-bane',
  'condition.bane.reduce-environmental-boon',
  'condition.boon.amplify-environmental-boon',
  'condition.boon.reduce-environmental-bane',
])

export function allowedInZone(id: string) {
  return !personal.has(id)
}
