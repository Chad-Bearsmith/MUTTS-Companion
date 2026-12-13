import { allowedInZone } from '@mutts/core/domain/environment'
import type { BackupCharacter } from '@mutts/core/domain/backup'
import { emptyPlay } from '@mutts/core/domain/play'
import { isPlayState } from '@mutts/core/domain/play-validation'
import { categoryOrder, emptySheet, sheetPackLocks } from '@mutts/core/domain/sheet'
import type { CharacterSheet, Flaw, ManualTag, Skill } from '@mutts/core/domain/sheet'
import { isCharacterSheet } from '@mutts/core/domain/sheet-validation'
import { canUseTagDefinition } from '@mutts/core/library/reference'
import { modifiedTotal } from '@mutts/core/library/skill-totals'
import type { ModifierSkill } from '@mutts/core/library/skill-totals'
import { conditionCatalogKey, coreConditions, resolveCorePlay } from './core.ts'
import { deriveTextInvestments } from './text-investment.ts'
import { matchTextTag, namedCondition } from './text-tags.ts'
import type { ConditionNames } from './text-tags.ts'

import { entryKinds, rankedHeader, resource, sheetLines } from './text-layout.ts'
import type { LineChoices } from './text-layout.ts'

interface PrintedTotal { name: string; base: number; adjusted: number; identity: ModifierSkill }
export interface TextSheet {
  id: string
  name: string
  sheet: CharacterSheet
  startLine: number
  readings: Record<number, string>
  endLine: number
  notes: string[]
}

const brackets = /\[([^[\]]+)\]/g

