import {scopedCombat} from './encounter.js'
import { el, field } from './controls.js'

let fieldId = 0
export function recipientStepper(input, title, label) {
  const wrapper = input.parentElement
  const row = el('div')
  row.className = 'step-field'
  wrapper.replaceWith(row)
  const steps = el('div')
  steps.className = 'difficulty-stepper'
  row.append(wrapper, steps)
  wrapper.htmlFor = input.id = 'mutts-recipient-' + ++fieldId
  const step = (symbol, word, action) => {
    const control = el('button', symbol)
    control.type = 'button'
    control.setAttribute('aria-label', word + ' ' + title + ' for ' + label)
    control.title = control.getAttribute('aria-label')
    control.onclick = () => {
      if (input.disabled) return
      action()
      input.dispatchEvent(new globalThis.Event('input', { bubbles: true }))
      input.dispatchEvent(new globalThis.Event('change', { bubbles: true }))
    }
    return control
  }
  const minus = step('−', 'Decrease', () => input.stepDown())
  const plus = step('+', 'Increase', () => input.stepUp())
  input.max = String(Number.MAX_SAFE_INTEGER)
  steps.append(minus, input, plus)
  function refresh() {
    minus.disabled = input.disabled || input.valueAsNumber <= 0
    plus.disabled = input.disabled || input.valueAsNumber >= Number.MAX_SAFE_INTEGER
  }
  input.addEventListener('input', refresh)
  refresh()
  return { minus, plus }
}

const fields = [
  ['opposing', 'Opposing Final DoS'],
  ['support', 'Support FDoS'],
]

export function recipientValue(shared, offset) {
  return Math.max(0, shared + offset)
}

// The original card holds shared values and sparse, token-keyed offsets. Receipts
// store the actual numbers at confirmation, so later changes affect pending rows only.
export function recipientValues(message, state, notify) {
  const host = el('div')
  const lines = new Map()
  const drafts = (state.reactionDrafts ??= new Map())
  let drawn,
    controls = []
  function stored(key, kind) {
    return drafts.get(key + '.' + kind) ?? message.getFlag('mutts', 'reactionValues')?.[key]?.[kind] ?? 0
  }
  function get(key, kind) {
    return recipientValue(stored('shared', kind), key === 'shared' ? 0 : stored(key, kind))
  }
  const manualMode=()=>!scopedCombat(message.flags?.mutts?.rollCard)||globalThis.game.settings.get('mutts','reactionMode')==='Manual'
  function draw(rows) {
    const manual=manualMode()
    const signature = manual+JSON.stringify(rows.map((r) => [r.key, r.label, r.pending, r.editable]))
    if (drawn !== signature) {
      drawn = signature
      controls = []
      host.replaceChildren()
      lines.clear()
      function pair(key, label, editable) {
        const line = el('section')
        line.className = 'mc-reactions'
        lines.set(key, line)
        line.append(el('strong', label))
        if(!manual){
          const existing=fields.map(([kind,title])=>get(key,kind)?title+' '+get(key,kind):'').filter(Boolean)
          if(existing.length)line.append(el('small',existing.join(' · ')))
          return
        }
        const pair = el('div')
        pair.className = 'mc-pair'
        line.append(pair)
        host.append(line)
        for (const [kind, title] of fields) {
          const input = field(pair, title, get(key, kind), 'number')
          input.setAttribute('aria-label', title)
          input.required = true
          input.disabled = !editable
          const hint = el('small')
          hint.className = 'mc-offset'
          input.parentElement.append(hint)
          const { minus, plus } = recipientStepper(input, title, label)
          const path = key + '.' + kind
          input.oninput = () => {
            if (!input.validity.valid || !Number.isSafeInteger(input.valueAsNumber)) {
              input.setAttribute('aria-invalid', 'true')
              notify()
              return
            }
            input.removeAttribute('aria-invalid')
            drafts.set(path, input.valueAsNumber - (key === 'shared' ? 0 : stored('shared', kind)))
            notify()
          }
          input.onchange = async () => {
            if (!input.validity.valid || !drafts.has(path) || !(message.isAuthor || globalThis.game.user.isGM)) return
            const value = drafts.get(path)
            try {
              await message.update({ ['flags.mutts.reactionValues.' + path]: value })
              if (drafts.get(path) === value) drafts.delete(path)
            } catch (error) {
              drafts.delete(path)
              globalThis.ui.notifications.error(error.message)
            }
            notify()
          }
          controls.push({ key, kind, input, hint, minus, plus })
        }
      }
      const shared = rows.length > 1
      if (manual && shared && rows.some((r) => r.pending))
        pair(
          'shared',
          'All Recipients',
          rows.some((r) => r.editable && r.pending),
        )
      for (const r of rows) {
        if (r.pending) pair(r.key, r.label, r.editable)
      }
    }
    for (const { key, kind, input, hint, minus, plus } of controls) {
      if (input !== document.activeElement && !input.hasAttribute('aria-invalid')) input.value = get(key, kind)
      minus.disabled = input.disabled || get(key, kind) <= 0
      plus.disabled = input.disabled || get(key, kind) >= Number.MAX_SAFE_INTEGER
      const delta = get(key, kind) - stored('shared', kind)
      const show = key !== 'shared' && rows.length > 1 && delta !== 0
      hint.hidden = !show
      hint.textContent = show ? (delta > 0 ? '+' : '') + delta : ''
      input.title = show ? 'Shared ' + stored('shared', kind) + ' · Individual Offset ' + hint.textContent : ''
      if (show) input.setAttribute('aria-description', input.title)
      else input.removeAttribute('aria-description')
    }
  }
  function valid(key) {
    return controls.every(c => (c.key !== 'shared' && c.key !== key) || c.input.validity.valid)
  }
  return { host, get, draw, lines, valid, manual:manualMode }
}
