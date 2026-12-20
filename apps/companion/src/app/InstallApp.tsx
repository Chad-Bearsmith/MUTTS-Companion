import { useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import './install-app.css'

interface InstallOffer extends Event {
  prompt(): Promise<unknown>
}

function isAppleMobile() {
  return /iPhone|iPad|iPod/.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
}

function standalone() {
  return matchMedia('(display-mode: standalone)').matches ||
    ('standalone' in navigator && navigator.standalone === true)
}

export function InstallApp() {
  const [installed, setInstalled] = useState(standalone)
  const [offer, setOffer] = useState<InstallOffer | null>(null)
  const [help, setHelp] = useState<'ios' | 'unavailable' | null>(null)
  const dialog = useRef<HTMLDialogElement>(null)

  useLayoutEffect(() => {
    if (installed) return
    const displayMode = matchMedia('(display-mode: standalone)')
    function defer(event: Event) {
      if (!('prompt' in event) || typeof event.prompt !== 'function') return
      event.preventDefault()
      setOffer(event as InstallOffer)
    }
    function finish() {
      setOffer(null)
      setHelp(null)
      setInstalled(true)
    }
    function checkMode() {
      if (standalone()) finish()
    }
    window.addEventListener('beforeinstallprompt', defer)
    window.addEventListener('appinstalled', finish)
    displayMode.addEventListener('change', checkMode)
    return () => {
      window.removeEventListener('beforeinstallprompt', defer)
      window.removeEventListener('appinstalled', finish)
      displayMode.removeEventListener('change', checkMode)
    }
  }, [installed])

  useLayoutEffect(() => {
    if (help) dialog.current?.showModal()
  }, [help])

  async function install() {
    if (!offer) {
      setHelp('ios')
      return
    }
    // Each browser offer is single-use, even if the user dismisses the prompt.
    setOffer(null)
    try {
      await offer.prompt()
    } catch {
      setHelp('unavailable')
    }
  }

  if (installed) return null
  return <>
    {(offer || isAppleMobile()) && <button type="button" className="install-app" onClick={install}
      aria-label="Install App" title="Install App" aria-haspopup="dialog">
      <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor"
        strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
        <path d="M12 3v12m-5-5 5 5 5-5M4 15v4a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4" />
      </svg>
      <span>Install App</span>
    </button>}
    {help && createPortal(<dialog className="decision-dialog install-guide" ref={dialog}
      aria-labelledby="install-title" onClose={() => setHelp(null)}>
      <div className="install-heading">
        <img src="./icon-192.png" alt="" width="42" height="42" />
        <h2 id="install-title">Install MUTTS Companion</h2>
      </div>
      {help === 'ios' ? <>
        <ol>
          <li>Open Companion in Safari and tap <strong>Share</strong>.</li>
          <li>Choose <strong>Add to Home Screen</strong>.</li>
          <li>Turn on <strong>Open as Web App</strong> if shown, then tap <strong>Add</strong>.</li>
        </ol>
        <p>Export your library first. The installed app may use separate storage.</p>
      </> : <p>The installation prompt couldn’t open. Try installing from your browser’s menu.</p>}
      <form method="dialog" className="dialog-actions"><button className="primary-button">Close</button></form>
    </dialog>, document.body)}
  </>
}
