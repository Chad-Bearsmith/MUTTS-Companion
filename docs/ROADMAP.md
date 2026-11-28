# Development roadmap (proposed)

Keep every phase small enough for the owner to review and playtest. Do not begin subsequent phases automatically. Establish offline/persistence architecture early; do not retrofit it at the end.

## Phase 0 — architecture and decisions

- Review rules and proposed spec; produce ARCHITECTURE.md and a small MVP task breakdown.
- Propose versioned TypeScript schema, entity/skill relationships, storage design, Tag model, screen flow and test strategy.
- Design the library schema and folder layout described in TAG_LIBRARY.md: stable IDs, nested variables, safe cost rules, capability status, pack dependency/version resolution, offline storage, export and migration. Propose example records and fixtures for owner review before populating production data.
- Record ambiguities in RULES_REVIEW.md; separate blockers from work that can proceed manually.
- Exit: owner approves architecture, scope and first implementation milestone. No app code required yet.

## Phase 1 — app shell, local data and basic sheet

- Scaffold approved stack, dev/build/test scripts, lint/typecheck and basic CI checks; include PWA manifest and service-worker foundation.
- Implement versioned local persistence, pack identity/version references, manual/custom entry and JSON import/export; create/edit/reopen multiple characters.
- Implement Universal Skills, variable Skill/Flaw lists with manual values, variable Tag instances, descriptions and Independent subordinate sheets. No automation claims.
- Exit: saved characters round-trip, malformed imports fail safely, simple and complex examples display on phone widths; tests/build pass.

## Phase 2 — table-ready manual play

- Fast AP/Damage Value inputs, explicit Defeated, Improvement marks, effect lists with separate instances and Static baselines, manual Skill trackers, Independent entity state, optional Wealth/notes.
- Finish installability and offline behavior, backup UX and migration tests; check real-device behavior if devices available. Use physical dice.
- Exit: players can complete a session and end-of-session marking offline, reopen after browser restart, and restore a backup. Playtest a simple and a complex character. This is the MVP release candidate, pending owner approval.

## Phase 3 — guided character building and reference

- Curate the complete core Tag and condition catalogs from RULES.md in reviewed category batches, including Flaw and Reward contexts. Implement approved schemas, safe pack validation/import/export, parameter editors and read-only searchable System Mode. Keep custom Tags possible. Track coverage and unsupported behavior explicitly; no invented entries for unfinished rules.
- Implement confirmed cost rules, BP accounting, passive remainder BP, Flaw costs, canonical formatting and validation with GM-approval exceptions. Add creation-package support only for specified packages.
- Exit: catalog inventory reconciled against source sections, pack references and parameter validation tested, version-pinned character export/import round-trips, published examples and edge cases covered; unresolved entries remain manual and clearly marked. Owner reviews the rule catalog and validation.

## Phase 4 — selective automation

- Optional physical-roll entry/digital D100, swapped digits, Critical detection, Degrees of Success/Failure; add confirmed modifiers and Final Degrees of Success only in small verified batches.
- Implement safe derived thresholds, state updates, Tag-driven trackers, effect lifecycle, Improvement/Upgrade, training and learning as individually approved tasks. Never assume all effects are stackable or that all rules should be automatic.
- Exit: automation matches source tests; manual mode still works, effects and state changes are inspectable, and no unresolved rule is silently enforced.

## Phase 5 — optional enhancements

Printable character summaries and Skill Cards, reusable Skill libraries, full System Mode Tag Library Editor, creation-package authoring, accessibility refinements. Editor must support local draft/custom packs, safe preview and validation, explicit migrations and export for repository review, without writing to GitHub directly. Consider deployment, user documentation and licensing before publishing. No Foundry integration or account/sync work unless separately requested.

## Definition of done for each implementation task

Acceptance criteria met; code reviewed; relevant unit and UI tests plus typecheck/build run; documentation and migrations updated as needed; known failures, unsupported rules and manual fallbacks reported. Owner decides whether to merge and advance.
