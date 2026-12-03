import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { SheetIcon } from './SheetIcon'
import { chapters, chapterSections } from '@mutts/data/rulebook'
import { coreReference } from '../library/core'
import './srd-preview.css'

const reader = '#/srd'
const paragraphStyle = /^::(formula|example) /
const listMarker = /^(\*\*)?(?:• |([1-9]\d{0,8})\. )/
const book = chapters.map(chapter => {
  // Isolate divider lines so they can sit directly between paragraphs, lists or headings.
  const body = chapter.body.replaceAll('\r\n', '\n').replace(/^[ \t]*---[ \t]*$/gm, '\n\n---\n\n')
  return { ...chapter, sections: chapterSections({ ...chapter, body: body.replace(/^\n+|\n+$/g, '') }) }
})
const positions = new Map<string, number>()
const targets = new Map<string, string>()
for (const tag of coreReference.tags) {
  if (!targets.has(tag.label)) targets.set(tag.label, tag.id)
}
const href = (chapter: string, section?: string) => reader + '/' + chapter + (section ? '/' + section : '')
function inline(text: string, from: string) {
  return text.split(/(\*\*[^*]+\*\*|\[[^\]]+\])/g).map((part, i) => {
    if (part.startsWith('**')) return <strong key={i}>{inline(part.slice(2, -2), from)}</strong>
    const target = part.startsWith('[') && targets.get(part.slice(1, -1))
    if (target) return <a key={i} href={'#/system?entry=' + target + '&reader=' + encodeURIComponent(from)}>{part}</a>
    if (part.includes('Creative Commons Attribution-NonCommercial-ShareAlike 4.0 International License')) return <a key={i} href="https://creativecommons.org/licenses/by-nc-sa/4.0/">{part}</a>
    return part
  })
}

function Paragraphs({ paragraphs, from }: { paragraphs: string[]; from: string }) {
  const blocks = []
  // A single newline can start the next list item or continue the current one.
  const items = paragraphs.flatMap(text => listMarker.test(text)
    ? text.split(/\n(?=(?:\*\*)?(?:• |[1-9]\d{0,8}\. ))/) : [text])
  for (let i = 0; i < items.length;) {
    const text = items[i]
    const marker = listMarker.exec(text)
    if (marker) {
      const ordered = Boolean(marker[2])
      const List = ordered ? 'ol' : 'ul'
      const first = i
      const rows = []
      let next: RegExpExecArray | null = marker
      while (next && Boolean(next[2]) === ordered) {
        const content = (next[1] ?? '') + items[i].slice(next[0].length)
        rows.push(<li key={i} value={ordered ? Number(next[2]) : undefined}>{inline(content, from)}</li>)
        i++
        next = i < items.length ? listMarker.exec(items[i]) : null
      }
      const caption = !ordered && rows.length === 1 && /^\*\*• [^*]+\*\*$/.test(text)
      blocks.push(<List key={first} className={caption ? 'srd-entry-title' : undefined}>{rows}</List>)
    } else {
      const style = paragraphStyle.exec(text)
      blocks.push(text === '---' ? <hr key={i} /> :
        <p key={i} className={style ? 'srd-' + style[1] : undefined}>{inline(text.slice(style?.[0].length ?? 0), from)}</p>)
      i++
    }
  }
  return <>{blocks}</>
}

