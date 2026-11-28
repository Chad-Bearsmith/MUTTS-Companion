import { useEffect, useState } from 'react'

type Status = 'setting-up' | 'ready' | 'update' | 'unavailable'

const labels: Record<Status, string> = {
  'setting-up': 'Preparing offline access',
  ready: 'Ready offline',
  update: 'Update ready',
  unavailable: 'Offline access unavailable',
}

export function OfflineStatus() {
  const [status, setStatus] = useState<Status>('setting-up')
  const supported = import.meta.env.PROD && 'serviceWorker' in navigator

  useEffect(() => {
    if (!supported) return
    const workers = navigator.serviceWorker
    let registration: ServiceWorkerRegistration | undefined
    let installing: ServiceWorker | undefined
    let disposed = false

    function refresh() {
      if (disposed) return
      if (registration?.waiting && workers.controller) setStatus('update')
      else if (workers.controller) setStatus('ready')
      else if (installing?.state === 'redundant') setStatus('unavailable')
      else setStatus('setting-up')
    }

    function watchInstall() {
      installing?.removeEventListener('statechange', refresh)
      installing = registration?.installing ?? undefined
      installing?.addEventListener('statechange', refresh)
      refresh()
    }

    workers.addEventListener('controllerchange', refresh)
    workers.register(new URL('sw.js', window.location.href), { updateViaCache: 'none' })
      .then((result) => {
        if (disposed) return
        registration = result
        registration.addEventListener('updatefound', watchInstall)
        watchInstall()
      })
      .catch(() => {
        if (!disposed) setStatus(workers.controller ? 'ready' : 'unavailable')
      })

    return () => {
      disposed = true
      workers.removeEventListener('controllerchange', refresh)
      registration?.removeEventListener('updatefound', watchInstall)
      installing?.removeEventListener('statechange', refresh)
    }
  }, [supported])

  return (
    <span className="offline-status" role="status" data-state={supported ? status : 'unavailable'}>
      {supported ? labels[status] : import.meta.env.PROD ? labels.unavailable : 'Development mode'}
      {supported && status === 'update' && (
        <span className="update-note">Finish editing, then close all MUTTS tabs and reopen.</span>
      )}
    </span>
  )
}
