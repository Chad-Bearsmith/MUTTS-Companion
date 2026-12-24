import { isSkillEntry, itemFileLimit } from '@mutts/core/library/item-exchange'
import type { Definitions } from '@mutts/core/library/text-entry'
import { parseTextItems } from '@mutts/core/library/text-items'
import { resource, sheetLines } from '@mutts/core/library/text-layout'
import { looksLikeZone } from './text-zones.ts'

export type FileType = '' | 'character' | 'enemy' | 'environment' | 'skill' | 'flaw' | 'mixed'

export function isEntryList(type: FileType) {
  return type === 'skill' || type === 'flaw' || type === 'mixed'
}

export function readEntries(source: string[], definitions: Definitions = {}) {
  return parseTextItems(source.join('\n'), () => crypto.randomUUID(), undefined, definitions)
}

export type EntryList = ReturnType<typeof readEntries>
export type EntryRow = EntryList['rows'][number]

export function entryRows(list: EntryList, type: FileType) {
  return list.rows.filter(({entry}) => type === 'mixed' || (type === 'skill' && isSkillEntry(entry)) ||
    (type === 'flaw' && !isSkillEntry(entry)))
}

export function entryType(list: EntryList): FileType {
  const skills = list.rows.filter(row => isSkillEntry(row.entry)).length
  return !list.rows.length ? '' : !skills ? 'flaw' : skills === list.rows.length ? 'skill' : 'mixed'
}

// A rank, numerical totals and the open tab cannot distinguish an Enemy
// from a Character. Only trust explicit, consistent sheet headings.
export function detectTextType(source: string[]): {type: FileType; list?: EntryList} {
  if (looksLikeZone(source)) return { type: 'environment' }
  const lines = sheetLines(source, {})
  const headers = lines.filter(line => line.header)
  if (headers.length) {
    if (headers.every(line => /^character name\s*:/i.test(line.raw.trim()))) return {type:'character'}
    if (headers.every(line => /^enemy name\s*:/i.test(line.raw.trim()))) return {type:'enemy'}
    return {type:''}
  }
  if (lines.some(line => resource.test(line.text))) return {type:''}
  const list = readEntries(source)
  return { type: entryType(list), list }
}

export async function readTextSource(file: Blob) {
  if (file.size > itemFileLimit) throw new Error('Choose a TXT file of 32 MiB or less.')
  return new TextDecoder('utf-8', { fatal:true }).decode(await file.arrayBuffer()).split(/\r\n?|\n/)
}

// Blank only imported blocks. Leave section headings and line numbers intact
// so excluded entries keep their Function, Tag choices and checkbox state.
export function remainingSource(source: string[], list: EntryList, saved: Set<string>) {
  const lines = sheetLines(source, {}, true)
  const remaining = [...source]
  for (const [i,row] of list.rows.entries()) {
    if (!saved.has(row.entry.id)) continue
    const end = (list.rows[i+1]?.line ?? source.length + 1) - 1
    for (let n = row.line - 1; n < end; n++) if (lines[n].text) remaining[n] = ''
  }
  return list.rows.every(row => saved.has(row.entry.id)) ? [] : remaining
}
