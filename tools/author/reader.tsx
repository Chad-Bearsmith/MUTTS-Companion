import { useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import '../../apps/companion/src/styles.css'
import '../../apps/companion/src/app/sheet.css'
import '../../apps/companion/src/app/workspace.css'
import SrdReader from '../../apps/companion/src/app/SrdReader'
import { TagLibrary } from '../../apps/companion/src/app/SystemReference'
import { ConditionReference } from '../../apps/companion/src/app/ConditionReference'

function DraftReader() {
  const [hash, setHash] = useState(location.hash)
  useEffect(() => {
    const navigate = () => setHash(location.hash)
    window.addEventListener('hashchange', navigate)
    return () => window.removeEventListener('hashchange', navigate)
  }, [])
  const [route, search] = hash.split('?')
  if (!route.startsWith('#/system')) return <SrdReader hash={hash} />
  const params = new URLSearchParams(search)
  const entry = params.get('entry') ?? undefined
  const origin = params.get('reader') || ''
  return <main className="layout app-desk desktop-page desktop-inset">
    <a className="secondary-button" href={'#/srd/' + origin}>Return to SRD</a>
    <h1 className="reference-page-title">Reference &amp; Tools</h1>
    <div className="sheet-fields reference-pages" key={hash}>
      {route === '#/system/conditions' ? <ConditionReference entry={entry} params={params} /> : <TagLibrary entry={entry} params={params} />}
    </div>
  </main>
}

createRoot(document.getElementById('root')!).render(<DraftReader />)
