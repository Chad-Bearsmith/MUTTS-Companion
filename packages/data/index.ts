import { officialCharges } from './charges.ts'
export { officialCharges }
export { default as manifest } from './manifest.json' with { type: 'json' }
export { default as conditions } from './conditions/reference.json' with { type: 'json' }
import functionTags from './tags/function.json' with { type: 'json' }
import triggerTags from './tags/trigger.json' with { type: 'json' }
import oppositionTags from './tags/opposition.json' with { type: 'json' }
import effectTags from './tags/effect.json' with { type: 'json' }
import damageTags from './tags/damage.json' with { type: 'json' }
import baneTags from './tags/bane.json' with { type: 'json' }
import boonTags from './tags/boon.json' with { type: 'json' }
import uniqueTags from './tags/unique.json' with { type: 'json' }
import restrictionTags from './tags/restriction.json' with { type: 'json' }
import rangeTags from './tags/range.json' with { type: 'json' }
import independentTags from './tags/independent.json' with { type: 'json' }
import expertiseTags from './tags/expertise.json' with { type: 'json' }
import flawFunctionTags from './tags/flaw-function.json' with { type: 'json' }
import flawTags from './tags/flaw.json' with { type: 'json' }
import flawBaneTags from './tags/flaw-bane.json' with { type: 'json' }
import rewardUniqueTags from './tags/reward-unique.json' with { type: 'json' }
import rewardRestrictionTags from './tags/reward-restriction.json' with { type: 'json' }
import rewardIndependentTags from './tags/reward-independent.json' with { type: 'json' }

export const tagFiles = {
  'tags/function.json': functionTags,
  'tags/trigger.json': triggerTags,
  'tags/opposition.json': oppositionTags,
  'tags/effect.json': effectTags,
  'tags/damage.json': damageTags,
  'tags/bane.json': baneTags,
  'tags/boon.json': boonTags,
  'tags/unique.json': uniqueTags,
  'tags/restriction.json': restrictionTags,
  'tags/range.json': rangeTags,
  'tags/independent.json': independentTags,
  'tags/expertise.json': expertiseTags,
  'tags/flaw-function.json': flawFunctionTags,
  'tags/flaw.json': flawTags,
  'tags/flaw-bane.json': flawBaneTags,
  'tags/reward-unique.json': rewardUniqueTags,
  'tags/reward-restriction.json': rewardRestrictionTags,
  'tags/reward-independent.json': rewardIndependentTags,
}

// Consumers opt into author publications when they support historical sheet pins.
export const publishedCore = {
  manifest: officialCharges.manifest,
  tagFiles: {
    ...tagFiles,
    'tags/restriction.json': restrictionTags.map(tag => tag.id === 'restriction.charges' ? officialCharges.definition : tag),
  },
}
