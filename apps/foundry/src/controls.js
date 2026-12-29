import { icon } from './icons.js'

// Carolingian styles portraits even before Initiative, when a short tracker
// has neither positioned rows nor scrolling clones.
export function isCarouselPortrait(row) {
  return !!row.closest('#combat-popout') && (
    !!row.closest('body.crlngn-ui.crlngn-combat-tracker') ||
    row.classList.contains('crlngn-positioned') || !!row.dataset.cloneSourceId
  )
}

export function el(tag, text) {
  const node = document.createElement(tag)
  if (text !== undefined) node.textContent = text
  return node
}

export function button(label, action) {
  const node = el('button', label)
  node.type = 'button'
  node.addEventListener('click', async () => {
    // Only the form owns disabled. A refresh during the action may have
    // invalidated the target, payment or selection.
    if (node.disabled || node.ariaBusy === 'true') return
    node.ariaBusy = 'true'
    node.inert = true
    try { await action() } catch (error) { globalThis.ui.notifications.error(error.message) }
    finally { node.inert = false; node.ariaBusy = null }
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

let difficultyFieldId = 0

export function difficultyField(parent) {
  const row = el('div')
  row.className = 'roll-difficulty'
  const input = field(row, 'Difficulty Modifier', 0, 'number')
  input.removeAttribute('min')
  input.id = 'mutts-difficulty-' + ++difficultyFieldId
  input.parentElement.htmlFor = input.id
  const steps = el('div')
  steps.className = 'difficulty-stepper'
  function step(symbol, label, action) {
    const control = button(symbol, () => {
      action()
      input.dispatchEvent(new globalThis.Event('input', {bubbles:true}))
    })
    control.title = label + ' Difficulty Modifier'
    control.setAttribute('aria-label', control.title)
    return control
  }
  steps.append(step('−','Decrease',() => input.stepDown()), input, step('+','Increase',() => input.stepUp()))
  row.append(steps)
  parent.append(row)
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

export function sheetDialog(title,context) {
  const dialog = el('dialog')
  const theme = globalThis.game.settings.get('core','uiConfig').colorScheme.applications
  dialog.className = 'mutts-prompt'
  if (theme === 'dark' || (!theme && globalThis.matchMedia('(prefers-color-scheme: dark)').matches)) dialog.classList.add('theme-dark')
  const heading = el('div')
  heading.className = 'heading'
  heading.addEventListener('pointerdown',event=>{
    if(event.button!==0 || event.target.closest('button'))return
    const box=dialog.getBoundingClientRect()
    const x=event.clientX-box.left,y=event.clientY-box.top
    // Turn prompts initially live inside a centered, transformed stack.
    if(dialog.parentElement?.classList.contains('mutts-turn-prompts'))document.body.append(dialog)
    function move(e){
      dialog.style.position='fixed';dialog.style.margin='0';dialog.style.inset='auto'
      dialog.style.left=Math.max(0,Math.min(globalThis.innerWidth-box.width,e.clientX-x))+'px'
      dialog.style.top=Math.max(0,Math.min(globalThis.innerHeight-heading.offsetHeight,e.clientY-y))+'px'
    }
    move(event);heading.setPointerCapture(event.pointerId)
    heading.addEventListener('pointermove',move)
    heading.addEventListener('lostpointercapture',()=>heading.removeEventListener('pointermove',move),{once:true})
  })
  const close = button('',() => dialog.close())
  close.innerHTML = icon('close')
  close.title = 'Close Dialog'
  close.setAttribute('aria-label',close.title)
  dialog.setAttribute('aria-label',title)
  const titles=el('div')
  if(context)titles.append(el('small',context))
  titles.append(el('h2',title));heading.append(titles,close)
  dialog.append(heading)
  normalizeNumbers(dialog)
  return dialog
}

export function promptActions(dialog,primary,...secondary){
  const footer=el('footer');footer.className='actions'
  primary.classList.add('primary')
  footer.append(button('Cancel',()=>dialog.close()),...secondary,primary)
  return footer
}

export function confirmPrompt(title,context,message,action){
  const dialog=sheetDialog(title,context)
  const confirm=button(action,()=>dialog.close('confirmed'))
  const closed=new Promise(resolve=>dialog.addEventListener('close',()=>resolve(dialog.returnValue==='confirmed'),{once:true}))
  dialog.append(el('p',message),promptActions(dialog,confirm))
  showDialog(dialog)
  return closed
}

// Long-lived reviews must coexist with chat, the canvas and nested rolls.
export function showPanel(dialog){
  dialog.classList.add('mutts-floating')
  document.body.append(dialog)
  dialog.addEventListener('close',()=>dialog.remove(),{once:true})
  dialog.show()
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
