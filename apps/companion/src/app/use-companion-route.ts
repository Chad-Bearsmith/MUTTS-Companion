import { useEffect, useRef, useState } from 'react'
import type { RefObject } from 'react'
import { systemPages } from './SystemReference'

interface Place {
  hash: string
  scroll: number
  entry?: string
  field?: HTMLElement
  parent?: Place
}

interface Route {
  hash: string
  lookupFrom?: Place
  editFrom?: Place
  restore?: Place
}

function referencePage(hash: string) {
  const [path] = hash.split('?')
  return systemPages.find(page => page.href === path)?.href
}

function isLookup(hash: string) {
  return /^#\/srd(?:\/[a-z0-9-]+){0,2}$/.test(hash) || Boolean(referencePage(hash))
}

function editorPath(hash: string) {
  return hash.match(/^(#\/character\/[^/]+(?:\/independent\/[^/]+)?)\/build(?:\/([^/]+))?$/)
}

function sheetLocation(hash: string) {
  if (/^#\/srd-preview(?:\/[a-z0-9-]+)?$/.test(hash)) return hash.replace('#/srd-preview', '#/srd/damage-defeat')
  if (hash.split('?')[0] === '#/system/tools') return '#/library/import'
  if (hash === '#/help') return '#/system'
  return hash.replace(/^(#\/character\/[^/]+(?:\/independent\/[^/]+)?)\/(?:build\/profile|details)$/, '$1/build')
}

export function useCompanionRoute(draft: RefObject<boolean>, flushBuildRef: RefObject<null | ((leaving?: boolean) => Promise<boolean>)>) {
  const [route, setRoute] = useState<Route>(() => {
    const hash = sheetLocation(location.hash || '#/')
    const from = history.state?.sheetLookupFrom
    return { hash, lookupFrom: isLookup(hash) && typeof from?.hash === 'string' ? from : undefined }
  })

  const [lastReferencePage, setLastReferencePage] = useState<typeof systemPages[number]['href']>(() => {
    const current = referencePage(route.hash)
    if (current) return current
    try {
      return referencePage(sessionStorage.getItem('mutts-reference-page') ?? '') ?? '#/system'
    } catch {
      return '#/system'
    }
  })

  useEffect(() => {
    try { sessionStorage.setItem('mutts-reference-page', lastReferencePage) } catch { /* Navigation still works in memory. */ }
  }, [lastReferencePage])

  useEffect(() => {
    if (location.hash && sheetLocation(location.hash) !== location.hash) history.replaceState(history.state, '', sheetLocation(location.hash))
  }, [])

  const lookupOrigin = useRef<HTMLElement | undefined>(undefined)

  useEffect(() => {
    function sheetControl(node: EventTarget | null) {
      return node instanceof HTMLElement && node.closest('main.sheet-desk') &&
        node.matches('a[href], button, summary, input, textarea, select, [tabindex]') ? node : undefined
    }
    function rememberFocus(event: FocusEvent) {
      const link = event.target instanceof HTMLAnchorElement && isLookup(event.target.hash)
      lookupOrigin.current = sheetControl(event.target) || (link ? sheetControl(event.relatedTarget) : undefined)
    }
    function clearOnBackground(event: PointerEvent) {
      if (event.target instanceof Element && !event.target.closest('a, button, input, select, textarea, summary, label')) {
        lookupOrigin.current = undefined
      }
    }
    document.addEventListener('focusin', rememberFocus)
    document.addEventListener('pointerdown', clearOnBackground)
    return () => {
      document.removeEventListener('focusin', rememberFocus)
      document.removeEventListener('pointerdown', clearOnBackground)
    }
  }, [])

  useEffect(() => {
    async function change(event: HashChangeEvent) {
      const requested = new URL(event.newURL).hash || '#/'
      const hash = sheetLocation(requested)
      const from = route.lookupFrom?.hash ?? route.hash
      const lookup = isLookup(hash)
      const returning = !lookup && route.lookupFrom?.hash === hash
      const editor = editorPath(hash)
      const wasEditing = editorPath(from)
      const withinBuild = editor && wasEditing && editor[1] === wasEditing[1]
      if (!lookup && !returning && !withinBuild) {
        const proceed = flushBuildRef.current ? await flushBuildRef.current(true) :
          !draft.current || window.confirm('Discard unsaved changes?')
        if (location.href !== event.newURL) return
        if (!proceed) {
          history.replaceState(history.state, '', route.hash)
          return
        }
      }

      if (hash !== requested) history.replaceState(history.state, '', hash)
      const place = { hash: from, scroll: window.scrollY }
      if (lookup) {
        const page = referencePage(hash)
        if (page) setLastReferencePage(page)
        const lookupFrom = route.lookupFrom ?? (isLookup(from) ? undefined : { ...place, field: lookupOrigin.current })
        if (lookupFrom) history.replaceState({ ...history.state, sheetLookupFrom: { hash: lookupFrom.hash, scroll: lookupFrom.scroll } }, '')
        setRoute({ hash, lookupFrom, editFrom: route.editFrom })
        return
      }
      if (returning) {
        setRoute({ hash, editFrom: route.editFrom, restore: route.lookupFrom })
        return
      }
      const sameSheet = editor && (from === editor[1] || from.startsWith(editor[1] + '/'))
      let editFrom: Place | undefined
      if (editor && hash === route.editFrom?.hash) {
        editFrom = route.editFrom.parent
      } else if (editor && wasEditing?.[1] === editor[1] + '/independent/' + editor[2]) {
        // Editing the owning Skill from its Independent Build should return here.
        editFrom = { ...place, parent: route.editFrom }
      } else if (editor && wasEditing && editor[1].startsWith(wasEditing[1] + '/independent/')) {
        const childId = editor[1].slice(editor[1].lastIndexOf('/') + 1)
        editFrom = { ...place, hash: wasEditing[1] + '/build/' + childId, parent: route.editFrom }
      } else if (editor && !wasEditing && sameSheet) {
        editFrom = { ...place, entry: editor[2] }
      } else if (editor && wasEditing?.[1] === editor[1]) {
        editFrom = route.editFrom
      }
      lookupOrigin.current = undefined
      setRoute({ hash, editFrom, restore: route.editFrom?.hash === hash ? route.editFrom : undefined })
    }

    window.addEventListener('hashchange', change)
    return () => window.removeEventListener('hashchange', change)
  }, [draft, flushBuildRef, route])

  useEffect(() => {
    const place = route.restore
    if (!place) return
    const frame = requestAnimationFrame(() => {
      const entry = place.entry && document.getElementById('play-entry-' + place.entry)
      if (entry instanceof HTMLDetailsElement) {
        entry.open = true
        window.scrollTo(0, place.scroll)
        entry.querySelector('summary')?.focus({ preventScroll: true })
        entry.scrollIntoView({ block: 'nearest' })
      } else if (place.field?.isConnected && place.field.getClientRects().length) {
        window.scrollTo(0, place.scroll)
        place.field.focus({ preventScroll: true })
      } else {
        const heading = document.querySelector<HTMLElement>('main:not([hidden]) [data-focused-entry] .ledger-summary') ??
          document.querySelector<HTMLElement>('main:not([hidden]) h1')
        heading?.focus({ preventScroll: true })
        window.scrollTo(0, place.scroll)
      }
    })
    return () => cancelAnimationFrame(frame)
  }, [route])

  return { ...route, lastReferencePage }
}
