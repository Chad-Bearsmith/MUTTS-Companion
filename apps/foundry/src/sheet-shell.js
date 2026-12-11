import { normalizeNumbers } from './controls.js'
import { icon } from './icons.js'

const directory = 'systems/mutts/templates/'
let partials

export function playWindow(options) {
  return { ...options, position: {
    width: Math.min(1100, globalThis.innerWidth),
    height: Math.min(850, Math.floor(globalThis.innerHeight * 0.94)),
    ...options.position,
  } }
}

export function stat(id, name, base, total) {
  const change = total == null || base == null ? null : total - base
  return { id, name, base: base ?? '—', total: total ?? '—',
    change: change === null ? null : (change > 0 ? '+' : '') + String(change).replace('-', '−') }
}

export function meter(key, name, value, thresholdName, threshold, options = {}) {
  return { key, name, value, icon: key === 'ap' ? 'combat' : key, currency: key === 'wealth',
    thresholdName, threshold: threshold ?? '—', fill: threshold > 0 ? Math.min(100, value * 100 / threshold) : 0,
    atMinimum: value <= 0, atMaximum: value >= Number.MAX_SAFE_INTEGER, ...options }
}

export async function sheetElement(name, view) {
  if(view.playable || name==='actor') {
    const defaultIcon=(name==='actor'?globalThis.CONFIG.Actor:globalThis.CONFIG.Item).documentClass.DEFAULT_ICON
    if(view.portrait===defaultIcon)view.portrait=null
  }
  if(view.name)view.initial=view.name.trim().split(/\s+/).slice(0,2).map(part=>[...part][0]).join('').toLocaleUpperCase()
  const api = globalThis.foundry.applications.handlebars
  partials ??= api.loadTemplates(Object.fromEntries(['identity','tags','rail','list','build','improvement','portrait','name','build-footer'].map(key =>
    ['mutts-'+key,directory+key+'.hbs']))).catch(error => { partials = null; throw error })
  await partials
  const holder = document.createElement('div')
  holder.innerHTML = await api.renderTemplate(directory + name + '.hbs', view)
  for (const node of holder.querySelectorAll('[data-icon]')) {
    node.outerHTML = icon(node.dataset.icon.toLowerCase())
  }
  normalizeNumbers(holder.firstElementChild)
  return holder.firstElementChild
}
