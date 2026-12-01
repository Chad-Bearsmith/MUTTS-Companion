import { useEffect, useRef, useState } from 'react'

declare const __MUTTS_BUILD_VERSION__: string

type Status = 'setting-up' | 'ready' | 'update' | 'unavailable'

export function OfflineStatus({ blocked, updateBlockReason }: { blocked: boolean; updateBlockReason: () => string | null }) {
  const [status, setStatus] = useState<Status>('setting-up')
  const [updating, setUpdating] = useState(false)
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
          if (!updateBlockReason()) window.location.reload()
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
    if (activationTimer.current !== undefined || updateBlockReason()) return
    const waiting = registration.current?.waiting
    if (!waiting) {
      if (reloadReady.current) window.location.reload()
      return
    }

    setUpdating(true)
    activationTimer.current = window.setTimeout(() => {
      activationTimer.current = undefined
      setUpdating(false)
    }, 10_000)
    try {
      waiting.postMessage('MUTTS_UPDATE')
    } catch {
      window.clearTimeout(activationTimer.current)
      activationTimer.current = undefined
      setUpdating(false)
    }
  }

  return (
    <div className="offline-status" data-state={supported ? status : 'unavailable'}>
      {status === 'update'
        ? <button className="secondary-button update-button" type="button" disabled={blocked || updating} onClick={update}>Update</button>
        : <span role="status">{__MUTTS_BUILD_VERSION__}</span>}
    </div>
  )
}
