import type { BackupZone } from '@mutts/core/domain/backup'
import { effectDisplayName } from '@mutts/core/domain/bound-name'
import { conditionTargetKind, skillTargets } from '@mutts/core/library/automatic-play'
import { packLockKey } from '@mutts/core/domain/sheet'
import { corePin } from '@mutts/core/library/official-rules'
import { coreConditions, coreReference } from './core.ts'
import { conditionCategories } from './condition-categories.ts'
import { environmentalEffect } from './environment.ts'

const coverageLine = /^combat\s+zones?\s*:\s*(.*)$/i
const magnitudeLine = /^(?:(Bane|Boon)\s*:\s*)?Magnitude\s*:?\s*(\d+)\s+\[([^\]]+)\]$/i
const interactibleLine = /^interact(?:i|a)ble\s*(?::\s*(yes|no|true|false))?$/i
const interactibleMarker = /\s*\[interact[ia]ble\]$/i

function segments(line: string) {
  return line.trim().replace(/^[•*-]\s*/, '')
    .split(/\s+[–—-]\s+(?=(?:Combat\s+Zones?|Magnitude|Bane|Boon|Interact[ia]ble)\b)|(?<=\])\s+(?=Combat\s+Zones?\s*:)/i)
}

const fold = (s: string) => s.trim().toLowerCase()
export function looksLikeZone(source: string[]) {
  return source.some(line => segments(line).some(part => coverageLine.test(part)))
}

function readCoverage(input: string) {
  const compact = input.replace(/([1-5])\s*[-–—]\s*([1-5])/g, (range, a, b) =>
    Number(a) <= Number(b) ? '12345'.slice(Number(a) - 1, Number(b)) : range)
  const digits = compact.replace(/\band\b|[\s,]/gi,'')
  if (!/^[1-5]+$/.test(digits)) throw new Error('Use Combat Zones 1 to 5.')
  return Array.from(digits, Number)
}

function matchCondition(label: string, kind?: string) {
  const options = coreConditions.conditions.filter(def => !kind || fold(def.kind) === fold(kind))
  const name = fold(label)
  const exact = options.filter(def => fold(def.label) === name)
  if (exact.length === 1) return { def: exact[0], variable: '' }

  // Match the most specific named template before considering a custom Z.
  const candidates = options.flatMap(def => {
    const [prefix, suffix] = def.label.split(/\bX\b/)
    if (suffix === undefined || !name.startsWith(prefix.toLowerCase()) || !name.endsWith(suffix.toLowerCase())) return []
    const variable = label.slice(prefix.length, label.length - suffix.length).trim()
    return variable ? [{ def, variable }] : []
  })
  if (!candidates.length && kind && label) {
    const custom = options.find(def => def.label === 'Z')
    if (custom) return { def: custom, variable: label }
  }
  if (candidates.length === 0) throw new Error('Unknown or ambiguous condition [' + label + '].')
  const longest = Math.max(...candidates.map(({ def }) => def.label.length))
  const matches = candidates.filter(({ def }) => def.label.length === longest)
  if (matches.length === 1) return matches[0]

  // Amplify and Reduce can be either kind, depending on the affected Tag.
  const bound = matches.filter(({ def, variable }) => {
    const categories = conditionCategories[def.id]
    if (!categories) return false
    const binding = fold(variable)
    return coreReference.tags.some(tag => categories.includes(tag.category) && fold(tag.label) === binding) ||
      coreConditions.conditions.some(condition => categories.includes(condition.kind) && fold(condition.label) === binding)
  })
  if (bound.length === 1) return bound[0]
  throw new Error('Unknown or ambiguous condition [' + label + '].')
}

function readCondition(label: string, magnitude: number, kind?: string) {
  const { def, variable } = matchCondition(label, kind)
  let target: string | undefined
  const targetKind = conditionTargetKind(def.id)
  if (targetKind && variable) {
    const choices: {id:string; label:string}[] = skillTargets([]).filter(t => targetKind !== 'skill' || t.detail === 'Skill')
    if (targetKind !== 'skill') choices.push(...coreReference.tags.filter(t=>t.category!=='Function').map(t=>({
      id:'tag:'+packLockKey(corePin)+'/'+t.id, label:t.label,
    })))
    const found = choices.filter(t => fold(t.label) === fold(variable))
    if (found.length !== 1) throw new Error('Choose an identifiable binding for [' + label + '].')
    target = found[0].id
  }
  return environmentalEffect(def.id, magnitude, variable, target)
}

export function parseTextZones(source: string[], previous: BackupZone[] = []) {
  const priorIds = new Map<string, string[]>()
  for (const zone of previous) {
    const ids = priorIds.get(zone.name) ?? []
    ids.push(zone.id)
    priorIds.set(zone.name, ids)
  }
  const zones: BackupZone[] = [], messages: string[] = []
  const starts: Record<string,number> = {}
  let zone: BackupZone | undefined, hasField = false
  function finish() {
    if (zone && !hasField) messages.push(zone.name + ' has no recognized zone fields.')
  }
  source.forEach((line, index) => {
    if (!line.trim() || /^[-–—=\s]+$/.test(line)) return
    for (const part of segments(line)) {
      const coverage = part.match(coverageLine), condition = part.match(magnitudeLine), interactible = part.match(interactibleLine)
      try {
        if (coverage || condition || interactible) {
          if (!zone) throw new Error('Enter a zone name before its fields.')
          hasField = true
          if (coverage) {
            zone.coverage = [...new Set([...zone.coverage, ...readCoverage(coverage[1])])].sort()
          } else if (condition) {
            const effect = readCondition(condition[3].trim(), Number(condition[2]), condition[1])
            if (zone.effects.some(e => e.kind === effect.kind && effectDisplayName(e) === effectDisplayName(effect))) throw new Error('Duplicate environmental source.')
            zone.effects.push(effect)
          } else zone.interactible = !/^(no|false)$/i.test(interactible![1] ?? '')
        } else {
          const name = part.replace(interactibleMarker, '').trim()
          if (!name || /^(?:combat\s+zones?|magnitude|bane|boon|interactible)\b/i.test(part)) {
            throw new Error('Unrecognized zone field: ' + part)
          }
          finish()
          zone = {
            id: priorIds.get(name)?.shift() ?? crypto.randomUUID(),
            name, coverage: [], interactible: interactibleMarker.test(part), effects: [],
          }
          starts[zone.id] = index
          zones.push(zone)
          hasField = false
        }
      } catch (e) { messages.push('Line ' + (index + 1) + ': ' + (e as Error).message) }
    }
  })
  finish()
  return {zones,messages,starts}
}
