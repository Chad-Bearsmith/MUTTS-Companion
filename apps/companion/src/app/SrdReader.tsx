import { ActionButton } from './ActionButton'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { SheetIcon } from './SheetIcon'
import { exampleEntry, indexRulebook, searchRulebook } from './srd-entry-index'
import { chapters, chapterSections } from '@mutts/data/rulebook'
import { headingCatalog, tagCatalog } from './srd-links'
import type { LinkSource } from './srd-links'
import './srd-preview.css'

const reader = '#/srd'
const paragraphStyle = /^::(formula|example) /
const listMarker = /^(\*\*)?(?:• |([1-9]\d{0,8})\. )/
const book = chapters.map(chapter => {
  // Isolate divider lines so they can sit directly between paragraphs, lists or headings.
  const body = chapter.body.replaceAll('\r\n', '\n').replace(/^[ \t]*---[ \t]*$/gm, '\n\n---\n\n')
  return { ...chapter, sections: chapterSections({ ...chapter, body: body.replace(/^\n+|\n+$/g, '') }) }
})
const searchIndex = indexRulebook(book)
const positions = new Map<string, number>()
const href = (chapter: string, section?: string) => reader + '/' + chapter + (section ? '/' + section : '')
function inline(text: string, from: LinkSource, paragraph = text) {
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

function Paragraphs({ paragraphs, from, sectionId }: { paragraphs: string[]; from: LinkSource; sectionId: string }) {
  // An indented block belongs to the preceding list item when there is one.
  // Otherwise it remains an explicitly inset group at its place in the prose.
  const items = paragraphs.flatMap(text => text.split(/\n(?=(?:> |(?:\*\*)?(?:• |[1-9]\d{0,8}\. )))/))
  const exampleIds = new Set<string>()
  function renderBlocks(lines: string[], nested = false) {
    const blocks = []
    let i = 0
    function takeNested() {
      const children = []
      while (i < lines.length && lines[i].startsWith('> ')) children.push(lines[i++].slice(2))
      return children
    }
    while (i < lines.length) {
      const first = i
      const text = lines[i]
      if (!nested && text.startsWith('> ')) {
        blocks.push(<div className="srd-nested" key={first}>{renderBlocks(takeNested(), true)}</div>)
        continue
      }
      let marker = listMarker.exec(text)
      if (!marker) {
        const style = paragraphStyle.exec(text)
        blocks.push(text === '---' ? <hr key={i} /> :
          <p key={i} className={style ? 'srd-' + style[1] : undefined}>{inline(text.slice(style?.[0].length ?? 0), from)}</p>)
        i++
        continue
      }
      const ordered = Boolean(marker[2])
      const List = ordered ? 'ol' : 'ul'
      const rows = []
      while (marker && Boolean(marker[2]) === ordered) {
        const row = i
        const line = lines[i++]
        const entry = exampleEntry(sectionId, line, exampleIds)
        const content = (marker[1] ?? '') + line.slice(marker[0].length)
        const descriptions = []
        if (entry) {
          while (i < lines.length && !listMarker.test(lines[i]) && lines[i] !== '---' && !lines[i].startsWith('> ')) {
            descriptions.push(lines[i++])
          }
        }
        const children = nested ? [] : takeNested()
        rows.push(<li key={row} value={ordered ? Number(marker[2]) : undefined}
          id={entry && 'srd-' + entry.id} tabIndex={entry ? -1 : undefined}>
          {inline(content, from)}{descriptions.length > 0 && renderBlocks(descriptions, true)}
          {children.length > 0 && renderBlocks(children, true)}
        </li>)
        marker = i < lines.length ? listMarker.exec(lines[i]) : null
      }
      const caption = !ordered && rows.length === 1 &&
        (Boolean(exampleEntry(sectionId, text)) || /^(?:\*\*• |• \*\*)[^*]+\*\*$/.test(text))
      blocks.push(<List key={first} className={caption ? 'srd-entry-title' : undefined}>{rows}</List>)
    }
    return blocks
  }
  return <>{renderBlocks(items)}</>
}

function focusPassage(id: string) {
  const passage = document.getElementById('srd-' + id)
  const heading = passage?.querySelector<HTMLElement>(':scope > :is(h1,h2,h3)') ?? passage
  if (!heading) return
  heading.tabIndex = -1
  heading.focus({ preventScroll: true })
}

export default function SrdReader({ hash }: { hash: string }) {
  const [, , chapterId, sectionId] = hash.split('/')
  const chapter = book.find(entry => entry.id === chapterId) ?? book[0]
  const { sections } = chapter
  const slug = sectionId || sections[0].id
  const [expandedPages, setExpandedPages] = useState<Record<string, boolean>>({})
  const [panel, setPanel] = useState<'contents' | 'search' | null>(null)
  const [query, setQuery] = useState('')
  const pendingFocus = useRef(false)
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
      if (pendingFocus.current) {
        focusPassage(slug)
        pendingFocus.current = false
      }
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
    dialog.current?.close()
    setPanel(null)
    positions.delete(next)
    if (next === hash) {
      focusPassage(id ?? sections[0].id)
      if (id) document.getElementById('srd-' + id)?.scrollIntoView()
      else window.scrollTo(0, 0)
    } else {
      pendingFocus.current = true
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
        {!expanded && parent.id === chapter.parent && <small className="srd-current-child" aria-current="location">Reading {chapter.title}</small>}
        {children.length > 0 && expanded && <ul>{children.map(child => <li key={child.id}>{pageLink(child)}</li>)}</ul>}
      </li>
    })}
  </ul></nav>
  const term = query.trim()
  const hits = panel === 'search' ? searchRulebook(searchIndex, term) : []
  const origin = chapter.id + (sectionId ? '/' + sectionId : '')
  function heading(title: string, level: number) {
    const catalog = headingCatalog(title, level, { chapter: chapter.id, section: title, origin })
    return catalog ? <a className="srd-catalog-heading" href={catalog}>{title}<SheetIcon name="Library" /></a> : title
  }
  return <main id="srd-page" tabIndex={-1} className="srd-preview desktop-page" aria-label="Rulebook">
    <div className="srd-tools desktop-inset">
      <span><SheetIcon name="Expertise" /> Rulebook</span>
      <button className="srd-menu" onClick={() => setPanel('contents')}><SheetIcon name="Library" /> Contents</button>
      <ActionButton showLabel icon="Search" label="Search Rules" onClick={() => setPanel('search')} />
    </div>
    <div className="srd-spread">
      <aside className="srd-outline"><h2>Contents</h2>{outline}</aside>
      <article className="srd-prose">
        {sections.map((section) => <section key={section.id} id={'srd-' + section.id}>
          {section.level === 1 ? <h1>{heading(section.title, section.level)}</h1> : section.level === 3 ? <h3>{section.title}</h3> : section.level === 2 ? <h2>{heading(section.title, section.level)}</h2> : null}
          <Paragraphs sectionId={section.id} paragraphs={section.paragraphs} from={{ origin, chapter: chapter.id, section: section.title }} />
        </section>)}
      </article>
    </div>
    <dialog ref={dialog} className="srd-dialog" aria-label={panel === 'search' ? 'Search Rules' : 'Contents'} onClose={() => setPanel(null)}>
      <div className="srd-dialog-controls">
        <header><h2>{panel === 'search' ? 'Search Rules' : 'Contents'}</h2><ActionButton icon="Close" label={panel === 'search' ? 'Close Search Rules' : 'Close Contents'} onClick={() => setPanel(null)} /></header>
        {panel === 'search' && <label>Search the Rulebook<input ref={field} type="search" value={query} onChange={e => setQuery(e.target.value)} /></label>}
        {panel === 'search' && term && <p role="status">{hits.length ? hits.length + (hits.length === 1 ? ' result' : ' results') : 'No matching results'}</p>}
      </div>
      {panel === 'contents' ? <div className="srd-dialog-body">{outline}</div> : <div key={term} className="srd-dialog-body srd-results">{hits.map(hit =>
        <a key={hit.chapter + '/' + hit.id} className="srd-hit" href={href(hit.chapter, hit.id)} onClick={() => jump(href(hit.chapter, hit.id), hit.id)}>
          <strong>{hit.title}</strong>{hit.chapterTitle !== hit.title && <small>{hit.chapterTitle}</small>}{hit.excerpt && <span>{hit.excerpt}</span>}
        </a>)}</div>}
    </dialog>
  </main>
}
