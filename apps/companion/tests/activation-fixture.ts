import { emptySheet, type ManualTag, type Skill } from '@mutts/core/domain/sheet'
import { emptyPlay } from '@mutts/core/domain/play'
import { coreReference, resolveCorePlay } from '../src/library/core.ts'
import { makeTag } from '../src/library/stunting.ts'

export function tag(id: string, vars: Record<string,string> = {}) {
  return makeTag(coreReference.tags.find(t => t.id === id)!, vars, crypto.randomUUID())
}

export function example(restriction: ManualTag = tag('restriction.exhausting-n',{N:'2'})) {
  const sheet = emptySheet()
  const wrapper = { ...tag('restriction.x-activation',{X:restriction.label}), nestedTag:restriction, creditConfirmed:true }
  const passive = (name: string, ...tags: ManualTag[]): Skill => ({
    id: crypto.randomUUID(), name, description:'', function:'Passive', buildPoints:100, magnitude:null, remainder:null,
    tags:[tag('unique.activated'),tag('boon.reduce-x',{X:'Fire'}),tag('boon.regenerate'),...tags],
  })
  const ward = passive('Ember Ward')
  const trance = passive('Battle Trance',wrapper)
  sheet.skills = [ward,trance]
  const play = resolveCorePlay(emptyPlay(),sheet)
  play.root.ap = 3
  const now = new Date().toISOString()
  return { id:crypto.randomUUID(), name:'Mara', sheet, play, revision:1, createdAt:now, updatedAt:now }
}
