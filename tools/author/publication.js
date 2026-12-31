import { draftChanges, noteKey, reviewChange, straight } from './change-notes.js';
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
  if (!plain(draft) || Object.keys(draft).filter(k => k !== 'changeNotes').sort().join() !== 'chapters,conditions,tags' || !Array.isArray(draft.chapters) || !draft.chapters.length || !plain(draft.tags) || !plain(draft.conditions)) throw Error('Choose a valid MUTTS rulebook draft.');
  if (draft.changeNotes !== undefined && (!plain(draft.changeNotes) || Object.entries(draft.changeNotes).some(([k,v]) =>
    !/^(chapter|tag|condition)\/[\w.-]+\/[a-z0-9]+$/.test(k) || typeof v !== 'string' || !v.trim() || v.length > 800))) throw Error('Check the Changelog summaries (800 characters each).');
  const ids = new Set();
  const roots = new Set(draft.chapters.filter(c => c?.parent === null).map(c => c.id));
  for (const c of draft.chapters) {
    if (!plain(c) || typeof c.id !== 'string' || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(c.id) || ids.has(c.id) || !c.title?.trim() || !c.body?.trim() || (c.parent !== null && !roots.has(c.parent))) throw Error('Check each chapter title, text, and parent.');
    ids.add(c.id);
  }
  for (const [id, entry] of Object.entries(draft.tags)) {
    if (entry === null && Object.hasOwn(catalog.tags, id)) continue;
    if (!isReferenceTag(entry?.definition, 3) || entry.definition.id !== id || !Object.hasOwn(baselineTagFiles, entry.file) ||
        (catalog.tags[id] && catalog.tags[id].file !== entry.file)) throw Error('Check the Tag definition for ' + id + '.');
  }
  for (const [id, entry] of Object.entries(draft.conditions)) {
    if (entry === null && Object.hasOwn(catalog.conditions, id)) continue;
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
function readRelease(file) {
  const book = JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(file.content), c => c.charCodeAt(0))));
  if (book.schemaVersion !== 1 || !Number.isSafeInteger(book.edition)) throw Error('Unsupported SRD release.');
  const draft = parts(book);
  validate(draft);
  return { sha: file.sha, edition: book.edition, rulesRevision: book.rulesRevision,
    previousRulesRevisions: book.previousRulesRevisions ?? [], draft };
}
export async function openRelease(token) {
  return readRelease(await github(path + '?ref=main', token));
}

async function rulesDigest(draft) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(draft)));
  return 'sha256:' + Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('');
}

