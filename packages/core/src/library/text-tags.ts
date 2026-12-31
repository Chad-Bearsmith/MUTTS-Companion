import { incompleteWhen } from './when-variables.ts'
import { bareName } from '../domain/bound-name.ts'
import { modifierFunctions } from '@mutts/core/domain/sheet'
import type { ManualTag, TagCategory } from '@mutts/core/domain/sheet'
import { officialCharges } from '@mutts/data'
import { hasTagBinding, isReferenceTag, tagSnapshot } from '@mutts/core/library/reference'
import type { ReferenceTag } from '@mutts/core/library/reference'
import { usesNestedCost } from '@mutts/core/library/build-cost'
import { coreReference, currentRestriction, currentBinding } from './official-rules.ts'

const { manifest, tags } = coreReference
const attribution = [manifest.source.title, manifest.source.attribution, manifest.source.license].filter(Boolean).join(' · ')
const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const patterns = tags.map(definition => {
  const parts = definition.label.split(/(\(N×10\)|\b[NXYZ]\b)/)
  const slots = parts.filter((_, index) => index % 2 === 1)
  const expression = parts.map((part, index) => index % 2 === 0 ? escape(part) : part.includes('N') ? '(N|\\d+)' : '(.+?)').join('')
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
  nextId: () => string, depth = 0, referenced = false): ManualTag[] {
  const text = currentRestriction(raw.trim()).replace(/^Unreducable$/i, 'Unreducible').replace(/^Self-Only$/i, 'Self Only').replace(/^1 Charge$/i, '1 Charges').replace(/^1 Use$/i, '1 Uses')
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
      return value !== undefined && (p.kind !== 'integer' || referenced && value.toUpperCase() === 'N' || (Number.isSafeInteger(Number(value)) &&
        (p.minimum === null || Number(value) >= p.minimum) && (p.maximum === null || Number(value) <= p.maximum)))
    })
    if (!valid) continue
    let nested: ManualTag[] = []
    const binding=variables.find(v=>v.name==='X')
    if(binding)binding.value=currentBinding(definition.id,binding.value)
    const x = binding?.value
    if (x) {
      const kinds = knownKinds(x, named)
      const parameter = definition.parameters.find(p => p.name === 'X')
      if (definition.id.endsWith('-x-function') && !modifierFunctions.some(k => k.toLowerCase() === x.toLowerCase())) continue
      if (definition.id.endsWith('-x-universal-or-category') && !/^(health|stamina)$/i.test(x) &&
        !['Trigger', 'Effect', 'Opposition', 'Expertise'].some(k => kinds.has(k))) continue
      if (parameter?.kind === 'tag') {
        if (incompleteWhen(x)) continue
        if (usesNestedCost(definition.id) && depth < 8) {
          nested = textTagCandidates(x, t => parameter.categories.includes(t.category) && t.contexts.includes('Skill'), named, nextId, depth + 1, referenced)
          if (!nested.length && parameter.categories.length === 1 && (parameter.categories[0] === 'Boon' || parameter.categories[0] === 'Bane') &&
            kinds.has(parameter.categories[0])) nested = [namedCondition(x, parameter.categories[0], nextId)]
        }
        if (!nested.length && !parameter.categories.some(k => kinds.has(k))) {
          // SRD Tag Variables. A reference can leave N open, but a priced
          // wrapper still requires a concrete value. Keep X as editable text.
          if (usesNestedCost(definition.id) || depth >= 8 ||
              !printedTag(x, parameter.categories, depth + 1)) continue
        }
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

// Resolve a text-only reference with the same specificity and category rules
// as TXT import. These transient IDs are never persisted as sheet entries.
export function printedTag(value: string, categories: readonly string[], depth = 0): ManualTag | undefined {
  const text = bareName(value)
  if (!text || text.length > 256 || depth > 8 || incompleteWhen(text)) return
  const matches = textTagCandidates(text, t => categories.includes(t.category) && t.contexts.includes('Skill') &&
    t.label !== 'Z', new Map(), () => 'reference', depth, true)
  return matches.length === 1 ? matches[0] : undefined
}
