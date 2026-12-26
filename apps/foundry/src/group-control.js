import { button } from './controls.js'

export function registerGroupControl(hooks, game, open) {
  let bar, control, resize, changes

  function position() {
    if (!control) return
    // The shortcut is a sibling of the hotbar, so it cannot inherit its theme's slot color.
    const color = globalThis.getComputedStyle(bar).getPropertyValue('--slot-color').trim()
    control.style.setProperty('--control-bg-color', color || 'var(--color-cool-5-90)')
    const bounds = bar.getBoundingClientRect()
    const size = control.offsetWidth
    const gap = 10
    const left = Math.max(0, bounds.left - size - gap)
    // Center on two-row bars and stay on screen when Carolingian slides the bar down.
    const bottom = Math.min(bounds.bottom, globalThis.innerHeight)
    let top = bottom - (Math.max(bounds.height, size) + size) / 2
    const players = document.getElementById('players-active')?.getBoundingClientRect()
    if (players && players.right > left && players.top < top + size && players.bottom > top) {
      top = players.top - size - gap
    }
    control.style.left = left + 'px'
    control.style.top = Math.max(0, top) + 'px'
  }

  function remove() {
    resize?.disconnect()
    changes?.disconnect()
    bar?.removeEventListener('transitionend', position)
    control?.remove()
    control = bar = undefined
  }

  function mount() {
    const root = document.getElementById('interface')
    const hotbar = document.getElementById('hotbar')
    if (!game.user?.isGM || !root || !hotbar) return remove()
    if (bar === hotbar && control?.isConnected) return position()
    remove()
    bar = hotbar
    control = button('', open)
    control.id = 'mutts-group-roll'
    control.className = 'mutts-group-control ui-control icon fa-solid fa-users'
    control.setAttribute('aria-label', 'Group Skill Roll')
    control.dataset.tooltip = 'Group Skill Roll'
    control.dataset.tooltipDirection = 'UP'
    // Keep the shortcut outside the hotbar's fade, clipping and auto-hide rules.
    root.append(control)
    resize = new globalThis.ResizeObserver(position)
    resize.observe(root)
    resize.observe(bar)
    resize.observe(control)
    changes = new globalThis.MutationObserver(position)
    changes.observe(bar, { attributes: true, attributeFilter: ['class', 'style'] })
    changes.observe(document.body, { attributes: true, attributeFilter: ['class'] })
    bar.addEventListener('transitionend', position)
    position()
  }

  hooks.on('renderHotbar', mount)
  hooks.once('ready', mount)
  hooks.on('closeHotbar', remove)
  hooks.on('renderPlayers', position)
}
