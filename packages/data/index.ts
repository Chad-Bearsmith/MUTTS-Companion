import { officialCharges } from './charges.ts'
export { officialCharges }
export { default as manifest } from './manifest.json' with { type: 'json' }
import baselineConditions from './conditions/reference.json' with { type: 'json' }
import release from './releases/srd.json' with { type: 'json' }
import { chapters, chapterSections, releasePin } from './rulebook.ts'
import type { ReferenceTag } from '../core/src/library/reference.ts'
import type { ConditionDefinition } from '../core/src/library/condition-reference.ts'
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

export const baselineTagFiles = {
  ...tagFiles,
  'tags/restriction.json': restrictionTags.map(tag => tag.id === 'restriction.charges' ? officialCharges.definition : tag),
}

const editedTags = release.tags as Record<string, { file: string; definition: ReferenceTag } | null>
const editedConditions = release.conditions as Record<string, ConditionDefinition | null>

// Catalog consumers display these excerpts as plain text, including outside the Companion.
function catalogParagraph(text: string) {
  return text.replace(/^> /gm, '').replace(/^::(?:formula|example) /gm, '')
    .replace(/\*\*([^*]+)\*\*/g, '$1').replace(/(\[[^\]]+\])\(tag:[\w.-]+\)/g, '$1')
}

// The category introductions and condition guidance are authored in their SRD chapters.
const sections: Record<string, string> = { ...officialCharges.manifest.sections }
const conditionChapter = chapters.find(chapter => chapter.id === 'banes-boons')
for (const chapter of chapters.filter(c => ['skill-tags', 'flaw-tags', 'wealth-rewards'].includes(c.id))) {
  for (const section of chapterSections(chapter)) {
    if (section.level !== 2) continue
    const qualified = chapter.title + ' → ' + section.title
    const key = qualified in sections ? qualified : chapter.id === 'skill-tags' ? section.title : ''
    if (key in sections && section.paragraphs.length) sections[key] = section.paragraphs.filter(p => p !== '---').map(catalogParagraph).join('\n\n')
  }
}

// Delayed N X → Action and Reaction only, including the older Boon record.
// Preserve the editor's published release and its revision hash.
function skillRules<T extends { id: string }>(tag: T) {
  return tag.id === 'boon.delayed-n-x' ? { ...tag, functions: ['Action', 'Reaction'] } : tag
}

export const publishedCore = {
  manifest: { ...officialCharges.manifest, ...releasePin, sections },
  tagFiles: Object.fromEntries(Object.entries(baselineTagFiles).map(([file, records]) => [file, [
    ...records.filter(tag => editedTags[tag.id] !== null).map(tag => editedTags[tag.id]?.definition ?? tag),
    ...Object.values(editedTags).filter(tag => tag !== null).filter(tag => tag.file === file && !records.some(r => r.id === tag.definition.id)).map(tag => tag.definition),
  ].map(skillRules)])),
}
const guidance = conditionChapter && chapterSections(conditionChapter)[0]?.paragraphs.filter(p => p !== '---').map(p => catalogParagraph(p).replace(/^• /, ''))
export { baselineConditions as conditions }
export const publishedConditions = {
  ...baselineConditions, ...releasePin, rules: guidance ?? [],
  conditions: [...baselineConditions.conditions.filter(c => editedConditions[c.id] !== null).map(c => editedConditions[c.id] ?? c),
    ...Object.values(editedConditions).filter(c => c !== null).filter(c => !baselineConditions.conditions.some(old => old.id === c.id))],
}
