import { useSyncExternalStore } from 'react'
import { createRoot } from 'react-dom/client'
import '../../companion/src/styles.css'
import '../../companion/src/app/sheet.css'
import '../../companion/src/app/workspace.css'
import { SheetIcon } from '../../companion/src/app/SheetIcon'
import { SystemReference, systemPages } from '../../companion/src/app/SystemReference'
import SrdReader from '../../companion/src/app/SrdReader'

function subscribe(navigate: () => void) {
  window.addEventListener('hashchange', navigate)
  return () => window.removeEventListener('hashchange', navigate)
}

function Reader() {
  const hash = useSyncExternalStore(subscribe, () => location.hash || '#/srd')
  const [route, query] = hash.split('?')
  const params = new URLSearchParams(query)
  const catalog = systemPages.find(page => page.href === route)
  const origin = params.get('reader')
  const book = catalog ? (origin ? '#/srd/' + origin : '#/srd') : hash

  return <>
    <nav className="app-nav" aria-label="MUTTS SRD">
      <div className="desktop-page desktop-inset">
        <a href="#/system" aria-current={catalog ? 'location' : undefined}><SheetIcon name="Search" />Reference</a>
        <a href={book} aria-current={catalog ? undefined : 'location'}><SheetIcon name="Expertise" />Rulebook</a>
      </div>
    </nav>
    {catalog ? <main className="layout app-desk desktop-page desktop-inset">
      <h1 id="reference-heading" className="reference-page-title" tabIndex={-1}>Reference</h1>
      <SystemReference key={hash} page={catalog.href} params={params} entry={params.get('entry') ?? undefined} />
    </main> : <SrdReader hash={hash} />}
  </>
}

// Foundry applies the current application color scheme to the host document.
const hostBody = window.parent.document.body
function syncTheme() {
  document.documentElement.dataset.theme = hostBody.classList.contains('theme-dark') ? 'dark' : 'light'
}
syncTheme()
const themes = new MutationObserver(syncTheme)
themes.observe(hostBody, { attributes: true, attributeFilter: ['class'] })
window.addEventListener('pagehide', () => themes.disconnect(), { once: true })
// External license links should leave the reader available at its current passage.
document.addEventListener('click', event => {
  const link = event.target instanceof Element ? event.target.closest<HTMLAnchorElement>('a[href^="https://"]') : null
  if (link) {
    link.target = '_blank'
    link.rel = 'noopener noreferrer'
  }
})
createRoot(document.getElementById('root')!).render(<Reader />)
