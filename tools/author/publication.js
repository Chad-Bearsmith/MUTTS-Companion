import { github, repository } from './github.js';
import { baselineTagFiles } from '../../packages/data/index.ts';
import baseConditions from '../../packages/data/conditions/reference.json';
import { isReferenceTag, referenceCategories } from '../../packages/core/src/library/reference.ts';
import { conditionKinds, isConditionDefinition } from '../../packages/core/src/library/condition-reference.ts';

const path = '/repos/' + repository + '/contents/packages/data/releases/srd.json';
export const catalog = {
  tagCategories: referenceCategories, conditionKinds,
  tags: Object.fromEntries(Object.entries(baselineTagFiles).flatMap(([file, tags]) => tags.map(definition => [definition.id, { file, definition }]))),
  conditions: Object.fromEntries(baseConditions.conditions.map(condition => [condition.id, condition])),
};
function parts({ chapters, tags, conditions }) { return { chapters, tags, conditions }; }
export function validate(draft) {
  const plain = value => value && typeof value === 'object' && !Array.isArray(value);
  if (!plain(draft) || Object.keys(draft).sort().join() !== 'chapters,conditions,tags' || !Array.isArray(draft.chapters) || !draft.chapters.length || !plain(draft.tags) || !plain(draft.conditions)) throw Error('Choose a valid MUTTS rulebook draft.');
  const ids = new Set();
  const roots = new Set(draft.chapters.filter(c => c?.parent === null).map(c => c.id));
  for (const c of draft.chapters) {
    if (!plain(c) || typeof c.id !== 'string' || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(c.id) || ids.has(c.id) || !c.title?.trim() || !c.body?.trim() || (c.parent !== null && !roots.has(c.parent))) throw Error('Check each chapter title, text, and parent.');
    ids.add(c.id);
  }
  for (const [id, entry] of Object.entries(draft.tags)) {
    if (!isReferenceTag(entry?.definition, 3) || entry.definition.id !== id || !Object.hasOwn(baselineTagFiles, entry.file) ||
        (catalog.tags[id] && catalog.tags[id].file !== entry.file)) throw Error('Check the Tag definition for ' + id + '.');
  }
  for (const [id, entry] of Object.entries(draft.conditions)) {
    if (!isConditionDefinition(entry) || entry.id !== id) throw Error('Check the condition definition for ' + id + '.');
  }
}
export function migrateCharges(source, old, published) {
  const draft = structuredClone(source);
  if (!old || Object.keys(old).every(key => old[key] === published?.[key])) return draft;
  const entry = structuredClone(catalog.tags['restriction.charges']);
  entry.definition.label = old.label;
  entry.definition.ruleText = old.rule;
  entry.definition.cost.expression = '-((11-N)×' + old.rate + ')';
  Object.assign(entry.definition.parameters[0], { minimum: old.min, maximum: old.max });
  draft.tags[entry.definition.id] = entry;
  const chapter = draft.chapters.find(c => c.id === 'skill-tags');
  if (chapter && published?.intro) chapter.body = chapter.body.replace(published.intro, () => old.intro);
  return draft;
}
export async function openRelease(token) {
  const file = await github(path + '?ref=main', token);
  const book = JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(file.content), c => c.charCodeAt(0))));
  if (book.schemaVersion !== 1 || !Number.isSafeInteger(book.edition)) throw Error('Unsupported SRD release.');
  const draft = parts(book);
  validate(draft);
  return { sha: file.sha, edition: book.edition, rulesRevision: book.rulesRevision,
    previousRulesRevisions: book.previousRulesRevisions ?? [], draft };
}
export async function commitRelease(token, state) {
  const current = await openRelease(token);
  validate(state.draft);
  const text = JSON.stringify(state.draft);
  if (JSON.stringify(current.draft) === text) return current;
  if (current.sha !== state.sha) throw Error('The repository changed. Export your draft and review the latest publication before publishing.');
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  const edition = current.edition + 1;
  const book = { schemaVersion: 1, edition, rulesRevision: 'sha256:' + Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join(''), ...state.draft };
  book.previousRulesRevisions = [...new Set([...current.previousRulesRevisions, current.rulesRevision].filter(Boolean))];
  book.automationReviewed = book.rulesRevision;
  const bytes = new TextEncoder().encode(JSON.stringify(book, null, 2) + '\n');
  if (bytes.length > 950000) throw Error('This release exceeds the GitHub Contents API reading limit.');
  const content = btoa(Array.from(bytes, b => String.fromCharCode(b)).join(''));
  const result = await github(path, token, { method: 'PUT', body: JSON.stringify({ branch: 'main', sha: current.sha, message: 'Publish MUTTS rulebook revision ' + edition, content }) });
  return { sha: result.content.sha, edition, rulesRevision: book.rulesRevision,
    previousRulesRevisions: book.previousRulesRevisions, draft: state.draft };
}
