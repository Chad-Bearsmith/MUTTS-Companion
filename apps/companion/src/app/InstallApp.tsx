import { useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { ExportBackupButton } from './Backups'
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
  if (/Chrome\//.test(ua)) return <ol>
    <li>Open the Chrome menu <strong>⋮</strong> and choose <strong>Cast, save, and share</strong>.</li>
    <li>Choose <strong>Install page as app…</strong> and confirm with <strong>Install</strong>.</li>
  </ol>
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

function isDesktopBrowser() {
  return !/Android|iPhone|iPad|iPod/.test(navigator.userAgent) &&
    !(navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
}

function ChromeHelp() {
  if (!isDesktopBrowser() || !/Chrome\//.test(navigator.userAgent) || /Edg\//.test(navigator.userAgent)) return null
  return <details className="install-troubleshooting">
    <summary>Chrome Installation Help</summary>
    <p>Save your work, update Chrome and quit it completely before trying again.</p>
    <p>If no prompt appears, open <code>chrome://web-app-internals/</code> in a new tab and search for <strong>WebApps LevelDB open error</strong>. If present, Chrome couldn’t open its web app database.</p>
    <p>Export your library before seeking browser support. Clearing site data can erase saved sheets.</p>
  </details>
}

function BrowserAccess({ hasRecords }: { hasRecords: boolean }) {
  return <div className="browser-access">
    <strong>Use Companion Without Installing</strong>
    <p>Keep using this browser profile to access your saved sheets. {isDesktopBrowser()
      ? <>Press <kbd>{/Mac/.test(navigator.platform) ? '⌘' : 'Ctrl'}+D</kbd> to bookmark this page, or drag <a href="./" target="_blank" rel="noopener">MUTTS Companion</a> to your desktop to create a shortcut.</>
      : 'Bookmark this page for quick access.'}</p>
    {hasRecords && <ExportBackupButton label="Export Library" />}
  </div>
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

export function InstallApp({ hasRecords }: { hasRecords: boolean }) {
  const [installed, setInstalled] = useState(standalone)
  const [detected, setDetected] = useState<boolean | null>(null)
  const [offer, setOffer] = useState<InstallOffer | null>(null)
  const browser = navigator as InstallNavigator
  const [direct, setDirect] = useState(() => typeof browser.install === 'function')
  const [guide] = useState(manualGuide)
  const [request, setRequest] = useState<'pending' | 'waiting' | 'incomplete' | null>(null)
  const [stalled, setStalled] = useState(false)
  const [help, setHelp] = useState<'manual' | 'failed' | 'recovery' | null>(null)
  const dismissedHelp = useRef(false)
  const dialog = useRef<HTMLDialogElement>(null)

  useLayoutEffect(() => {
    if (installed) return
    // Give a fast lookup time to avoid flashing the button on installed devices.
    // A stalled lookup must not block the guide. A late confirmation can still hide it.
    const fallback = window.setTimeout(() => setDetected(value => value ?? false), 500)
    let disposed = false
    let checking = false
    let watchdog: number | undefined
    async function refresh() {
      // A stuck browser database can queue every lookup without ever answering one.
      if (checking) return
      checking = true
      watchdog = window.setTimeout(() => setStalled(true), 3000)
      const found = await installedInBrowser()
      if (disposed) return
      checking = false
      window.clearTimeout(watchdog)
      setStalled(false)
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
      disposed = true
      window.clearTimeout(watchdog)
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

  // A slow check on its own must never interrupt play. Only offer help after a click.
  useLayoutEffect(() => {
    if (!stalled || (request !== 'incomplete' && request !== 'waiting')) return
    const timer = window.setTimeout(() => {
      if (!dismissedHelp.current) setHelp(current => current ?? 'recovery')
    }, 250)
    return () => window.clearTimeout(timer)
  }, [stalled, request])

  const pending = request === 'pending' || request === 'waiting'
  const canRetry = !pending && (direct || !!offer)

  async function install() {
    if (!help && (stalled || (request === 'incomplete' && !canRetry))) {
      setHelp('recovery')
      return
    }
    if (!canRetry) {
      setHelp(pending ? 'recovery' : 'manual')
      return
    }
    // Use one method per click. Chrome may offer both, so keep the other for an explicit retry.
    dismissedHelp.current = false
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
      if (!dismissedHelp.current && !(error instanceof DOMException && error.name === 'AbortError')) setHelp('failed')
    }
  }

  if (installed || detected !== false) return null
  const recovery = help === 'recovery' || help === 'failed'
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
        {' '}{canRetry && !stalled ? 'Select Install App to try another method.' : 'Select Install App for help.'}
      </div>}
    </div>}
    {help && createPortal(<dialog className="decision-dialog install-guide" ref={dialog}
      aria-labelledby="install-title" onClose={() => {
        dismissedHelp.current = true
        setHelp(null)
      }}>
      <div className="install-heading">
        <img src="./icon-192.png" alt="" width="42" height="42" />
        <h2 id="install-title">{recovery ? 'Installation Help' : 'Install MUTTS Companion'}</h2>
      </div>
      {pending && <p>Your browser hasn’t answered the install request. Check for a confirmation window before trying again.</p>}
      {help === 'failed' && <p>The installation prompt couldn’t open.</p>}
      {recovery ? <>
        {stalled && !pending && <p>Your browser hasn’t answered the installation check. Installation may be delayed or unavailable.</p>}
        <BrowserAccess hasRecords={hasRecords} />
        {guide && <details className="install-instructions"><summary>Manual Installation</summary>{guide}</details>}
      </> : guide ?? <p>Try installing from your browser’s menu.</p>}
      <ChromeHelp />
      <form method="dialog" className="dialog-actions">
        {canRetry && <button type="button" className="secondary-button" onClick={install}>{help === 'recovery' && !request ? 'Try Installing' : 'Try Another Method'}</button>}
        <button className="primary-button">{recovery ? 'Continue in Browser' : 'Close'}</button>
      </form>
    </dialog>, document.body)}
  </>
}
