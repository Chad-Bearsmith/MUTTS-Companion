import { comparePublications } from '../../packages/data/changelog.ts';
export { reviewChange } from '../../packages/data/rule-change-summary.ts';
export { noteKey } from '../../packages/data/changelog.ts';

function snapshot(draft, catalog) {
  function effective(group) {
    return Object.fromEntries(Object.entries({ ...catalog[group], ...draft[group] })
      .filter(([,entry]) => entry).map(([id,entry]) => [id, entry.definition ?? entry]));
  }
  return { chapters: draft.chapters, tags: effective('tags'), conditions: effective('conditions') };
}
export function draftChanges(previous, draft, catalog) {
  return comparePublications(snapshot(previous, catalog), snapshot(draft, catalog));
}
