import { icon } from './icons.js'

export function el(tag, text) {
  const node = document.createElement(tag)
  if (text !== undefined) node.textContent = text
  return node
}

export function button(label, action) {
  const node = el('button', label)
  node.type = 'button'
  node.addEventListener('click', async () => {
    node.disabled = true
    try { await action() } catch (error) { globalThis.ui.notifications.error(error.message) }
    finally { node.disabled = false }
  })
  return node
}

export function field(parent, label, value, type = 'text') {
  const wrapper = el('label', label)
  const input = el(type === 'textarea' ? 'textarea' : 'input')
  if (type !== 'textarea') input.type = type
  if (type === 'number') { input.min = '0'; input.step = '1' }
  input.value = value ?? ''
  wrapper.append(input)
  parent.append(wrapper)
  return input
}

export function numberValue(input) {
  if (!input.validity.valid) throw new Error('Enter a non-negative whole number or leave the value blank.')
  return input.value === '' ? null : Number(input.value)
}

export function choose(parent, label, entries) {
  const wrapper = el('label', label)
  const select = el('select')
  select.setAttribute('aria-label', label)
  for (const [value, name] of entries) select.add(new Option(name, value))
  wrapper.append(select)
  parent.append(wrapper)
  return select
}

export function sheetDialog(title) {
  const dialog = el('dialog')
  const theme = globalThis.game.settings.get('core','uiConfig').colorScheme.applications
  dialog.className = 'mutts-prompt'
  if (theme === 'dark' || (!theme && globalThis.matchMedia('(prefers-color-scheme: dark)').matches)) dialog.classList.add('theme-dark')
  const heading = el('div')
  heading.className = 'heading'
  const close = button('',() => dialog.close())
  close.innerHTML = icon('close')
  close.title = 'Close Dialog'
  close.setAttribute('aria-label',close.title)
  dialog.setAttribute('aria-label',title)
  heading.append(el('h2',title),close)
  dialog.append(heading)
  normalizeNumbers(dialog)
  return dialog
}

export function showDialog(dialog){
  document.body.append(dialog)
  dialog.addEventListener('close',()=>dialog.remove(),{once:true})
  dialog.showModal()
  return dialog
}

export function normalizeNumbers(root){
  function normalize(input){
    if(input?.matches('input[type=number]') && input.value==='' && !input.validity.badInput){
      input.value='0'
      input.dispatchEvent(new globalThis.Event('input',{bubbles:true}))
      input.dispatchEvent(new globalThis.Event('change',{bubbles:true}))
    }
  }
  root.addEventListener('focusout',e=>normalize(e.target),true)
  root.addEventListener('keydown',e=>{if(e.key==='Enter')normalize(e.target)},true)
}
