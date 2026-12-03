import release from './releases/srd.json' with { type: 'json' }

export interface Chapter { id: string; parent: string | null; title: string; body: string }
export const chapters: Chapter[] = release.chapters
export function slug(text: string) {
  return text.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'section'
}

export function chapterSections(chapter: Chapter) {
  const sections: { id: string; title: string; level: number; paragraphs: string[] }[] = []
  const used = new Set<string>()
  for (const block of chapter.body.split(/\n\s*\n/)) {
    const heading = /^(#{1,3}) ([^\n]+)$/.exec(block)
    if (heading || !sections.length) {
      const title = heading?.[2] ?? ''
      const base = title ? slug(title) : chapter.id
      let id = base
      for (let n = 2; used.has(id); n++) id = base + '-' + n
      used.add(id)
      sections.push({ id, title, level: heading?.[1].length ?? 0, paragraphs: [] })
    }
    if (!heading && block.trim()) sections[sections.length - 1].paragraphs.push(block)
  }
  return sections
}

export const releasePin = release.edition ? {
  contentVersion: '1.1.' + release.edition, rulesRevision: release.rulesRevision,
} : null

export const previousRulesRevisions = (release as {previousRulesRevisions?: string[]}).previousRulesRevisions ?? []
