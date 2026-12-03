import { slug } from '@mutts/data/rulebook'
import type { chapterSections } from '@mutts/data/rulebook'

type Chapter = { id: string; title: string; sections: ReturnType<typeof chapterSections> }

function plain(text: string) {
  return text.replace(/^(?:> )+/, '').replace(/^::(?:formula|example) /, '')
    .replace(/\[([^\]\n]+)\]\(tag:[^ )\n]+\)/g, '[$1]').replaceAll('**', '').replace(/^•\s+/, '').trim()
}

export function exampleEntry(sectionId: string, line: string, used?: Set<string>) {
  const source = line.trim().replace(/^(?:> )+/, '')
  if (!/^(?:\*\*• |• \*\*)/.test(source)) return
  const title = /^(?:\d+\s+)?([^[]+?)\s+\[(?:Action|Reaction|Passive|Independent|Expertise|Flaw|Universal)\]/.exec(plain(source))?.[1].trim()
  if (!title) return
  const base = sectionId + '-example-' + slug(title)
  let id = base
  for (let n = 2; used?.has(id); n++) id = base + '-' + n
  used?.add(id)
  return { title, id }
}

type Destination = { id: string; title: string; chapter: string; chapterTitle: string; alias: string; prose: string }

export function indexRulebook(book: Chapter[]) {
  const records: Destination[] = []
  for (const chapter of book) {
    for (const [index, section] of chapter.sections.entries()) {
      const sectionRecord = { id: section.id, title: section.title || chapter.title, alias: index === 0 ? chapter.title : '',
        chapter: chapter.id, chapterTitle: chapter.title, prose: '' }
      records.push(sectionRecord)
      const used = new Set<string>()
      let current = sectionRecord
      for (const paragraph of section.paragraphs) {
        for (const line of paragraph.split('\n')) {
          const text = plain(line)
          if (text === '---') { current = sectionRecord; continue }
          const example = exampleEntry(section.id, line, used)
          if (example) {
            current = { ...sectionRecord, ...example, alias: '', prose: '' }
            records.push(current)
          }
          current.prose += (current.prose ? ' ' : '') + text
        }
      }
    }
  }
  return records
}

function titleRank(title: string, term: string) {
  const name = title.trim().toLowerCase().replace(/:$/, '')
  if (name === term) return 0
  if (name.startsWith(term)) return 1
  if (name.includes(term)) return 2
  return 3
}

export function searchRulebook(records: Destination[], query: string) {
  const term = query.trim().toLowerCase()
  if (!term) return []
  return records.flatMap(record => {
    const rank = Math.min(titleRank(record.title, term), titleRank(record.alias, term))
    const match = record.prose.toLowerCase().indexOf(term)
    if (rank === 3 && match === -1) return []
    const start = Math.max(0, match - 35)
    const excerpt = (start ? '…' : '') + record.prose.slice(start, start + 120) + (start + 120 < record.prose.length ? '…' : '')
    return [{ ...record, rank, excerpt }]
  }).sort((a, b) => a.rank - b.rank)
}
