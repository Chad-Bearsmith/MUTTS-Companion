import { useLayoutEffect, useRef } from 'react'

export function FitSheetName({ name }: { name: string }) {
  const ref = useRef<HTMLSpanElement>(null)
  useLayoutEffect(() => {
    const text = ref.current
    const heading = text?.parentElement
    if (!text || !heading) return
    function fit() {
      if (!text || !heading) return
      text.style.fontSize = ''
      const width = text.getBoundingClientRect().width
      const available = heading.clientWidth
      if (width > available && available > 0) text.style.fontSize = `${(available - 1) / width}em`
    }
    const observer = new ResizeObserver(fit)
    observer.observe(heading)
    document.fonts?.addEventListener('loadingdone', fit)
    fit()
    return () => {
      observer.disconnect()
      document.fonts?.removeEventListener('loadingdone', fit)
    }
  }, [name])
  return <span ref={ref}>{name}</span>
}
