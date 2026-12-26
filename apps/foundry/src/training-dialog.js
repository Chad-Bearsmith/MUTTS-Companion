import { universalRow } from '@mutts/core/library/universal-improvement'
import { button, el, promptActions, sheetDialog, showDialog } from './controls.js'

// A draft selection only. End Session revalidates and charges the confirmed selection.
export function trainingDialog(actor, sheet, options, selected, wealth, save) {
  const dialog = sheetDialog('Train Skills', actor.name)
  const draft = new Set(selected)
  const search = el('input')
  search.type = 'search'
  search.placeholder = 'Search Skills'
  search.setAttribute('aria-label', search.placeholder)
  const list = el('div')
  list.className = 'training-options'
  const total = el('small')
  total.setAttribute('role', 'status')
  const confirm = button('Confirm', () => {
    save(draft)
    dialog.close()
  })
  function refresh() {
    const cost = options.reduce((sum, row) => sum + (draft.has(row.key) ? row.price : 0), 0)
    confirm.disabled = cost > wealth || !Number.isSafeInteger(cost)
    total.textContent = draft.size+' selected · Training '+cost+'¤ · Wealth '+wealth+' → '+(wealth-cost)+(confirm.disabled?' · Insufficient Wealth':'')
  }
  function filter() {
    const query = search.value.trim().toLowerCase()
    list.replaceChildren()
    const groups = new Map([['', []]])
    for (const row of options) {
      if (!row.label.toLowerCase().includes(query)) continue
      const id = row.ownerId ?? ''
      if (!groups.has(id)) groups.set(id, [])
      groups.get(id).push(row)
    }
    for (const [id, rows] of groups) {
      if (!rows.length) continue
      if (id) list.append(el('h3', sheet.skills.find(skill => skill.id === id)?.name))
      for (const row of rows) {
        const line = el('div')
        const check = el('input')
        check.type = 'checkbox'
        check.setAttribute('aria-label', 'Train '+row.label)
        check.disabled = row.problem || row.price === null
        check.checked = draft.has(row.key)
        check.onchange = () => {
          if (check.checked) draft.add(row.key)
          else draft.delete(row.key)
          refresh()
        }
        const caption = row.key === universalRow.key && row.before !== null ? row.label+' · '+row.before+' BP' : row.skill?.name ?? row.label
        line.append(check, el('span', caption), el('b', check.disabled ? 'Review BP' : row.price+'¤'))
        list.append(line)
      }
    }
    if (!list.childElementCount) list.append(el('p', 'No matching Skills.'))
  }
  search.oninput = filter
  dialog.append(search, list, total, promptActions(dialog, confirm))
  filter()
  refresh()
  showDialog(dialog)
  search.focus()
}
