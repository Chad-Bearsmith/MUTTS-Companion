import type { BackupZone } from '@mutts/core/domain/backup'
import { effectDisplayName } from '@mutts/core/domain/bound-name'
import { conditionTargetKind, skillTargets } from '@mutts/core/library/automatic-play'
import { packLockKey } from '@mutts/core/domain/sheet'
import { corePin } from '@mutts/core/library/official-rules'
import { coreConditions, coreReference } from './core.ts'
import { environmentalEffect } from './environment.ts'

const coverageLine = /^combat\s+zones?\s*:\s*(.*)$/i
const magnitudeLine = /^(?:(Bane|Boon)\s*:\s*)?Magnitude\s*:?\s*(\d+)\s+\[([^\]]+)\]$/i
const interactibleLine = /^interact(?:i|a)ble\s*(?::\s*(yes|no|true|false))?$/i
const segments = (line: string) => line.trim().replace(/^[•*-]\s*/, '').split(/\s+[–—-]\s+(?=(?:Combat\s+Zones?|Magnitude|Bane|Boon|Interact[ia]ble)\b)/i)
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

function readCondition(label: string, magnitude: number, kind?: string) {
  const options = coreConditions.conditions.filter(def => !kind || fold(def.kind) === fold(kind))
  const exact = options.filter(def => fold(def.label) === fold(label))
  const matches = exact.length ? exact.map(def => ({def, variable:''})) : options.flatMap(def => {
    const parts = def.label.split(/\b[XZ]\b/)
    if (parts.length !== 2) return []
    const [start,end] = parts
    if (!fold(label).startsWith(start.toLowerCase()) || !fold(label).endsWith(end.toLowerCase())) return []
    const variable = label.slice(start.length, end.length ? -end.length : undefined).trim()
    return variable ? [{def,variable}] : []
  })
  if (matches.length !== 1) throw new Error('Unknown or ambiguous condition [' + label + '].')
  const {def,variable} = matches[0]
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
          if (/^(?:combat\s+zones?|magnitude|bane|boon|interactible)\b/i.test(part) || /^\s*[•*]/.test(line)) throw new Error('Unrecognized zone field: ' + part)
          finish()
          zone = {id:priorIds.get(part)?.shift() ?? crypto.randomUUID(),name:part,coverage:[],interactible:false,effects:[]}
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
