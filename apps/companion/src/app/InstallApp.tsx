import { useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import './install-app.css'

interface InstallOffer extends Event {
  prompt(): Promise<{ outcome: 'accepted' | 'dismissed' } | void>
}

// Browser identification only chooses manual instructions. An actual offer always wins.
function manualGuide() {
  const { userAgent: ua, platform, maxTouchPoints } = navigator
  if (/iPhone|iPad|iPod/.test(ua) || (platform === 'MacIntel' && maxTouchPoints > 1)) {
    return <>
      <ol>
        <li>Open Companion in Safari and tap <strong>Share</strong>.</li>
        <li>Choose <strong>Add to Home Screen</strong>.</li>
        <li>Turn on <strong>Open as Web App</strong> if shown, then tap <strong>Add</strong>.</li>
      </ol>
      <p>Export your library first. The installed app may use separate storage.</p>
    </>
  }
  if (/; wv\)|OPR\/|FBAN|FBAV|Instagram/.test(ua)) return null
  if (/Android/.test(ua)) {
    if (/Firefox\//.test(ua)) return <ol>
      <li>Open the Firefox menu and tap <strong>Install</strong>.</li>
      <li>Confirm <strong>Add to Home Screen</strong>.</li>
    </ol>
    if (/SamsungBrowser\//.test(ua)) return <ol>
      <li>Open the Samsung Internet menu and tap <strong>Add page to</strong>.</li>
      <li>Choose <strong>Home screen</strong> and confirm.</li>
    </ol>
    if (/EdgA\//.test(ua)) return <ol>
      <li>Open the Edge menu and tap <strong>Add to phone</strong>.</li>
      <li>Choose <strong>Install</strong> if prompted.</li>
    </ol>
    if (/Chrome\//.test(ua)) return <ol>
      <li>Open the Chrome menu <strong>⋮</strong> and tap <strong>Add to Home screen</strong>.</li>
      <li>Choose <strong>Install</strong> and confirm.</li>
    </ol>
    return null
  }
  if (/Edg\//.test(ua)) return <ol>
    <li>Open the Edge menu <strong>…</strong> and choose <strong>More tools</strong>.</li>
    <li>Under <strong>Apps</strong>, choose <strong>Install this site as an app</strong>.</li>
    <li>Confirm with <strong>Install</strong>.</li>
  </ol>
  if (/Chrome\//.test(ua)) return <>
    <ol>
      <li>Open the Chrome menu <strong>⋮</strong> and choose <strong>Cast, save, and share</strong>.</li>
      <li>Choose <strong>Install page as app…</strong> and confirm with <strong>Install</strong>.</li>
    </ol>
    <p>If the menu also does nothing, restart Chrome and try a new Chrome profile. Keep your original profile and site data to protect your saved sheets.</p>
  </>
  if (/Macintosh/.test(ua) && /Safari\//.test(ua) && Number(/Version\/(\d+)/.exec(ua)?.[1]) >= 17) return <ol>
    <li>In Safari on macOS Sonoma or later, click <strong>Share</strong>.</li>
    <li>Choose <strong>Add to Dock</strong> and click <strong>Add</strong>.</li>
  </ol>
  if (/Windows/.test(ua) && Number(/Firefox\/(\d+)/.exec(ua)?.[1]) >= 143) return <ol>
    <li>Click the <strong>Web Apps</strong> button in the Firefox address bar.</li>
    <li>Choose <strong>Yes</strong> if asked to pin Companion to the taskbar.</li>
  </ol>
  return null
}

function standalone() {
  return matchMedia('(display-mode: standalone)').matches ||
    ('standalone' in navigator && navigator.standalone === true)
}

interface InstallNavigator extends Navigator {
  getInstalledRelatedApps?(): Promise<RelatedApp[]>
  install?(): Promise<unknown>
}

interface RelatedApp {
  platform: string
  id?: string
  url?: string
}

async function installedInBrowser() {
  const browser = navigator as InstallNavigator
  try {
    const apps = await browser.getInstalledRelatedApps?.()
    // The existing "./" app ID resolves against the origin, while the manifest lives under the Pages subpath.
    const manifest = document.querySelector<HTMLLinkElement>('link[rel="manifest"]')?.href
    const id = location.origin + '/'
    return apps?.some(app => app.platform === 'webapp' &&
      (app.url || app.id) && (!app.url || app.url === manifest) && (!app.id || app.id === id)) ?? false
  } catch {
    // Some browsers restrict this check in private tabs and embedded pages.
    return false
  }
}

export function InstallApp() {
  const [installed, setInstalled] = useState(standalone)
  const [detected, setDetected] = useState<boolean | null>(null)
  const [offer, setOffer] = useState<InstallOffer | null>(null)
  const browser = navigator as InstallNavigator
  const [direct, setDirect] = useState(() => typeof browser.install === 'function')
  const [guide] = useState(manualGuide)
  const [request, setRequest] = useState<'pending' | 'waiting' | 'incomplete' | null>(null)
  const [help, setHelp] = useState<'manual' | 'failed' | null>(null)
  const dialog = useRef<HTMLDialogElement>(null)

  useLayoutEffect(() => {
    if (installed) return
    // Give a fast lookup time to avoid flashing the button on installed devices.
    // A stalled lookup must not block the guide. A late confirmation can still hide it.
    const fallback = window.setTimeout(() => setDetected(value => value ?? false), 500)
    let check = 0
    async function refresh() {
      const current = ++check
      const found = await installedInBrowser()
      if (current !== check) return
      setDetected(found)
      if (found) {
        setRequest(null)
        setOffer(null)
        setHelp(null)
      }
    }
    function onVisibilityChange() {
      if (!document.hidden) void refresh()
    }
    void refresh()
    document.addEventListener('visibilitychange', onVisibilityChange)
    const displayMode = matchMedia('(display-mode: standalone)')
    function defer(event: Event) {
      if (!('prompt' in event) || typeof event.prompt !== 'function') return
      event.preventDefault()
      // Desktop Chrome can offer installation even for an installed app.
      // Retain the offer while the local check runs, without resetting a confirmed result.
      setOffer(event as InstallOffer)
      void refresh()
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
      ++check
      window.clearTimeout(fallback)
      document.removeEventListener('visibilitychange', onVisibilityChange)
      window.removeEventListener('beforeinstallprompt', defer)
      window.removeEventListener('appinstalled', finish)
      displayMode.removeEventListener('change', checkMode)
    }
  }, [installed])

  useLayoutEffect(() => {
    if (help) dialog.current?.showModal()
  }, [help])

  useLayoutEffect(() => {
    if (request !== 'incomplete' && request !== 'pending') return
    const timer = window.setTimeout(() => setRequest(request === 'pending' ? 'waiting' : null), 8000)
    return () => window.clearTimeout(timer)
  }, [request])

  const pending = request === 'pending' || request === 'waiting'
  const canRetry = !pending && (direct || !!offer)

  async function install() {
    if (!canRetry) {
      setHelp('manual')
      return
    }
    // Use one method per click. Chrome may offer both, so keep the other for an explicit retry.
    setRequest('pending')
    setHelp(null)
    try {
      if (direct && browser.install) {
        setDirect(false)
        await browser.install()
        setInstalled(true)
      } else if (offer) {
        setOffer(null)
        const result = await offer.prompt()
        if (result?.outcome === 'accepted') setInstalled(true)
        else setRequest('incomplete')
      }
    } catch (error) {
      // AbortError includes both cancellation and browser refusal.
      setRequest('incomplete')
      if (!(error instanceof DOMException && error.name === 'AbortError')) setHelp('failed')
    }
  }

  if (installed || detected !== false) return null
  return <>
    {(offer || direct || guide) && <div className="install-control">
      <button type="button" className="install-app" onClick={install}
        aria-label="Install App" title="Install App" aria-haspopup="dialog">
        <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor"
          strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
          <path d="M12 3v12m-5-5 5 5 5-5M4 15v4a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4" />
        </svg>
        <span>Install App</span>
      </button>
      {request && request !== 'waiting' && !help && <div className="install-status" role="status">
        {pending ? 'Waiting for your browser.' : 'Installation didn’t finish.'}
        {' '}{canRetry ? 'Select Install App to try another method.' : 'Select Install App for help.'}
      </div>}
    </div>}
    {help && createPortal(<dialog className="decision-dialog install-guide" ref={dialog}
      aria-labelledby="install-title" onClose={() => setHelp(null)}>
      <div className="install-heading">
        <img src="./icon-192.png" alt="" width="42" height="42" />
        <h2 id="install-title">Install MUTTS Companion</h2>
      </div>
      {pending && <p>Your browser hasn’t answered the install request. Check for a confirmation window before trying again.</p>}
      {help === 'failed' && <p>The installation prompt couldn’t open.</p>}
      {guide ?? <p>Try installing from your browser’s menu.</p>}
      <form method="dialog" className="dialog-actions">
        {canRetry && <button type="button" className="secondary-button" onClick={install}>Try Another Method</button>}
        <button className="primary-button">Close</button>
      </form>
    </dialog>, document.body)}
  </>
}
