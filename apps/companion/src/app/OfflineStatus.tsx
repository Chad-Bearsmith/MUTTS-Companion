import { useEffect, useState } from 'react'

export function OfflineStatus({ updateBlockReason }: { updateBlockReason: () => string | null }) {
  const [ready, setReady] = useState(false)

  useEffect(() => {
    if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return
    const workers = navigator.serviceWorker
    let controller = workers.controller
    let registration: ServiceWorkerRegistration | undefined
    let retry: number | undefined
    let disposed = false
    let replaced = false

    function reloadWhenSafe() {
      window.clearTimeout(retry)
      if (!replaced || disposed) return
      if (updateBlockReason() || document.querySelector('[data-update-pending], dialog[open], [role="dialog"], .condition-card input[type="text"]:focus, .condition-card input:not([type]):focus')) {
        retry = window.setTimeout(reloadWhenSafe, 500)
      } else {
        window.location.reload()
      }
    }

    function controllerChanged() {
      replaced = Boolean(controller && workers.controller && controller !== workers.controller)
      controller = workers.controller
      setReady(Boolean(controller))
      reloadWhenSafe()
    }
    function check() {
      if (document.visibilityState === 'visible' && navigator.onLine) void registration?.update().catch(() => {})
    }

    workers.addEventListener('controllerchange', controllerChanged)
    void workers.register(new URL('sw.js', window.location.href), { updateViaCache: 'none' }).then(result => {
      if (disposed) return
      registration = result
      setReady(Boolean(workers.controller))
      workers.controller?.postMessage('MUTTS_CLIENT_READY')
    }).catch(() => {})
    window.addEventListener('online', check)
    document.addEventListener('visibilitychange', check)
    const interval = window.setInterval(check, 60 * 60 * 1000)
    return () => {
      disposed = true
      window.clearInterval(interval)
      window.clearTimeout(retry)
      window.removeEventListener('online', check)
      document.removeEventListener('visibilitychange', check)
      workers.removeEventListener('controllerchange', controllerChanged)
    }
  }, [updateBlockReason])

  return <span className="offline-status" hidden data-state={ready ? 'ready' : 'setting-up'} />
}
