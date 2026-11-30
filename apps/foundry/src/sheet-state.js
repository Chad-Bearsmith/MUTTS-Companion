// Document-backed inputs reconcile in their sheet model. These controls own only local UI state.
export function captureSheetState(root) {
  if (!root) return
  const values = new Map()
  for (const input of root.querySelectorAll('[data-effects] input,[data-effects] select,[data-chat] input,[data-chat] select')) {
    values.set(input.labels?.[0]?.firstChild.textContent,input.value)
  }
  const opened = [...root.querySelectorAll('details[open]')].map(d => d.querySelector('summary')?.textContent)
  const active = root.ownerDocument.activeElement
  const label = root.contains(active) && active.labels?.[0]?.firstChild.textContent
  return {values,opened,label,railScroll:root.querySelector('aside')?.scrollTop,caret:label ? [active.selectionStart,active.selectionEnd] : null}
}

export function restoreSheetState(root,state) {
  if (!state) return
  for (const input of root.querySelectorAll('input,textarea,select')) {
    const label = input.labels?.[0]?.firstChild.textContent
    if (state.values.has(label) && input.closest('[data-effects],[data-chat]')) input.value = state.values.get(label)
    if (label && label === state.label && !input.closest('[hidden]')) {
      input.focus({preventScroll:true})
      if (state.caret[0] != null) input.setSelectionRange(...state.caret)
    }
  }
  const rail = root.querySelector('aside')
  if (rail && state.railScroll != null) rail.scrollTop = state.railScroll
  for (const details of root.querySelectorAll('details')) details.open = state.opened.includes(details.querySelector('summary')?.textContent)
}

export function syncList(panel, expanded, term) {
  for (const detail of panel.querySelectorAll('[data-detail]')) detail.hidden = !expanded.has(detail.dataset.detail)
  for (const toggle of panel.querySelectorAll('[data-expand]')) toggle.setAttribute('aria-expanded',String(expanded.has(toggle.dataset.expand)))
  const search = panel.querySelector('[data-search]')
  if (search) search.value = term
  const cards = [...panel.querySelectorAll('[data-filter]')]
  for (const card of cards) card.hidden = !card.dataset.filter.includes(term.toLowerCase())
  const empty = panel.querySelector('[data-empty]')
  if (empty) empty.hidden = cards.some(card => !card.hidden)
}
