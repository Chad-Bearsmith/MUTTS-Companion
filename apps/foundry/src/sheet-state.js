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
  return {values,opened,label,caret:label ? [active.selectionStart,active.selectionEnd] : null}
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
  for (const details of root.querySelectorAll('details')) details.open = state.opened.includes(details.querySelector('summary')?.textContent)
}
