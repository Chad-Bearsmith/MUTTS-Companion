// Local, modal decisions keep keyboard focus inside the prompt and return it to the trigger.
export function confirmAction(action: string, message: string): Promise<boolean> {
  const dialog = document.createElement('dialog')
  dialog.className = 'decision-dialog'
  const title = document.createElement('h2')
  title.id = 'decision-' + crypto.randomUUID()
  title.textContent = action
  dialog.setAttribute('aria-labelledby', title.id)
  const description = document.createElement('p')
  description.textContent = message
  description.id = title.id + '-message'
  dialog.setAttribute('aria-describedby', description.id)
  const buttons = document.createElement('div')
  buttons.className = 'dialog-actions'
  for (const [label, value] of [['Cancel', 'cancel'], [action, 'confirm']]) {
    const button = document.createElement('button')
    button.type = 'button'
    button.className = value === 'cancel' ? 'secondary-button' : 'primary-button'
    button.textContent = label
    button.addEventListener('click', () => dialog.close(value))
    buttons.append(button)
  }
  dialog.append(title, description, buttons)
  document.body.append(dialog)
  return new Promise(resolve => {
    const cancel = () => dialog.close('cancel')
    window.addEventListener('hashchange', cancel)
    dialog.addEventListener('close', () => {
      window.removeEventListener('hashchange', cancel)
      dialog.remove()
      resolve(dialog.returnValue === 'confirm')
    }, { once: true })
    dialog.showModal()
  })
}
