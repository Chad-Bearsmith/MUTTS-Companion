import { comparePublications } from '../../packages/data/changelog.ts';
export { reviewChange } from '../../packages/data/rule-change-summary.ts';
export { noteKey } from '../../packages/data/changelog.ts';

// Preview the published wording so an author's change notes keep the same key.
export const straight = value => JSON.parse(JSON.stringify(value, (_, text) => typeof text === 'string'
    ? text.replace(/[‘’]/g, "'").replace(/[“”]/g, '"') : text));

function snapshot(draft, catalog) {
  function effective(group) {
    return Object.fromEntries(Object.entries({ ...catalog[group], ...draft[group] })
      .filter(([,entry]) => entry).map(([id,entry]) => [id, entry.definition ?? entry]));
  }
  return { chapters: draft.chapters, tags: effective('tags'), conditions: effective('conditions') };
}
export function draftChanges(previous, draft, catalog) {
  return comparePublications(snapshot(previous, catalog), straight(snapshot(draft, catalog)));
}
