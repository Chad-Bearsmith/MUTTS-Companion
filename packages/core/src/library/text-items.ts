import {displayBuild} from './library-selection.ts'
import { emptySheet } from '../domain/sheet.ts'
import { isSkillEntry, importItems, itemSummary } from './item-exchange.ts'
import type { BuildEntry, EntryKind } from './item-exchange.ts'
import { appendIndented, conditionNames, indentation, readTextEntry } from './text-entry.ts'
import type { Definitions, TagChoice } from './text-entry.ts'
import { deriveTextInvestments } from './text-investment.ts'
import { resource, sheetLines } from './text-layout.ts'

export const itemAccept = '.json,application/json,.txt,text/plain'

interface TextRow {
  line: number
  entry: BuildEntry
  choices: TagChoice[]
  notes: string[]
}

export function textDetails(entry: BuildEntry) {
  const lines = entry.description ? [entry.description] : []
  if (isSkillEntry(entry) && entry.function === 'Independent' && entry.entity) {
    for (const child of displayBuild(entry.entity)) {
      const { description, points } = itemSummary(child)
      lines.push([child.name, points, description, child.description].filter(Boolean).join(' · '))
    }
  }
  return lines
}

// TXT entries have no sheet heading. Only an Independent can own indented
// builds. Keep each such build together for selection, validation and copying.
export function parseTextItems(text: string, nextId: () => string, kind?: EntryKind, definitions: Definitions = {}) {
  const source = text.replace(/^\uFEFF/, '').split(/\r\n?|\n/)
  const lines = sheetLines(source, {}, true)
  const named = conditionNames(lines)
  const errors: string[] = []
  const roots: TextRow[] = []
  let root: TextRow | undefined
  let last: BuildEntry | undefined
  let rootIndent = 0
  for (const [index, input] of lines.entries()) {
    const line = index + 1
    const raw = input.raw.trim()
    if (!input.text.trim()) continue
    if (/^[-–—=]{3,}$/.test(raw)) { root = last = undefined; continue }
    const parsed = !input.unresolved && !input.details && !/^(?:description|notes?):/i.test(input.text) &&
      readTextEntry(input, line, named, nextId, definitions)
    if (!parsed) {
      const prose = input.details || /^(?:description|notes?):/i.test(input.text) ||
        (!input.unresolved && !resource.test(input.text) && !/[[\]|]|^\d+\s|\bMagnitude\s+\d/i.test(input.text))
      if (last && prose) {
        const description = input.text.trim().replace(/^(?:description|notes?):\s*/i, '')
        last.description = [last.description, description].filter(Boolean).join('\n')
      } else errors.push('Line ' + line + ' · Check the name, Function and printed value or points.')
      continue
    }
    const { entry, choices, notes, printed } = parsed
    if (printed) notes.push(entry.name + ' uses the base total of ' + printed.base + '. Adjustments depend on the destination.')
    const indent = indentation(input.raw)
    const placement = root && indent > rootIndent ? appendIndented(root.entry, entry) : 'root'
    if (placement === 'invalid') { errors.push('Line ' + line + ' · An Independent cannot own another Independent.'); continue }
    if (root && placement === 'child') {
      root.choices.push(...choices)
      root.notes.push(...notes)
    } else {
      root = { entry, line, choices, notes }
      roots.push(root)
      rootIndent = indent
    }
    last = entry
  }
  const rows = roots.filter(r => !kind || isSkillEntry(r.entry) === (kind === 'skills'))
  if (!rows.length && !errors.length) errors.push('No ' + (kind === 'skills' ? 'Skills' : kind === 'flaws' ? 'Flaws' : 'Skills or Flaws') + ' found.')
  for (const row of rows) {
    if (row.choices.some(c => !c.selected)) continue
    const sheet = emptySheet()
    if (isSkillEntry(row.entry)) sheet.skills.push(row.entry)
    else sheet.flaws.push(row.entry)
    row.notes.push(...deriveTextInvestments(sheet))
    // Match the validation and approval defaults used by JSON imports.
    try {
      const file = importItems([row.entry])
      row.entry = file.skills[0] ?? file.flaws[0]
    } catch (error) { errors.push('Line ' + row.line + ' · ' + (error as Error).message) }
  }
  const skipped = roots.length - rows.length
  const notice = skipped ? 'Skipped ' + skipped + (kind === 'skills' ? ' Flaw' : ' Skill') + (skipped === 1 ? '' : 's') + ' in this list.' : ''
  return { rows, errors, notice }
}
