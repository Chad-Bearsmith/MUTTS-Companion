import { deleteField } from './field-deletion.js'
import { sampleCoverage } from './zone-preview.js'
import { combatZones } from '@mutts/core/library/combat-zones'
import { button, el, choose, promptActions, sheetDialog, showDialog } from './controls.js'
import { regionZone } from './zone-position.js'
import { documentUpdate } from './cleanup.js'

const colors = ['#cf8d78', '#e2b261', '#6cb998', '#88afe3', '#ba91cb']
export function registerZoneMenu() {
  const { game, foundry } = globalThis
  if (!game.user?.isGM) return
  game.settings.registerMenu('mutts', 'zoneSetup', {
    name: 'MUTTS Zone Setup',
    label: 'Open Zone Setup',
    hint: 'Configure Combat Zones for the current Scene. Divide the map into five columns or rows, or assign existing Regions to Combat Zones.',
    icon: 'fa-solid fa-table-columns',
    restricted: true,
    type: class ZoneMenu extends foundry.applications.api.ApplicationV2 {
      async render() {
        if (!game.user.isGM) return
        if (!globalThis.canvas?.ready || !globalThis.canvas.scene)
          return globalThis.ui.notifications.warn('Open a Scene to configure Combat Zones.')
        const settings = game.settings.sheet
        const restore = settings.rendered && !settings.minimized
        if (restore) await settings.minimize()
        const reopen = () => { if (restore && settings.rendered) void settings.maximize() }
        try {
          const dialog = zoneSetup()
          if (dialog) dialog.addEventListener('close', reopen, {once:true})
          else reopen()
        } catch (error) {
          reopen()
          throw error
        }
      }
    },
  })
}

export function zoneSetup() {
  const { canvas, game } = globalThis,
    scene = canvas.scene
  if (!game.user.isGM || !scene) return
  const dialog = sheetDialog('MUTTS Zone Setup', scene.name)
  const mode = choose(dialog, 'Layout', [
    ['columns', 'Five Columns'],
    ['rows', 'Five Rows'],
    ['existing', 'Assign Existing Regions'],
  ])
  const existing = Array.from(scene.regions)
  if (existing.some(regionZone)) mode.value = 'existing'
  const fields = el('div'),
    warning = el('small'),
    r = scene.dimensions.sceneRect,
    preview = el('div')
  dialog.classList.add('mutts-zone-setup')
  dialog.append(fields, warning)
  preview.className = 'mutts-map-preview'
  document.body.append(preview)
  dialog.addEventListener('close', () => {
    preview.remove()
    globalThis.Hooks.off('canvasPan', pan)
  })
  const pan = globalThis.Hooks.on('canvasPan', layout)
  function layout() {
    const { x, y } = canvas.stage.toGlobal({ x: r.x, y: r.y })
    Object.assign(preview.style, {
      left: x + 'px',
      top: y + 'px',
      width: r.width * canvas.stage.scale.x + 'px',
      height: r.height * canvas.stage.scale.y + 'px',
    })
  }
  let assignments, generated
  function review() {
    const messages = []
    if (mode.value === 'existing') {
      const unassigned = existing.filter((_,i) => !assignments[i].value)
      if (unassigned.length) messages.push('Unassigned Regions — ' + unassigned.map(r=>r.name).join(', ') + '.')
      const missing = combatZones.filter(n => !assignments.some(a => Number(a.value) === n))
      if (missing.length) messages.push('No Region for Zone ' + missing.join(', ') + '.')
      const {size, cells, pins, gaps, overlaps} = sampleCoverage(r, existing, assignments.map(a=>a.value))
      const map = el('canvas')
      map.width = map.height = size
      const context = map.getContext('2d')
      const color = n => n === 0 ? '#f38383' : n < 0 ? '#ffca64' : colors[n-1]
      cells.forEach((n,i) => {
        const x = i % size, y = Math.floor(i / size)
        const border = x && cells[i-1] !== n || y && cells[i-size] !== n
        context.fillStyle = color(n) + (border ? 'eb' : n > 0 ? '32' : (x+y)%5 ? '68' : 'c0')
        context.fillRect(x,y,1,1)
      })
      preview.replaceChildren(map)
      for (const {value,x,y} of pins) {
        const pin = el('span', value > 0 ? 'Zone ' + value : value ? 'Overlap' : 'Unassigned')
        pin.prepend(el('i'))
        pin.firstChild.className = 'fa-solid fa-location-dot'
        pin.style.setProperty('--pin-color', color(value))
        pin.style.left = 100*x + '%'
        pin.style.top = 100*y + '%'
        preview.append(pin)
      }
      if (gaps) messages.push('Unassigned ground is marked in red. Tokens may move freely in and out.')
      if (overlaps.length) messages.push('Overlap in amber — ' + overlaps.join(', ') + '.')
      messages.push('Sampled at elevation 0. Overlapping Zones prompt for a choice.')
    } else if (existing.length)
      messages.push('Existing Regions will be unassigned. Their shapes and behaviors are preserved.')
    warning.textContent = messages.join(' ')
  }
  function render() {
    fields.replaceChildren()
    preview.replaceChildren()
    if (mode.value === 'existing') {
      assignments = existing.map((reg) => {
        const field = choose(fields, reg.name, [
          ['', 'Unassigned'],
          ...combatZones.map((n) => [String(n), 'Zone ' + n]),
        ])
        field.parentElement.style.borderLeft = '4px solid ' + (reg.color?.toString() ?? '#888')
        field.value = String(regionZone(reg) || '')
        field.onchange = review
        return field
      })
    } else {
      const columns = mode.value === 'columns'
      preview.style.flexDirection = columns ? 'row' : 'column'
      generated = combatZones.map((n, i) => {
        const name = 'Combat Zone ' + n,
          color = colors[i],
          label = el('div', name)
        label.style.background = color + '44'
        label.style.borderColor = color
        preview.append(label)
        const width = r.width / (columns ? 5 : 1),
          height = r.height / (columns ? 1 : 5)
        return {
          name,
          color,
          flags: { mutts: { zone: n } },
          shapes: [
            {
              type: 'rectangle',
              x: r.x + (columns ? i * width : 0),
              y: r.y + (columns ? 0 : i * height),
              width,
              height,
              rotation: 0,
            },
          ],
        }
      })
    }
    layout()
    review()
  }
  mode.onchange = render
  dialog.append(
    promptActions(
      dialog,
      button('Save Setup', async () => {
        if (!game.user.isGM || scene !== canvas.scene || existing.length !== scene.regions.size)
          throw new Error('Scene changed. Reopen Zone Setup.')
        const ops = existing.flatMap((reg, i) => {
          const n = mode.value === 'existing' ? Number(assignments[i].value) : 0
          return n === (regionZone(reg) || 0)
            ? []
            : [documentUpdate(reg, n ? { 'flags.mutts.zone': n } : { 'flags.mutts.zone':deleteField() })]
        })
        if (mode.value !== 'existing')
          ops.push({ action: 'create', documentName: 'Region', parent: scene, data: generated })
        if (ops.length) await globalThis.foundry.documents.modifyBatch(ops)
        dialog.close()
      }),
    ),
  )
  render()
  return showDialog(dialog)
}
