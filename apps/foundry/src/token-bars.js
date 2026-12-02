import {currentScope, applyResource} from './play.js'
import {independentLink} from './independent-token.js'

const bars = {
  damageValue: {label: 'Damage Value', resource: 'damage', threshold: 'defeat'},
  actionPoints: {label: 'Action Points', resource: 'ap', threshold: 'ap'},
}

function resourceFor(actor, attribute) {
  const bar = bars[attribute]
  const link = independentLink(actor)
  let doc = link ? globalThis.fromUuidSync(link) : actor
  if (!doc?.system?.portable || (link && doc.documentName !== 'Item')) return null
  let scope = currentScope(doc)
  if (link && bar.resource === 'ap' && scope.state.ap === null) {
    doc = doc.actor
    scope = currentScope(doc)
  }
  const value = scope.state[bar.resource]
  return value === null ? null : {doc, value, max: scope.limits[bar.threshold] ?? 0}
}

export function actorBar(actor, attribute) {
  const pool = resourceFor(actor, attribute)
  return pool && {value: pool.value, max: pool.max}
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
      if (result && Object.hasOwn(bars, result.attribute)) result.editable = this.actor.isOwner
      return result
    }
  }

  CONFIG.Actor.documentClass = class extends CONFIG.Actor.documentClass {
    async modifyTokenAttribute(attribute, value, isDelta=false, isBar=true) {
      if (!Object.hasOwn(bars, attribute)) return super.modifyTokenAttribute(attribute, value, isDelta, isBar)
      if (!this.isOwner) throw new Error('Only an owner or GM can adjust this resource.')
      const pool = resourceFor(this, attribute)
      if (!pool) throw new Error('This resource is unavailable.')
      const delta = isDelta ? value : value - pool.value
      if (delta && Hooks.call('modifyTokenAttribute', {attribute, value, isDelta, isBar},
        {['system.' + attribute + '.value']: Math.max(0, pool.value + delta)}, this)) {
        await applyResource(pool.doc, bars[attribute].resource, delta)
      }
      return this
    }
  }
}
