import { useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import '../../apps/companion/src/styles.css'
import '../../apps/companion/src/app/sheet.css'
import '../../apps/companion/src/app/workspace.css'
import SrdReader from '../../apps/companion/src/app/SrdReader'
import { TagLibrary } from '../../apps/companion/src/app/SystemReference'
import { ConditionReference } from '../../apps/companion/src/app/ConditionReference'

import { ChangelogList } from '../../apps/companion/src/app/Changelog'
import type { Edition } from '../../apps/companion/config/changelog'

declare global {
  interface Window { draftEdition?: Edition }
}

const changelogRoute = '#/system/changelog'

function DraftReader() {
  const [hash, setHash] = useState(location.hash)
  const [edition, setEdition] = useState(window.draftEdition)
  useEffect(() => {
    const refresh = () => setEdition(window.draftEdition)
    window.addEventListener('draft-changelog', refresh)
    refresh()
    return () => window.removeEventListener('draft-changelog', refresh)
  }, [])
  useEffect(() => {
    const navigate = () => setHash(location.hash)
    window.addEventListener('hashchange', navigate)
    return () => window.removeEventListener('hashchange', navigate)
  }, [])
  const [route, search] = hash.split('?')
  if (edition && route === changelogRoute) return <div className="app-desk sheet-fields reference-pages changelog-preview-page">
    <ChangelogList editions={[edition]} />
  </div>
  const back = edition && <a className="secondary-button" href={changelogRoute}>Return to Changelog</a>
  if (!route.startsWith('#/system')) return <>{back}<SrdReader hash={hash} /></>
  const params = new URLSearchParams(search)
  const entry = params.get('entry') ?? undefined
  const origin = params.get('reader') || ''
  return <main className="layout app-desk desktop-page desktop-inset">
    {back || <a className="secondary-button" href={'#/srd/' + origin}>Return to SRD</a>}
    <h1 className="reference-page-title">Reference &amp; Tools</h1>
    <div className="sheet-fields reference-pages" key={hash}>
      {route === '#/system/conditions' ? <ConditionReference entry={entry} params={params} /> : <TagLibrary entry={entry} params={params} />}
    </div>
  </main>
}

createRoot(document.getElementById('root')!).render(<DraftReader />)
