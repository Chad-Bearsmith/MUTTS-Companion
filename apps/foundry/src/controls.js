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
