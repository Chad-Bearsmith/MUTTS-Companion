import { modifierFunctions } from '@mutts/core/domain/sheet'
import type { ManualTag, TagCategory } from '@mutts/core/domain/sheet'
import { officialCharges } from '@mutts/data'
import { hasTagBinding, isReferenceTag, tagSnapshot } from '@mutts/core/library/reference'
import type { ReferenceTag } from '@mutts/core/library/reference'
import { usesNestedCost } from '@mutts/core/library/build-cost'
import { coreReference } from './official-rules.ts'

const { manifest, tags } = coreReference
const attribution = [manifest.source.title, manifest.source.attribution, manifest.source.license].filter(Boolean).join(' · ')
const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const patterns = tags.map(definition => {
  const parts = definition.label.split(/(\(N×10\)|\b[NXZ]\b)/)
  const slots = parts.filter((_, index) => index % 2 === 1)
  const expression = parts.map((part, index) => index % 2 === 0 ? escape(part) : part.includes('N') ? '(\\d+)' : '(.+?)').join('')
  return { definition, slots, regex: new RegExp('^' + expression + '$', 'i'), literals: parts.filter((_, i) => i % 2 === 0).join('').length }
})

export type ConditionNames = Map<string, Set<string>>

function knownKinds(name: string, named: ConditionNames) {
  const key = name.toLowerCase()
  return new Set([...tags.filter(t => t.label.toLowerCase() === key).map(t => t.category), ...(named.get(key) ?? [])])
}

function linked(nextId: () => string, definition: ReferenceTag, variables: ManualTag['variables'], nestedTag?: ManualTag): ManualTag {
  return {
    id: nextId(), label: definition.label, category: definition.category as TagCategory, variables,
    reference: { packId: manifest.id, contentVersion: manifest.contentVersion, rulesRevision: manifest.rulesRevision,
      definitionId: definition.id, snapshot: tagSnapshot(definition, attribution) },
    ...(nestedTag && { nestedTag }),
  }
}

export function namedCondition(name: string, kind: 'Bane' | 'Boon', nextId: () => string) {
  const definition = tags.find(t => t.id === (kind === 'Bane' ? 'bane.z-bane' : 'boon.z-boon'))!
  return linked(nextId, definition, [{ name: 'Z', value: name.replace(new RegExp('\\s+' + kind + '$', 'i'), '').trim() }])
}

// Bind printed parameter values to the same definitions the Build picker uses.
// Prefer exact labels, then the most specific template with a compatible X.
export function textTagCandidates(raw: string, eligible: (t: ReferenceTag) => boolean, named: ConditionNames,
  nextId: () => string, depth = 0): ManualTag[] {
  const text = raw.trim().replace(/^Self-Only$/i, 'Self Only').replace(/^1 Charge$/i, '1 Charges')
  const matches: { tag: ManualTag; score: number }[] = []
  for (const { definition, slots, regex, literals } of patterns) {
    if (definition.category === 'Function' || !eligible(definition)) continue
    const groups = regex.exec(text)
    if (!groups) continue
    const variables = slots.map((slot, i) => ({
      name: slot === '(N×10)' ? 'N' : slot, value: slot === '(N×10)' ? String(Number(groups[i + 1]) / 10) : groups[i + 1],
    }))
    const valid = definition.parameters.every(p => {
      const value = variables.find(v => v.name === p.name)?.value
      return value !== undefined && (p.kind !== 'integer' || (Number.isSafeInteger(Number(value)) &&
        (p.minimum === null || Number(value) >= p.minimum) && (p.maximum === null || Number(value) <= p.maximum)))
    })
    if (!valid) continue
    let nested: ManualTag[] = []
    const x = variables.find(v => v.name === 'X')?.value
    if (x) {
      const kinds = knownKinds(x, named)
      const parameter = definition.parameters.find(p => p.name === 'X')
      if (definition.id.endsWith('-x-function') && !modifierFunctions.some(k => k.toLowerCase() === x.toLowerCase())) continue
      if (definition.id.endsWith('-x-universal-or-category') && !/^(health|stamina)$/i.test(x) &&
        !['Trigger', 'Effect', 'Opposition', 'Expertise'].some(k => kinds.has(k))) continue
      if (parameter?.kind === 'tag') {
        if (usesNestedCost(definition.id) && depth < 8) {
          nested = textTagCandidates(x, t => parameter.categories.includes(t.category) && t.contexts.includes('Skill'), named, nextId, depth + 1)
          if (!nested.length && parameter.categories.length === 1 && (parameter.categories[0] === 'Boon' || parameter.categories[0] === 'Bane') &&
            kinds.has(parameter.categories[0])) nested = [namedCondition(x, parameter.categories[0], nextId)]
        }
        if (!nested.length && !parameter.categories.some(k => kinds.has(k))) continue
      }
    }
    const score = !slots.length ? 10000 : literals
    if (nested.length) {
      for (const child of nested) matches.push({ tag: linked(nextId, definition, variables, child), score })
    } else matches.push({ tag: linked(nextId, definition, variables), score })
  }
  // A named Skill and a typed Universal binding can have the same printed
  // label but different costs. Preserve all equally specific interpretations.
  if (matches.length) {
    const best = Math.max(...matches.map(m => m.score))
    return matches.filter(m => m.score === best).map(m => m.tag)
  }
  // A TXT exported under an older Charges label or range still binds to the current definition, retaining its printed N.
  for (const previous of [...officialCharges.history.values()].reverse().slice(1)) {
    if (!isReferenceTag(previous, 3) || !eligible(previous)) continue
    const pattern = previous.label.split(/\bN\b/).map(escape).join('(\\d+)')
    const value = new RegExp('^' + pattern + '$', 'i').exec(text)?.[1]
    if (!value || !hasTagBinding(value, previous.parameters[0])) continue
    const current = tags.find(tag => tag.id === previous.id)
    if (current && eligible(current)) return [linked(nextId, current, [{ name: 'N', value }])]
  }
  return []
}
