import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { SheetIcon } from './SheetIcon'
import sections from './damage-and-defeat.preview.json'
import './srd-preview.css'

const reader = '#/srd-preview'
const positions = new Map<string, number>()
const targets: Record<string, string> = {
  '[Recover]': 'effect.recover', '[Regenerate]': 'boon.regenerate', '[Passive]': 'function.passive', '[Bolster]': 'effect.bolster',
}

function inline(text: string, from: string) {
  return text.split(/(\*\*[^*]+\*\*|\[[^\]]+\])/g).map((part, i) => {
    if (part.startsWith('**')) return <strong key={i}>{inline(part.slice(2, -2), from)}</strong>
    if (targets[part]) return <a key={i} href={'#/system?entry=' + targets[part] + '&reader=' + from}>{part}</a>
    return part
  })
}

function Paragraphs({ paragraphs, from }: { paragraphs: string[]; from: string }) {
  const blocks = []
  for (let i = 0; i < paragraphs.length; i++) {
    const text = paragraphs[i]
    if (/^(?:\*\*)?• /.test(text)) {
      const bullets = []
      for (; i < paragraphs.length && /^(?:\*\*)?• /.test(paragraphs[i]); i++) {
        bullets.push(<li key={i}>{inline(paragraphs[i].replace('• ', ''), from)}</li>)
      }
      blocks.push(<ul key={'list-' + i}>{bullets}</ul>)
      i--
    } else blocks.push(<p key={i} className={text.startsWith('**Defeat Threshold =') ? 'srd-formula' : undefined}>{inline(text, from)}</p>)
  }
  return <>{blocks}</>
}

export default function SrdPreview({ hash }: { hash: string }) {
  const slug = hash.split('/')[2] || sections[0].id
  const [active, setActive] = useState(slug)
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
      positions.set(reader + '/' + slug, window.scrollY)
      const last = sections.filter(s => (document.getElementById('srd-' + s.id)?.getBoundingClientRect().top ?? Infinity) < 120).at(-1)
      setActive(last?.id ?? sections[0].id)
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
  }, [hash, slug])

  function jump(id: string) {
    setPanel(null)
    const next = reader + '/' + id
    positions.delete(next)
    if (next === hash) document.getElementById('srd-' + id)?.scrollIntoView()
  }
  const outline = <nav aria-label="Damage & Defeat Contents">{sections.map(section =>
    <a className={'srd-depth-' + section.level} key={section.id} href={reader + '/' + section.id}
      aria-current={active === section.id ? 'location' : undefined} onClick={() => jump(section.id)}>{section.title}</a>)}</nav>
  const term = query.trim().toLowerCase()
  const hits = sections.flatMap(section => {
    const prose = section.paragraphs.join(' ').replace(/\*\*|• /g, '')
    const at = prose.toLowerCase().indexOf(term)
    if (!term || (!section.title.toLowerCase().includes(term) && at < 0)) return []
    const start = Math.max(0, at - 35)
    return [{ ...section, excerpt: (start ? '…' : '') + prose.slice(start, start + 120) + (start + 120 < prose.length ? '…' : '') }]
  })
  return <main id="srd-page" tabIndex={-1} className="srd-preview" aria-label="SRD Preview">
    <div className="srd-tools">
      <span><SheetIcon name="Rulebook" /> Rules Document</span>
      <button className="srd-menu" onClick={() => setPanel('contents')}><SheetIcon name="Library" /> Contents</button>
      <button onClick={() => setPanel('search')}><SheetIcon name="Search" /> Search Rules</button>
    </div>
    <div className="srd-spread">
      <aside className="srd-outline"><h2>Contents</h2><p>Combat Rules</p>{outline}</aside>
      <article className="srd-prose">
        {sections.map((section, i) => <section key={section.id} id={'srd-' + section.id}>
          {i === 0 ? <><p className="srd-chapter">Combat Rules</p><h1>{section.title}</h1></> :
            section.level === 3 ? <h3>{section.title}</h3> : <h2>{section.title}</h2>}
          <Paragraphs paragraphs={section.paragraphs} from={slug} />
          {section.id === 'using-recovery-skills-outside-of-combat' && <p className="srd-related">Boon Reference · <a href={'#/system/conditions?entry=condition.boon.regenerate&reader=' + slug}>Regenerate</a></p>}
        </section>)}
        <footer>MUTTS rules by Chad Bearsmith · <a href="https://creativecommons.org/licenses/by-nc-sa/4.0/">CC BY-NC-SA 4.0</a></footer>
      </article>
    </div>
    <dialog ref={dialog} className="srd-dialog" aria-label={panel === 'search' ? 'Search Rules' : 'Contents'} onClose={() => setPanel(null)}>
      <header><h2>{panel === 'search' ? 'Search Rules' : 'Contents'}</h2><button onClick={() => setPanel(null)}>Close</button></header>
      {panel === 'contents' ? <><p>Combat Rules</p>{outline}</> : <><label>Search Damage &amp; Defeat<input ref={field} type="search" value={query} onChange={e => setQuery(e.target.value)} /></label>
        {term && <p role="status">{hits.length ? hits.length + (hits.length === 1 ? ' section' : ' sections') : 'No matching sections'}</p>}
        {hits.map(hit => <a key={hit.id} className="srd-hit" href={reader + '/' + hit.id} onClick={() => jump(hit.id)}>
          <strong>{hit.title}</strong><small>Combat Rules · Damage &amp; Defeat</small><span>{hit.excerpt}</span></a>)}</>}
    </dialog>
  </main>
}
