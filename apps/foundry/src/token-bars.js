import {currentScope} from './play.js'
import {independentLink} from './independent-token.js'

const bars = {
  damageValue: {label: 'Damage Value', resource: 'damage', threshold: 'defeat', color: 0xf0b1b3},
  actionPoints: {label: 'Action Points', resource: 'ap', threshold: 'ap', color: 0xacd2b7},
}

export function actorBar(actor, attribute) {
  const bar = bars[attribute]
  const link = independentLink(actor)
  const doc = link ? globalThis.fromUuidSync(link) : actor
  if (!doc?.system?.portable || (link && doc.documentName !== 'Item')) return null
  let scope = currentScope(doc)
  if (link && bar.resource === 'ap' && scope.state.ap === null) {
    scope = currentScope(doc.actor)
  }
  const value = scope.state[bar.resource]
  return value === null ? null : {value, max: scope.limits[bar.threshold] ?? 0}
}

const slots = ['bar1', 'bar2']
function displayedSlots(doc) {
  return slots.filter(key => doc[key].max > 0 && Object.hasOwn(bars, doc[key].attribute))
}

export function registerTokenBars() {
  const {CONFIG, Hooks} = globalThis
  for (const type of ['character', 'enemy']) {
    CONFIG.Actor.trackableAttributes[type] = {bar: Object.keys(bars), value: []}
  }

  CONFIG.Token.documentClass = class extends CONFIG.Token.documentClass {
    static getTrackedAttributeChoices(attributes) {
      const choices = super.getTrackedAttributeChoices(attributes)
      for (const choice of choices) {
        if (Object.hasOwn(bars, choice.value)) choice.label = bars[choice.value].label
      }
      return choices
    }

    getBarAttribute(name, options) {
      const result = super.getBarAttribute(name, options)
      if (result && Object.hasOwn(bars, result.attribute)) result.editable = false
      return result
    }
  }

  CONFIG.Actor.documentClass = class extends CONFIG.Actor.documentClass {
    async modifyTokenAttribute(attribute, ...args) {
      if (Object.hasOwn(bars, attribute)) return this
      return super.modifyTokenAttribute(attribute, ...args)
    }
  }

  Hooks.on('renderTokenHUD', (hud, element) => {
    for (const key of slots) {
      if (Object.hasOwn(bars, hud.document[key].attribute)) element.querySelector('.attribute.' + key)?.remove()
    }
  })

  CONFIG.Token.objectClass = class extends CONFIG.Token.objectClass {
    _applyRenderFlags(flags) {
      super._applyRenderFlags(flags)
      if (flags.refreshSize) this._nativeTooltipY = this.tooltip.y
      if (this._nativeTooltipY === undefined || !(flags.refreshSize || flags.refreshBars || flags.refreshState)) return
      const first = this.bars.visible && displayedSlots(this.document)[0]
      const top = first ? this.bars[first].y : 0
      const elevationY = this._nativeTooltipY + top
      this.levelIndicator.y += elevationY - this.tooltip.y
      this.tooltip.y = elevationY
    }

    _drawBar(index, graphic, data) {
      if (!Object.hasOwn(bars, data.attribute)) return super._drawBar(index, graphic, data)
      const rows = displayedSlots(this.document)
      const row = rows.indexOf(slots[index])
      const {width, height} = this.document.getSize()
      const unit = Math.min(width, height, globalThis.canvas.dimensions.size) / 68
      const panelHeight = (4 + 5 * rows.length) * unit
      graphic.clear()
      graphic.position.set(0, -panelHeight - 4 * unit)
      if (row === 0) {
        graphic.beginFill(0, 0.14).drawRoundedRect(-unit, 0, width + 2 * unit, panelHeight + 2 * unit, 4 * unit).endFill()
        graphic.beginFill(0x211f1d, 245 / 255).drawRoundedRect(0, 0, width, panelHeight, 3 * unit).endFill()
      }
      const x = 3 * unit
      const y = (3 + 5 * row) * unit
      const track = width - 2 * x
      const fill = Math.max(0, Math.min(1, data.value / data.max)) * track
      const radius = 1.5 * unit
      graphic.beginFill(0x57554e).drawRoundedRect(x, y, track, 3 * unit, radius).endFill()
      if (fill > 0) {
        graphic.beginFill(bars[data.attribute].color)
        graphic.drawRoundedRect(x, y, fill, 3 * unit, Math.min(fill / 2, radius))
        if (fill >= 2 * radius && fill <= track - radius) graphic.drawRect(x + fill - radius, y, radius, 3 * unit)
        graphic.endFill()
      }
    }
  }
}
