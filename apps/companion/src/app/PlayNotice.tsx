import { useEffect, useState } from 'react'

export function playNotice(...lines: (string | false | undefined)[]) {
  const text = lines.filter(Boolean).join(' · ')
  if (text) window.dispatchEvent(new CustomEvent('mutts-play-notice', { detail: text }))
}
export function PlayNotice() {
  const [message, setMessage] = useState('')
  useEffect(() => {
    let timer: number
    function show(event: Event) {
      setMessage((event as CustomEvent<string>).detail)
      clearTimeout(timer)
      timer = window.setTimeout(() => setMessage(''), 6500)
    }
    window.addEventListener('mutts-play-notice', show)
    return () => {
      clearTimeout(timer)
      window.removeEventListener('mutts-play-notice', show)
    }
  }, [])
  return message ? (
    <div className="notice play-notice" role="status">
      {message}
    </div>
  ) : null
}
