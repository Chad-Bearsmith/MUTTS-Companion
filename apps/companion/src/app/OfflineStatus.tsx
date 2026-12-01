import { useEffect, useRef, useState } from 'react'

declare const __MUTTS_BUILD_VERSION__: string

type Status = 'setting-up' | 'ready' | 'update' | 'unavailable'

const labels: Record<Status, string> = {
  'setting-up': 'Preparing offline access',
  ready: `Ready offline · ${__MUTTS_BUILD_VERSION__}`,
  update: 'Update available',
  unavailable: 'Offline access unavailable',
}

export function OfflineStatus({ updateBlockReason }: { updateBlockReason: () => string | null }) {
  const [status, setStatus] = useState<Status>('setting-up')
  const [updating, setUpdating] = useState(false)
  const [notice, setNotice] = useState('')
  const registration = useRef<ServiceWorkerRegistration | null>(null)
  const reloadReady = useRef(false)
  const activationTimer = useRef<number | undefined>(undefined)
  const supported = import.meta.env.PROD && 'serviceWorker' in navigator

  useEffect(() => {
    if (!supported) return
    const workers = navigator.serviceWorker
    let observedController = workers.controller
    let installing: ServiceWorker | undefined
    let disposed = false

    function refresh() {
      if (disposed) return
      if (reloadReady.current || (registration.current?.waiting && workers.controller)) setStatus('update')
      else if (workers.controller) setStatus('ready')
      else if (installing?.state === 'redundant') setStatus('unavailable')
      else setStatus('setting-up')
    }

    function controllerChanged() {
      const replacing = observedController && workers.controller && observedController !== workers.controller
      observedController = workers.controller
      if (replacing) {
        reloadReady.current = true
        // A different tab may activate the worker. Only reload here after this tab asks.
        if (activationTimer.current !== undefined) {
          window.clearTimeout(activationTimer.current)
          activationTimer.current = undefined
          setUpdating(false)
          const reason = updateBlockReason()
          if (reason) setNotice(reason)
          else window.location.reload()
        }
      }
      refresh()
    }

    function watchInstall() {
      installing?.removeEventListener('statechange', refresh)
      installing = registration.current?.installing ?? undefined
      installing?.addEventListener('statechange', refresh)
      refresh()
    }

    workers.addEventListener('controllerchange', controllerChanged)
    workers.register(new URL('sw.js', window.location.href), { updateViaCache: 'none' })
      .then((result) => {
        if (disposed) return
        registration.current = result
        workers.controller?.postMessage('MUTTS_CLIENT_READY')
        result.addEventListener('updatefound', watchInstall)
        watchInstall()
      })
      .catch(() => {
        if (!disposed) setStatus(workers.controller ? 'ready' : 'unavailable')
      })

    return () => {
      disposed = true
      workers.removeEventListener('controllerchange', controllerChanged)
      registration.current?.removeEventListener('updatefound', watchInstall)
      installing?.removeEventListener('statechange', refresh)
      window.clearTimeout(activationTimer.current)
      activationTimer.current = undefined
    }
  }, [supported, updateBlockReason])

  function update() {
    if (activationTimer.current !== undefined) return
    const reason = updateBlockReason()
    if (reason) {
      setNotice(reason)
      return
    }
    setNotice('')
    const waiting = registration.current?.waiting
    if (!waiting) {
      if (reloadReady.current) window.location.reload()
      else setNotice('The update is still preparing. Try again shortly.')
      return
    }

    setUpdating(true)
    activationTimer.current = window.setTimeout(() => {
      activationTimer.current = undefined
      setUpdating(false)
      setNotice('The update did not finish. Try again or reopen the app.')
    }, 10_000)
    try {
      waiting.postMessage('MUTTS_UPDATE')
    } catch {
      window.clearTimeout(activationTimer.current)
      activationTimer.current = undefined
      setUpdating(false)
      setNotice('The update is unavailable. Try again or reopen the app.')
    }
  }

  return (
    <div className="offline-status" data-state={supported ? status : 'unavailable'}>
      <span role="status">
        {supported ? labels[status] : import.meta.env.PROD ? labels.unavailable : 'Development mode'}
        {notice && <span className="update-note">{notice}</span>}
      </span>
      {supported && status === 'update' && <button className="secondary-button update-button" type="button" disabled={updating} onClick={update}>
        {updating ? 'Updating…' : 'Update'}
      </button>}
    </div>
  )
}
