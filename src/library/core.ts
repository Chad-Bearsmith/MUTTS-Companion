import manifest from '../../data/manifest.json'
import functionTags from '../../data/tags/function.json'
import rangeTags from '../../data/tags/range.json'
import expertiseTags from '../../data/tags/expertise.json'
import flawFunctionTags from '../../data/tags/flaw-function.json'
import effectTags from '../../data/tags/effect.json'
import restrictionTags from '../../data/tags/restriction.json'
import rewardRestrictionTags from '../../data/tags/reward-restriction.json'
import { loadReferencePack } from './reference'

export const coreReference = loadReferencePack(manifest, {
  'tags/function.json': functionTags,
  'tags/range.json': rangeTags,
  'tags/expertise.json': expertiseTags,
  'tags/flaw-function.json': flawFunctionTags,
  'tags/effect.json': effectTags,
  'tags/restriction.json': restrictionTags,
  'tags/reward-restriction.json': rewardRestrictionTags,
})
