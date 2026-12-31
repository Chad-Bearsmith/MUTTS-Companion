import {tagCatalog, type LinkSource} from './srd-links'

export function referenceText(text: string, params?: URLSearchParams, context?: string, section = '') {
  return inline(text, {
    origin: params?.get('reader') ?? '',
    chapter: context === 'Flaw' ? 'flaw-tags' : context === 'Reward' ? 'wealth-rewards' : context === 'Skill' ? 'skill-tags' : '',
    section,
  })
}

export function inline(text: string, from: LinkSource, paragraph = text) {
  return text.split(/(\*\*[^*]+\*\*|\[[^\]\n]+\](?:\(tag:[^)\n]*\))?)/g).map((part, i) => {
    // Odd segments are complete tokens. Unclosed markup remains verbatim.
    if (i % 2 && part.startsWith('**')) return <strong key={i}>{inline(part.slice(2, -2), from, paragraph)}</strong>
    if (i % 2 && part.startsWith('[')) {
      const end = part.indexOf(']')
      const label = part.slice(1, end)
      const id = end + 1 < part.length ? part.slice(end + 6, -1) : undefined
      const target = tagCatalog(label, from, paragraph, id)
      if (target) return <a key={i} href={target}>{part.slice(0, end + 1)}</a>
      if (id !== undefined) return part.slice(0, end + 1)
    }
    if (part.includes('Creative Commons Attribution-NonCommercial-ShareAlike 4.0 International License')) return <a key={i} href="https://creativecommons.org/licenses/by-nc-sa/4.0/">{part}</a>
    return part
  })
}
