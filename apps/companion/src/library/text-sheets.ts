import type { BackupCharacter } from '@mutts/core/domain/backup'
import { emptyPlay } from '@mutts/core/domain/play'
import { isPlayState } from '@mutts/core/domain/play-validation'
import { emptySheet, sheetPackLocks } from '@mutts/core/domain/sheet'
import type { CharacterSheet } from '@mutts/core/domain/sheet'
import { isCharacterSheet } from '@mutts/core/domain/sheet-validation'
import { modifiedTotal } from '@mutts/core/library/skill-totals'
import type { ModifierSkill } from '@mutts/core/library/skill-totals'
import { conditionCatalogKey, resolveCorePlay } from './core.ts'
import { deriveTextInvestments } from '@mutts/core/library/text-investment'
import type { BuildEntry } from '@mutts/core/library/item-exchange'
import { appendIndented, conditionNames, indentation, readTextEntry } from '@mutts/core/library/text-entry'
import type { Definitions, TagChoice } from '@mutts/core/library/text-entry'

import { rankedHeader, resource, sheetLines } from '@mutts/core/library/text-layout'
import type { LineChoices } from '@mutts/core/library/text-layout'

interface PrintedTotal { name: string; base: number; adjusted: number; identity: ModifierSkill }
export interface TextSheet {
  id: string
  name: string
  sheet: CharacterSheet
  startLine: number
  readings: Record<number, string>
  endLine: number
  notes: string[]
  choices: TagChoice[]
}

function parseBlock(header: string, lines: ReturnType<typeof sheetLines>, first: number, body: number, definitions: Definitions): TextSheet {
  const named = conditionNames(lines)
  const heading = rankedHeader.exec(header)
  const sheet = emptySheet()
  const personalName = heading?.[3]
  const name = personalName ? personalName.trim() + ' [' + heading[2] + ']' : header
  if (personalName) sheet.description = header
  const result: TextSheet = { id: crypto.randomUUID(), name, sheet, startLine: first, endLine: body + lines.length, readings: { [first]: name + ' · Sheet Name' }, notes: [], choices: [] }
  const printed: PrintedTotal[] = []
  const extra: string[] = []
  const preserve = (line: string, n: number) => {
    result.notes.push('Line ' + n + ' kept in Description: ' + line)
    result.readings[n - 1] = 'Kept in Description'
    extra.push(line)
  }

  let root: BuildEntry | undefined
  let last: BuildEntry | undefined
  let rootIndent = 0
  for (const [index, input] of lines.entries()) {
    const n = body + index + 1
    const { raw: line, text } = input
    if (last && !input.details && /^description:/i.test(text)) {
      const description = text.replace(/^description:\s*/i, '')
      last.description = [last.description, description].filter(Boolean).join('\n')
      result.readings[n - 1] = last.name + ' · Description'
      continue
    }
    if (input.unresolved) { preserve(line, n); continue }
    if (input.details) {
      result.readings[n - 1] = 'Description · ' + text
      if (text.trim()) extra.push(text)
      continue
    }
    if (!text) continue
    if (/^[-–—=]{3,}$/.test(text)) { root = last = undefined; continue }
    const stat = resource.exec(text)
    if (stat) {
      root = last = undefined
      const id = stat[3].toLowerCase() === 'health' ? 'health' : 'stamina'
      const base = Number(stat[1])
      if (!Number.isSafeInteger(base) || sheet[id].total !== null) { preserve(line, n); continue }
      result.readings[n - 1] = stat[3] + ' · ' + base
      sheet[id].total = base
      if (stat[2]) printed.push({ name: stat[3], base, adjusted: Number(stat[2]), identity: { id, universal: true } })
      continue
    }
    const parsed = readTextEntry(input, n, named, () => crypto.randomUUID(), definitions)
    if (!parsed) { preserve(line, n); continue }
    const indent = indentation(line)
    const placement = root && indent > rootIndent ? appendIndented(root, parsed.entry) : 'root'
    if (placement === 'invalid') { preserve(line, n); continue }
    last = parsed.entry
    result.readings[n - 1] = parsed.reading
    result.notes.push(...parsed.notes)
    result.choices.push(...parsed.choices)
    if (placement === 'child') {
      result.readings[n - 1] = root?.name + ' · ' + parsed.reading
      if (parsed.printed) result.notes.push(parsed.entry.name + ' uses the printed base total of ' + parsed.printed.base + '.')
      continue
    }
    root = last
    rootIndent = indent
    if ('function' in parsed.entry) sheet.skills.push(parsed.entry)
    else sheet.flaws.push(parsed.entry)
    if (parsed.printed) printed.push(parsed.printed)
  }
  if (result.choices.some(c => !c.selected)) {
    sheet.description = [sheet.description, ...extra].filter(Boolean).join('\n')
    return result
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

export function parseTextSheets(text: string, choices: LineChoices = {}, definitions: Definitions = {}) {
  const source = text.replace(/^\uFEFF/, '').split(/\r\n?|\n/)
  const lines = sheetLines(source, choices)
  const headers = lines.flatMap((line, first) => {
    const name = line.header ?? line.before
    return name ? [{ name, first, body: line.before ? first : first + 1 }] : []
  })
  const sheets = headers.map(({ name, first, body }, i) => parseBlock(name, lines.slice(body, headers[i + 1]?.first), first, body, definitions))
  const preamble = source.slice(0, headers[0]?.first ?? source.length).filter(line => line.trim() && !/^[-–—=\s]+$/.test(line))
  return { sheets, preamble }
}

export function textSheetRecord(draft: TextSheet, type: 'character' | 'enemy'): BackupCharacter {
  if (draft.choices.some(c => !c.selected)) throw new Error('Choose a definition for each ambiguous Tag.')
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
