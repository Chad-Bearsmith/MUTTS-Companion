import { nativeZoneRecord } from '@mutts/core/library/environment-exchange'
import { isId } from '@mutts/core/domain/sheet-validation'

export async function digest(value) {
  const bytes = await crypto.subtle.digest('SHA-256',new globalThis.TextEncoder().encode(value))
  return Array.from(new Uint8Array(bytes),n=>n.toString(16).padStart(2,'0')).join('')
}
export async function zoneId(doc) {
  const imported = doc.getFlag('mutts','zoneId')
  if (isId(imported)) return imported
  const hex = await digest([globalThis.game.world.id,doc.id,'environment'].join('/'))
  return [hex.slice(0,8),hex.slice(8,12),'4'+hex.slice(13,16),'8'+hex.slice(17,20),hex.slice(20,32)].join('-')
}

export async function zoneRecord(doc) {
  return nativeZoneRecord(doc.toObject(), await zoneId(doc), () => crypto.randomUUID())
}
