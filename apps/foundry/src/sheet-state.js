import { sizeWealth } from './wealth-input.js'
// Document-backed inputs reconcile in their sheet model. These controls own only local UI state.
export function captureSheetState(root) {
  if (!root) return
  const values = new Map()
  for (const input of root.querySelectorAll('[data-effects] input,[data-effects] select,[data-chat] input,[data-chat] select')) {
    values.set(input.labels?.[0]?.firstChild.textContent,input.value)
  }
  const opened = [...root.querySelectorAll('details[open]:not([data-group])')].map(d => d.querySelector('summary')?.textContent)
  const active = root.ownerDocument.activeElement
  const label = root.contains(active) && active.labels?.[0]?.firstChild.textContent
  const key=root.contains(active) && ['data-build-path','data-build-search','data-build-function','data-balance','data-improve','data-identity-field','data-search','data-key'].find(k=>active.hasAttribute(k))
  const focus=key && [key,active.getAttribute(key),Boolean(active.closest('.identity'))]
  const balance=active?.hasAttribute('data-balance') ? {original:active.defaultValue,draft:active.value,parent:active.hasAttribute('data-parent-ap')} : null
  return {values,opened,label,focus,balance,railScroll:root.querySelector('aside')?.scrollTop,caret:(label || focus) ? [active.selectionStart,active.selectionEnd] : null}
}

export function restoreSheetState(root,state) {
  if (!state) return
  for (const input of root.querySelectorAll('input,textarea,select')) {
    const label = input.labels?.[0]?.firstChild.textContent
    if (state.values.has(label) && input.closest('[data-effects],[data-chat]')) input.value = state.values.get(label)
    const focused=state.focus ? input.getAttribute(state.focus[0])===state.focus[1] && Boolean(input.closest('.identity'))===state.focus[2] : label && label===state.label
    if (focused && (!state.balance || state.balance.parent === input.hasAttribute('data-parent-ap')) && !input.closest('[hidden]')) {
      if(state.balance && !input.disabled && input.defaultValue===state.balance.original){
        input.value=state.balance.draft
        if(input.dataset.balance==='wealth')sizeWealth(input)
      }
      input.focus({preventScroll:true})
      if (state.caret[0] != null) input.setSelectionRange(...state.caret)
    }
  }
  const rail = root.querySelector('aside')
  if (rail && state.railScroll != null) rail.scrollTop = state.railScroll
  for (const details of root.querySelectorAll('details:not([data-group])')) details.open = state.opened.includes(details.querySelector('summary')?.textContent)
}

export function replaceSheet(content,root,scroll) {
  const previous=content.querySelector('.mutts-desk')
  const state=captureSheetState(previous)
  const active=content.ownerDocument.activeElement
  const path=active?.dataset.buildPath
  const next=path && root.querySelector('[data-build-path="'+globalThis.CSS.escape(path)+'"]')
  if(previous?.contains(active) && next && next.parentElement.moveBefore) {
    // Number inputs do not expose a caret API. Keep their native editing session
    // alive as the surrounding budget, totals and header update.
    content.append(root)
    next.parentElement.moveBefore(active,next)
    if(active.value!==next.value && active.validity.valid) active.value=next.value
    active.disabled=next.disabled
    next.remove()
    previous.remove()
  } else content.replaceChildren(root)
  restoreSheetState(root,state)
  sheetScroller(root.querySelector('.mutts-pane')).scrollTop=scroll
}

// Narrow sheets scroll the resources and tab contents together.
export function sheetScroller(pane) {
  const spread = pane?.closest?.('.spread')
  return spread && globalThis.getComputedStyle(spread).overflowY === 'auto' ? spread : pane
}

export function positionEffectsPane(pane, sourceId, savedScroll) {
  // The first active source in the sidebar can differ from the group's first source.
  const card = sourceId && pane.querySelector('[data-enable="'+globalThis.CSS.escape(sourceId)+'"]')?.closest('[data-group]')
  const scroller = sheetScroller(pane)
  scroller.scrollTop = card
    ? scroller.scrollTop + card.getBoundingClientRect().top - scroller.getBoundingClientRect().top - scroller.clientTop - scroller.clientHeight / 3
    : savedScroll
}

export function syncList(panel, expanded, term) {
  for (const detail of panel.querySelectorAll('[data-detail]')) detail.hidden = !expanded.has(detail.dataset.detail)
  for (const toggle of panel.querySelectorAll('[data-expand]')) toggle.setAttribute('aria-expanded',String(expanded.has(toggle.dataset.expand)))
  const search = panel.querySelector('[data-search]')
  if (search) search.value = term
  const cards = [...panel.querySelectorAll('[data-filter]')]
  const query = term.trim().toLowerCase()
  for (const card of cards) card.hidden = !card.dataset.filter.includes(query)
  for(const group of panel.querySelectorAll('section.group')){
    const count=group.querySelector('.group-head .count')
    const shown=group.querySelectorAll('[data-filter]:not([hidden])').length
    if(count)count.textContent=String(shown)
    group.hidden=shown===0
  }
  const empty = panel.querySelector('[data-empty]')
  if (empty) empty.hidden = cards.some(card => !card.hidden)
}