function parseBlock(header: string, lines: ReturnType<typeof sheetLines>, first: number, body: number): TextSheet {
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
  const heading = rankedHeader.exec(header)
  const sheet = emptySheet()
  const personalName = heading?.[3]
  const name = personalName ? personalName.trim() + ' [' + heading[2] + ']' : header
  if (personalName) sheet.description = header
  const result: TextSheet = { id: crypto.randomUUID(), name, sheet, startLine: first, endLine: body + lines.length, readings: { [first]: name + ' · Sheet Name' }, notes: [] }
  const printed: PrintedTotal[] = []
  const extra: string[] = []
  const preserve = (line: string, n: number) => {
    result.notes.push('Line ' + n + ' kept in Description: ' + line)
    result.readings[n - 1] = 'Kept in Description'
    extra.push(line)
  }

  for (const [index, input] of lines.entries()) {
    const n = body + index + 1
    const { raw: line, text } = input
    if (input.unresolved) { preserve(line, n); continue }
    if (input.details) {
      result.readings[n - 1] = 'Description · ' + text
      if (text.trim()) extra.push(text)
      continue
    }
    if (!text || /^[-–—=]{3,}$/.test(text)) continue
    const stat = resource.exec(text)
    if (stat) {
      const id = stat[3].toLowerCase() === 'health' ? 'health' : 'stamina'
      const base = Number(stat[1])
      if (!Number.isSafeInteger(base) || sheet[id].total !== null) { preserve(line, n); continue }
      result.readings[n - 1] = stat[3] + ' · ' + base
      sheet[id].total = base
      if (stat[2]) printed.push({ name: stat[3], base, adjusted: Number(stat[2]), identity: { id, universal: true } })
      continue
    }
    const labels = [...text.matchAll(brackets)]
    const functionLabel = labels.find(([, label]) => entryKinds.some(f => f.toLowerCase() === label.toLowerCase()))
    const kind = entryKinds.find(f => f.toLowerCase() === functionLabel?.[1].toLowerCase())
    const prefix = text.slice(0, labels[0]?.index)
    const title = /^(?:(\d+)(?:\s*\((\d+)\))?\s+)?(.+?)\s*$/.exec(prefix)
    if (!functionLabel || !kind || !title || !title[3].trim()) { preserve(line, n); continue }
    const magnitude = /\bMagnitude\s+(\d+)\b/i.exec(text.slice(functionLabel.index))
    const fixed = kind === 'Passive' || kind === 'Flaw'
    const amount = input.investment ?? (fixed ? magnitude?.[1] : title[1])
    if (amount === undefined || !Number.isSafeInteger(Number(amount))) { preserve(line, n); continue }
    const rank = labels.find(([, label]) => /\sRank$/i.test(label))
    const name = rank ? title[3].trim() + ' ' + rank[0] : title[3].trim()
    const entry = { id: crypto.randomUUID(), name, description: '', tags: [] as ManualTag[] }
    // Preserve any unexpected prose outside the recognized fields.
    const remainder = text.slice(prefix.length).replace(brackets, '').replace(/\bMagnitude\s+\d+\b/i, '').replace(/[\s–—-]/g, '')
    if (remainder) preserve(line, n)
    let bane: ManualTag | null = null
    for (const token of labels) {
      if (token === functionLabel || token === rank) continue
      const raw = token[1].trim()
      if (!raw) { preserve(line, n); continue }
      const afterMagnitude = magnitude && token.index > functionLabel.index + magnitude.index
      const condition = kind === 'Flaw' && afterMagnitude ? 'Bane' : kind === 'Passive' && afterMagnitude ? 'Boon' : undefined
      const categories = kind === 'Flaw' ? ['Flaw', 'Bane'] as const : categoryOrder[kind]
      let tag = matchTextTag(raw, t => canUseTagDefinition(t, categories, kind === 'Flaw' ? undefined : kind), named)
      if (!tag) {
        const suffix = /\s(Bane|Boon)$/i.exec(raw)?.[1].toLowerCase()
        const declared = named.get(raw.toLowerCase())
        const declaredKind = declared?.size === 1 ? (declared.has('Boon') ? 'Boon' : 'Bane') : undefined
        const custom = suffix ? (suffix === 'boon' ? 'Boon' : 'Bane') : condition ?? declaredKind
        if (custom) tag = namedCondition(raw, custom)
        else {
          tag = { id: crypto.randomUUID(), label: raw, variables: [], category: null }
          result.notes.push('Line ' + n + ': [' + raw + '] kept as a manual Tag.')
        }
      }
      if (kind === 'Flaw' && tag.category === 'Bane' && !bane) bane = tag
      else if (kind === 'Flaw' && tag.category !== 'Flaw' && tag.category !== null) {
        entry.description += (entry.description ? '\n' : '') + '[' + raw + ']'
        result.notes.push('Line ' + n + ': [' + raw + '] kept in the Flaw description. A Flaw has one Bane slot.')
      } else entry.tags.push(tag)
    }
    const points = input.investment ?? null
    const printedValue = points === null ? Number(amount) : null
    result.readings[n - 1] = name + ' · ' + kind + ' · ' + (points === null ? (fixed ? 'Magnitude ' : 'Total ') + amount : points + (kind === 'Flaw' ? ' FP' : ' BP'))
    if (kind === 'Flaw') {
      const flaw: Flaw = { ...entry, magnitude: printedValue, flawPoints: points, bane }
      sheet.flaws.push(flaw)
    } else {
      const skill: Skill = kind === 'Passive'
        ? { ...entry, function: kind, buildPoints: points, magnitude: printedValue, remainder: null }
        : { ...entry, function: kind, buildPoints: points, total: printedValue }
      sheet.skills.push(skill)
      if (!fixed && title[2]) printed.push({ name: entry.name, base: Number(amount), adjusted: Number(title[2]), identity: skill })
    }
  }
  result.notes.push(...deriveTextInvestments(sheet))
  const play = resolveCorePlay(emptyPlay(), sheet)
  for (const { name, base, adjusted, identity } of printed) {
    const current = modifiedTotal(base, identity, play.root.effects, conditionCatalogKey).total
    if (current !== adjusted) {
      const note = name + ' prints ' + base + '(' + adjusted + '); the sheet calculates ' + (current ?? '—') + '.'
      result.notes.push(note)
      extra.push(note)
    }
  }
  sheet.description = [sheet.description, ...extra].filter(Boolean).join('\n')
  return result
}

export function parseTextSheets(text: string, choices: LineChoices = {}) {
  const source = text.replace(/^\uFEFF/, '').split(/\r\n?|\n/)
  const lines = sheetLines(source, choices)
  const headers = lines.flatMap((line, first) => {
    const name = line.header ?? line.before
    return name ? [{ name, first, body: line.before ? first : first + 1 }] : []
  })
  const sheets = headers.map(({ name, first, body }, i) => parseBlock(name, lines.slice(body, headers[i + 1]?.first), first, body))
  const preamble = source.slice(0, headers[0]?.first ?? source.length).filter(line => line.trim() && !/^[-–—=\s]+$/.test(line))
  return { sheets, preamble }
}

export function textSheetRecord(draft: TextSheet, type: 'character' | 'enemy'): BackupCharacter {
  const sheet = type === 'enemy' ? {
    ...draft.sheet,
    sheetType: 'enemy' as const,
    enemyProfile: draft.sheet.enemyProfile ?? {
      tier: 'Basic' as const,
      threat: 'Foe' as const
    }
  } : draft.sheet
  const play = resolveCorePlay(emptyPlay(), sheet)
  if (!isCharacterSheet(sheet) || !isPlayState(play, sheet)) throw new Error('Check the sheet data for ' + draft.name + '.')
  const now = new Date().toISOString()
  return { id: draft.id, name: draft.name, sheet, play, packLocks: sheetPackLocks(sheet), rulesRevision: null, createdAt: now, updatedAt: now }
}