export default function SrdReader({ hash }: { hash: string }) {
  const [, , chapterId, sectionId] = hash.split('/')
  const chapter = book.find(entry => entry.id === chapterId) ?? book[0]
  const { sections } = chapter
  const slug = sectionId || sections[0].id
  const [expandedPages, setExpandedPages] = useState<Record<string, boolean>>({})
  const [panel, setPanel] = useState<'contents' | 'search' | null>(null)
  const [query, setQuery] = useState('')
  const dialog = useRef<HTMLDialogElement>(null)
  const field = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (panel) { dialog.current?.showModal(); if (panel === 'search') field.current?.focus() }
    else dialog.current?.close()
  }, [panel])
  useLayoutEffect(() => {
    const previous = positions.get(hash)
    let restored = false
    function remember() {
      if (!restored || location.hash !== hash) return
      positions.set(hash, window.scrollY)
      positions.set(href(chapter.id, sectionId), window.scrollY)
    }
    const frame = requestAnimationFrame(() => {
      if (previous !== undefined) window.scrollTo(0, previous)
      else if (slug !== sections[0].id) document.getElementById('srd-' + slug)?.scrollIntoView()
      else window.scrollTo(0, 0)
      restored = true
      remember()
    })
    window.addEventListener('scroll', remember, { passive: true })
    return () => { cancelAnimationFrame(frame); window.removeEventListener('scroll', remember) }
  }, [hash, slug, sections, chapter.id, sectionId])

  function jump(next: string, id?: string) {
    setPanel(null)
    positions.delete(next)
    if (next === hash) {
      if (id) document.getElementById('srd-' + id)?.scrollIntoView()
      else window.scrollTo(0, 0)
    }
  }
  const pageLink = (entry: typeof chapter) => <a href={href(entry.id)}
    aria-current={entry === chapter ? 'page' : undefined} onClick={() => jump(href(entry.id))}>
    <SheetIcon name="Details" />{entry.title}
  </a>
  const outline = <nav className="srd-pages" aria-label="Rulebook Pages"><ul>
    {book.filter(entry => !entry.parent).map(parent => {
      const children = book.filter(entry => entry.parent === parent.id)
      const expanded = expandedPages[parent.id] ?? false
      return <li key={parent.id}>
        <div className="srd-page-row">
          {children.length > 0 && <button type="button" aria-expanded={expanded}
            aria-label={(expanded ? 'Collapse ' : 'Expand ') + parent.title}
            onClick={() => setExpandedPages(previous => ({ ...previous, [parent.id]: !previous[parent.id] }))}>
            <SheetIcon name="Chevron" />
          </button>}
          {pageLink(parent)}
        </div>
        {children.length > 0 && expanded && <ul>{children.map(child => <li key={child.id}>{pageLink(child)}</li>)}</ul>}
      </li>
    })}
  </ul></nav>
  const term = query.trim().toLowerCase()
  const hits = term ? book.flatMap(entry => entry.sections.flatMap((s, i) => {
    const prose = s.paragraphs.filter(text => text !== '---')
      .map(text => text.replace(paragraphStyle, '')).join(' ').replace(/\*\*|• /g, '')
    const at = prose.toLowerCase().indexOf(term)
    if (!s.title.toLowerCase().includes(term) && at < 0 && (i || !entry.title.toLowerCase().includes(term))) return []
    const start = Math.max(0, at - 35)
    return [{ chapter: entry, section: s, excerpt: (start ? '…' : '') + prose.slice(start, start + 120) + (start + 120 < prose.length ? '…' : '') }]
  })) : []
  const origin = chapter.id + (sectionId ? '/' + sectionId : '')
  function heading(title: string, level: number) {
    const catalog = chapter.id === 'banes-boons' && ['Banes', 'Boons'].includes(title) ? '#/system/conditions'
      : ['skill-tags', 'flaw-tags', 'wealth-rewards'].includes(chapter.id) && level === 2 && title.endsWith('Tags') ? '#/system' : null
    return catalog ? <a href={catalog + '?reader=' + encodeURIComponent(origin)}>{title}</a> : title
  }
  return <main id="srd-page" tabIndex={-1} className="srd-preview desktop-page" aria-label="SRD">
    <div className="srd-tools desktop-inset">
      <span><SheetIcon name="Rulebook" /> Rules Document</span>
      <button className="srd-menu" onClick={() => setPanel('contents')}><SheetIcon name="Library" /> Contents</button>
      <button onClick={() => setPanel('search')}><SheetIcon name="Search" /> Search Rules</button>
    </div>
    <div className="srd-spread">
      <aside className="srd-outline"><h2>Contents</h2>{outline}</aside>
      <article className="srd-prose">
        {sections.map((section) => <section key={section.id} id={'srd-' + section.id}>
          {section.level === 1 ? <h1>{section.title}</h1> : section.level === 3 ? <h3>{section.title}</h3> : section.level === 2 ? <h2>{heading(section.title, section.level)}</h2> : null}
          <Paragraphs paragraphs={section.paragraphs} from={origin} />
        </section>)}
      </article>
    </div>
    <dialog ref={dialog} className="srd-dialog" aria-label={panel === 'search' ? 'Search Rules' : 'Contents'} onClose={() => setPanel(null)}>
      <header><h2>{panel === 'search' ? 'Search Rules' : 'Contents'}</h2><button onClick={() => setPanel(null)}>Close</button></header>
      {panel === 'contents' ? <>{outline}</> : <><label>Search the Rulebook<input ref={field} type="search" value={query} onChange={e => setQuery(e.target.value)} /></label>
        {term && <p role="status">{hits.length ? hits.length + (hits.length === 1 ? ' section' : ' sections') : 'No matching sections'}</p>}
        {hits.map(hit => <a key={hit.chapter.id + '/' + hit.section.id} className="srd-hit" href={href(hit.chapter.id, hit.section.id)} onClick={() => jump(href(hit.chapter.id, hit.section.id), hit.section.id)}>
          <strong>{hit.section.title || hit.chapter.title}</strong><small>{hit.chapter.title}</small><span>{hit.excerpt}</span></a>)}</>}
    </dialog>
  </main>
}
