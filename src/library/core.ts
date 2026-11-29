import manifest from '../../data/manifest.json'
import functionTags from '../../data/tags/function.json'
import rangeTags from '../../data/tags/range.json'
import expertiseTags from '../../data/tags/expertise.json'
import flawFunctionTags from '../../data/tags/flaw-function.json'
import { loadReferencePack } from './reference'

export const coreReference = loadReferencePack(manifest, {
  'tags/function.json': functionTags,
  'tags/range.json': rangeTags,
  'tags/expertise.json': expertiseTags,
  'tags/flaw-function.json': flawFunctionTags,
})
