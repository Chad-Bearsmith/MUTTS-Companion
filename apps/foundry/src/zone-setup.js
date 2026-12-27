import { combatZones } from '@mutts/core/library/combat-zones'
import { button, el, choose, promptActions, sheetDialog, showDialog } from './controls.js'
import { regionZone } from './zone-position.js'
import { documentUpdate } from './cleanup.js'

const colors = ['#cf8d78', '#e2b261', '#6cb998', '#88afe3', '#ba91cb']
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
      if (assignments.some((a) => !a.value)) messages.push('Unassigned Regions will be ignored.')
      if (combatZones.some((n) => !assignments.some((a) => Number(a.value) === n)))
        messages.push('Some Combat Zones have no Region.')
      let gaps = false,
        overlap = false
      for (let i = 0; i < 60; i++)
        for (let j = 0; j < 60; j++) {
          const point = { x: r.x + ((i + 0.5) * r.width) / 60, y: r.y + ((j + 0.5) * r.height) / 60, elevation: 0 }
          const zones = new Set(
            existing.flatMap((reg, k) =>
              assignments[k].value && reg.testPoint(point) ? [assignments[k].value] : [],
            ),
          )
          if (!zones.size) gaps = true
          if (zones.size > 1) overlap = true
        }
      if (gaps) messages.push('Gaps detected.')
      if (overlap) messages.push('Overlapping Combat Zones detected.')
      messages.push('Sampled at elevation 0. Ambiguous drops ask for a Zone.')
    } else if (existing.length)
      messages.push('Existing Regions will be unassigned. Their shapes and behaviors are preserved.')
    warning.textContent = messages.join(' ')
  }
  function render() {
    fields.replaceChildren()
    preview.replaceChildren()
    preview.hidden = mode.value === 'existing'
    if (preview.hidden) {
      assignments = existing.map((reg) => {
        const field = choose(fields, reg.name, [
          ['', 'Unassigned'],
          ...combatZones.map((n) => [String(n), 'Zone ' + n]),
        ])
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
      button('Save', async () => {
        if (!game.user.isGM || scene !== canvas.scene || existing.length !== scene.regions.size)
          throw new Error('Scene changed. Reopen Zone Setup.')
        const ops = existing.flatMap((reg, i) => {
          const n = mode.value === 'existing' ? Number(assignments[i].value) : 0
          return n === (regionZone(reg) || 0)
            ? []
            : [documentUpdate(reg, n ? { 'flags.mutts.zone': n } : { 'flags.mutts.-=zone': null })]
        })
        if (mode.value !== 'existing')
          ops.push({ action: 'create', documentName: 'Region', parent: scene, data: generated })
        if (ops.length) await globalThis.foundry.documents.modifyBatch(ops)
        dialog.close()
      }),
    ),
  )
  render()
  showDialog(dialog)
}