// Compare printed wording, including numbered list markers, signs, punctuation and case.
function chapterWording(body) {
  return body.replace(/\*\*([^*]+)\*\*/g, '$1').replace(/^[ \t]*---[ \t]*$/gm, '')
    .replace(/^> /gm, '').replace(/^(?:#{1,3} |• |::(?:formula|example) )/gm, '')
    // A new paragraph can separate a closing parenthesis from the next word ("...)GM Notes").
    .replace(/\)\s+(?=\p{L})/gu, ')').replace(/\s+/g, ' ').trim();
}
// Only a published change confined to Tag availability can be merged field
// by field. Costs, rules text, parameters and additions still require review.
const availability = ['contexts', 'functions'];
function availabilityOnly(before, after) {
  if (!before?.definition || !after?.definition) return false;
  const copy = structuredClone(before);
  for (const field of availability) {
    if (Object.hasOwn(after.definition, field)) copy.definition[field] = after.definition[field];
    else delete copy.definition[field];
  }
  return JSON.stringify(copy) === JSON.stringify(after);
}
export async function hasEditorialUpdate(base, next) {
  if (next.edition !== base.edition + 1 || next.previousRulesRevisions.at(-1) !== base.rulesRevision) return false;
  if (await rulesDigest(base.draft) !== base.rulesRevision || await rulesDigest(next.draft) !== next.rulesRevision) return false;
  // Edition 47 was reviewed together with the game implementations. This
  // exception is limited to those exact two verified sets of rules.
  if (base.rulesRevision === 'sha256:663cfec08ec922bb02eccdbe2095082e4bd6c9fe4a186c9c88a3e9924e1e48b9' &&
      next.rulesRevision === 'sha256:a07983360a4b1fadea376b19a8a553ec558a85d9f5f8851f89d35afb6f117569') return true;
  // Edition 48 changes Expertise and Group rolls. Merge only unchanged chapters.
  if (base.rulesRevision === 'sha256:a07983360a4b1fadea376b19a8a553ec558a85d9f5f8851f89d35afb6f117569' &&
      next.rulesRevision === 'sha256:e544ebe3d02f7a5310fc6700516948bd2d907a84e99e53bfb5c0c9ec5511d037') return true;
  // Edition 56 updates the three Autonomous examples. Keep private chapter edits.
  if (base.rulesRevision === 'sha256:11367b7bb83b6bd5eef7318f26e0d9b2c85e7234dcd527edf1321dfd310e2735' &&
      next.rulesRevision === 'sha256:2e3aefdaa3bfc96fed2b81bd7eb9396706f33757539f93f2977922f49d2744e5') return true;
  const previous = base.draft, updated = next.draft;
  // Pull published removals and availability corrections alongside formatting updates.
  for (const key of ['tags', 'conditions']) {
    for (const id of new Set([...Object.keys(previous[key]), ...Object.keys(updated[key])])) {
      if (key === 'tags' && availabilityOnly(previous.tags[id], updated.tags[id])) continue;
      if (JSON.stringify(previous[key][id]) !== JSON.stringify(updated[key][id]) && updated[key][id] !== null) return false;
    }
  }
  if (previous.chapters.length !== updated.chapters.length) return false;
  return previous.chapters.every(({ body, ...metadata }, index) => {
    const { body: edited, ...updatedMetadata } = updated.chapters[index];
    return JSON.stringify(metadata) === JSON.stringify(updatedMetadata) && chapterWording(body) === chapterWording(edited);
  });
}
export async function editorialBase(token, sha, next) {
  if (!/^[a-f0-9]{40}$/.test(sha)) return null;
  // Use GitHub's immutable blob identified by the draft's actual base, never a branch tip.
  const blob = await github('/repos/' + repository + '/git/blobs/' + sha, token);
  if (blob.sha !== sha) return null;
  const base = readRelease(blob);
  return await hasEditorialUpdate(base, next) ? base : null;
}
export function mergeEditorialBodies(draft, previous, updated) {
  const changes = new Map(previous.chapters.flatMap((chapter, i) => chapter.body === updated.chapters[i].body ? [] :
    [[chapter.id, { before: chapter.body, after: updated.chapters[i].body }]]));
  const kept = [];
  const chapters = draft.chapters.map(chapter => {
    const change = changes.get(chapter.id);
    if (!change || chapter.body === change.after) return chapter;
    if (chapter.body === change.before) return { ...chapter, body: change.after };
    kept.push(chapter.title);
    return chapter;
  });
  const next = { ...draft, chapters };
  for (const key of ['tags', 'conditions']) {
    next[key] = { ...draft[key] };
    for (const [id, entry] of Object.entries(updated[key])) {
      if (entry && key === 'tags' && draft.tags[id] && availabilityOnly(previous.tags[id], entry)) {
        for (const field of availability) {
          const old = JSON.stringify(previous.tags[id].definition[field]);
          const saved = JSON.stringify(draft.tags[id].definition[field]);
          const published = JSON.stringify(entry.definition[field]);
          if (old === published || saved === published) continue;
          if (saved !== old) { kept.push(id); continue; }
          if (next.tags[id] === draft.tags[id]) next.tags[id] = structuredClone(draft.tags[id]);
          if (published === undefined) delete next.tags[id].definition[field];
          else next.tags[id].definition[field] = entry.definition[field];
        }
      }
      // Only the reviewed Summon release admits new Tags and changes to
      // rule text. Preserve any private replacement, deletion or addition.
      if (entry && key === 'tags' && !availabilityOnly(previous.tags[id], entry) &&
          JSON.stringify(previous.tags[id]) !== JSON.stringify(entry)) {
        const saved = JSON.stringify(draft.tags[id]);
        if (saved === JSON.stringify(previous.tags[id])) next.tags[id] = entry;
        else if (saved !== JSON.stringify(entry)) kept.push(id);
      }
      if (entry !== null || previous[key][id] === null || draft[key][id] === null) continue;
      if (JSON.stringify(draft[key][id]) === JSON.stringify(previous[key][id])) next[key][id] = null;
      else kept.push(id);
    }
  }
  return { draft: next, kept };
}
// Apply typography to prose at publication. Leave private drafts and historical releases intact.
export function publicationRules(draft) {
  const rules = straight(parts(draft));
  for (const group of ['tags', 'conditions']) {
    for (const [id, entry] of Object.entries(catalog[group])) {
      if (Object.hasOwn(rules[group], id)) continue;
      const cleaned = straight(entry);
      if (JSON.stringify(cleaned) !== JSON.stringify(entry)) rules[group][id] = cleaned;
    }
  }
  return rules;
}

export async function commitRelease(token, state) {
  const current = await openRelease(token);
  validate(state.draft);
  const rules = publicationRules(state.draft);
  const text = JSON.stringify(rules);
  if (JSON.stringify(current.draft) === text) return current;
  if (current.sha !== state.sha) throw Error('The repository changed. Export your draft and review the latest publication before publishing.');
  const edition = current.edition + 1;
  const book = { schemaVersion: 1, edition, rulesRevision: await rulesDigest(rules), ...rules };
  const changes = draftChanges(current.draft, rules, catalog)
    .map(change => reviewChange(change, state.draft.changeNotes?.[noteKey(change)]));
  book.changelog = { from: current.rulesRevision, to: book.rulesRevision, changes };
  book.previousRulesRevisions = [...new Set([...current.previousRulesRevisions, current.rulesRevision].filter(Boolean))];
  book.automationReviewed = book.rulesRevision;
  const bytes = new TextEncoder().encode(JSON.stringify(book, null, 2) + '\n');
  if (bytes.length > 950000) throw Error('This release exceeds the GitHub Contents API reading limit.');
  const content = btoa(Array.from(bytes, b => String.fromCharCode(b)).join(''));
  const result = await github(path, token, { method: 'PUT', body: JSON.stringify({ branch: 'main', sha: current.sha, message: 'Publish MUTTS rulebook revision ' + edition, content }) });
  return { sha: result.content.sha, edition, rulesRevision: book.rulesRevision,
    previousRulesRevisions: book.previousRulesRevisions, draft: rules };
}
