import { allowedInZone } from '../domain/environment.ts'
import { categoryOrder, emptyIndependentBuild } from '../domain/sheet.ts'
import type { ManualTag } from '../domain/sheet.ts'
import { coreConditions } from './official-rules.ts'
import { canUseTagDefinition } from './reference.ts'
import { namedCondition, textTagCandidates } from './text-tags.ts'
import type { ConditionNames } from './text-tags.ts'
import { entryKinds } from './text-layout.ts'
import type { BuildEntry } from './item-exchange.ts'

export type Definitions = Record<string, string>
export interface TagChoice {
  key: string
  label: string
  options: { id: string; label: string }[]
  selected: string
}

function option(tag: ManualTag, flaw: boolean): { id: string; label: string } {
  const ref = tag.reference!
  const id = ref.definitionId
  const binding = id.endsWith('-x-function') ? 'Function' :
    id.endsWith('-x-universal-or-category') ? 'Universal or Category' :
    id.endsWith('-x-damage-bane-boon') ? 'Damage, Bane or Boon' :
    id.startsWith('flaw-bane.') ? 'Specific Skill' : tag.category
  const cost = ref.snapshot.printedCost.replace('BP or Flaw Points', flaw ? 'FP' : 'BP').replace('Flaw Points', 'FP')
  const nested = tag.nestedTag && option(tag.nestedTag, flaw)
  return { id: id + (nested ? '/' + nested.id : ''), label: binding + ' · ' + cost + (nested ? ' / ' + nested.label : '') }
}

const brackets = /\[([^[\]]+)\]/g

export function conditionNames(lines: { text: string }[]) {
  const named: ConditionNames = new Map()
  for (const { text: line } of lines) {
    for (const [, label] of line.matchAll(brackets)) {
      const condition = /^(.+?)\s+(Bane|Boon)$/i.exec(label)
      if (!condition || coreConditions.conditions.some(c => !allowedInZone(c.id) && c.label.toLowerCase() === label.toLowerCase())) continue
      const key = condition[1].trim().toLowerCase()
      const kinds = named.get(key) ?? new Set()
      kinds.add(condition[2].toLowerCase() === 'bane' ? 'Bane' : 'Boon')
      named.set(key, kinds)
    }
  }
  return named
}

export function readTextEntry(input: { text: string; investment?: number }, n: number, named: ConditionNames,
  nextId: () => string, definitions: Definitions) {
  const { text } = input
  const notes: string[] = []
  const choices: TagChoice[] = []
  const labels = [...text.matchAll(brackets)]
  const functionLabel = labels.find(([, label]) => entryKinds.some(f => f.toLowerCase() === label.toLowerCase()))
  const kind = entryKinds.find(f => f.toLowerCase() === functionLabel?.[1].toLowerCase())
  const prefix = text.slice(0, labels[0]?.index)
  const title = /^(?:(\d+)(?:\s*\((\d+)\))?\s+)?(.+?)\s*$/.exec(prefix)
  if (!functionLabel || !kind || !title || !title[3].trim()) return
  const magnitude = /\bMagnitude\s+(\d+)\b/i.exec(text.slice(functionLabel.index))
  const fixed = kind === 'Passive' || kind === 'Flaw'
  const amount = input.investment ?? (fixed ? magnitude?.[1] : title[1])
  if (amount === undefined || !Number.isSafeInteger(Number(amount))) return
  const rank = labels.find(([, label]) => /\sRank$/i.test(label))
  const name = rank ? title[3].trim() + ' ' + rank[0] : title[3].trim()
  const entry = { id: nextId(), name, description: '', tags: [] as ManualTag[] }
  // Return unrecognized lines for review instead of discarding extra fields.
  const remainder = text.slice(prefix.length).replace(brackets, '').replace(/\bMagnitude\s+\d+\b/i, '').replace(/[\s–—-]/g, '')
  if (remainder) return
  let bane: ManualTag | null = null
  for (const token of labels) {
    if (token === functionLabel || token === rank) continue
    const raw = token[1].trim()
    if (!raw) return
    const afterMagnitude = magnitude && token.index > functionLabel.index + magnitude.index
    const condition = kind === 'Flaw' && afterMagnitude ? 'Bane' : kind === 'Passive' && afterMagnitude ? 'Boon' : undefined
    const categories = kind === 'Flaw' ? ['Flaw', 'Bane'] as const : categoryOrder[kind]
    const matches = textTagCandidates(raw, t => canUseTagDefinition(t, categories, kind === 'Flaw' ? undefined : kind), named, nextId)
    let tag = matches[0]
    if (matches.length > 1) {
      const key = n + ':' + token.index + ':' + raw
      const options = matches.map(match => option(match, kind === 'Flaw'))
      const index = options.findIndex(o => o.id === definitions[key])
      choices.push({ key, label: 'Line ' + n + ' · [' + raw + ']', options, selected: options[index]?.id ?? '' })
      if (index < 0) continue
      tag = matches[index]
    }
    if (!tag) {
      const suffix = /\s(Bane|Boon)$/i.exec(raw)?.[1].toLowerCase()
      const declared = named.get(raw.toLowerCase())
      const declaredKind = declared?.size === 1 ? (declared.has('Boon') ? 'Boon' : 'Bane') : undefined
      const custom = suffix ? (suffix === 'boon' ? 'Boon' : 'Bane') : condition ?? declaredKind
      if (custom) tag = namedCondition(raw, custom, nextId)
      else {
        tag = { id: nextId(), label: raw, variables: [], category: null }
        notes.push('Line ' + n + ': [' + raw + '] kept as a manual Tag.')
      }
    }
    if (kind === 'Flaw' && tag.category === 'Bane' && !bane) bane = tag
    else if (kind === 'Flaw' && tag.category !== 'Flaw' && tag.category !== null) {
      entry.description += (entry.description ? '\n' : '') + '[' + raw + ']'
      notes.push('Line ' + n + ': [' + raw + '] kept in the Flaw description. A Flaw has one Bane slot.')
    } else entry.tags.push(tag)
  }
  const points = input.investment ?? null
  const printedValue = points === null ? Number(amount) : null
  const reading = name + ' · ' + kind + ' · ' + (points === null ? (fixed ? 'Magnitude ' : 'Total ') + amount : points + (kind === 'Flaw' ? ' FP' : ' BP'))
  const build: BuildEntry = kind === 'Flaw'
    ? { ...entry, magnitude: printedValue, flawPoints: points, bane }
    : kind === 'Passive'
      ? { ...entry, function: kind, buildPoints: points, magnitude: printedValue, remainder: null }
      : { ...entry, function: kind, buildPoints: points, total: printedValue }
  const printed = !fixed && title[2] && 'function' in build
    ? { name, base: Number(amount), adjusted: Number(title[2]), identity: build } : undefined
  return { entry: build, reading, printed, notes, choices }
}

export function indentation(raw: string) {
  return /^\s*/.exec(raw)![0].replace(/\t/g, '    ').length
}

export function appendIndented(parent: BuildEntry, child: BuildEntry) {
  if (!('function' in parent) || parent.function !== 'Independent') return 'root'
  if ('function' in child && child.function === 'Independent') return 'invalid'
  const build = parent.entity ??= emptyIndependentBuild()
  if ('function' in child) build.skills.push(child)
  else build.flaws.push(child)
  return 'child'
}
