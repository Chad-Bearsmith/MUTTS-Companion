# MUTTS development roadmap

The Companion remains an independently usable, offline-first PWA. The planned FoundryVTT game system shares the MUTTS rules code and official catalog with the Companion. The owner approved the package boundaries and the Phase 1 baseline at Companion build `[v.39]` (commit `4c7122c`). Each subsequent milestone is reviewed separately. Companion fixes, playtests and feature releases can continue between migration changes.

## Companion progress at the migration baseline

| Area | Implemented | Remaining work |
|---|---|---|
| Local sheets and table play | IndexedDB libraries and folders, characters, enemies, Independent subordinate sheets, separate build and play state, AP, damage, explicit Defeated, Improvement marks, effects, counters and JSON backup/restore. | Playtest simple and complex sheets on a physical phone, including installation, airplane mode, restart and restore into a fresh profile. Record the device and browser. |
| Reference and guided builds | Searchable offline library of 220 Tags, 25 Banes and 18 Boons. Exact pack pins, readable Tag snapshots, custom packs and layout editing, build budgets, advisory checks and cost breakdowns. | Review remaining cost and validation coverage with the owner. Retain manual entry and table approval for unresolved cases. |
| Selective automation | Skill Totals, thresholds, supported modifiers, static sources, Charges/Uses counters and scene/session cleanup have implementations and regression coverage. | Extend arithmetic in individually approved, source-tested increments. Optional dice entry, progression, training and learning remain separate tasks. |
| Companion enhancements | Sheet and pack authoring already have usable editors. | Prioritize accessibility refinements, printable summaries and Skill Cards, reusable Skill libraries or additional authoring features through normal Companion review. |

Use the [specification](SPECIFICATION.md), [architecture](ARCHITECTURE.md) and [Tag Library contract](TAG_LIBRARY.md) for details. Open designer questions include draft placeholders (R01), overlapping restriction credit (R23) and tied effect priority (R24). Confirmed rulings and open questions are recorded in the [decision log](RULES_REVIEW.md#designer-decision-log).

## Phase 1 — capture the existing Companion

The fixed JSON files in [tests/fixtures/backups](../tests/fixtures/backups) are migration inputs. The original schema 1 writer at `c1c1466` produced the simple export. The schema 18 writer at `4c7122c` produced a character with an embedded custom layout pack and field value, a linked official Tag on a subordinate Skill, Independent play state, and distinct Static and temporary effects with the same condition ID. These records exercise storage semantics, independent of any ruling on using the sample character in play.

Run `npm ci` on Node 24, then `npm run lint`, `npm run typecheck`, `npm test`, `npm run build` and `npm run test:browser`. The backup checks read the fixed files, and the browser suite exercises offline restore, an IndexedDB upgrade, phone-width layouts, and the Pages service-worker update with an unsaved draft. A physical-device playtest remains open. [Playtest steps](README.md#tabletop-playtest)

At the unmodified migration base, lint, typecheck and the production build passed, along with 57 unit tests and 33 browser tests on Linux using Node 24 and Chromium 156. These counts identify the original baseline. The fixture checks added in this phase extend that suite.

## Phase 2 — move the Companion to an npm workspace

Move the working PWA to `apps/companion/` in a mechanical change. Preserve the root npm entry points, existing lockfile workflow and public Companion build labels. Adjust Vite's README and asset lookups, the browser tests' working paths and the Pages artifact directory. Put Companion-specific development instructions alongside the app and keep shared instructions in the root AGENTS.md.

Accept the move after upgrading a profile seeded with the pre-move build at the case-sensitive `/MUTTS-Companion/` path. Verify bookmarks, manifest identity/start URL/scope, `sw.js` scope, cache update, an open draft, saved library, packs and offline reopen. Retain the IndexedDB database `mutts-companion`, version 3 and existing stores for this move. Publish the Companion artifact to the [existing Pages site](https://chad-bearsmith.github.io/MUTTS-Companion/).

## Phase 3 — extract common data and mechanics

Move official Tag and condition records to `packages/data/`. Preserve IDs, content versions, rules revisions, contexts, attribution and source-text tests. Replace the Vite-specific Tag glob with a portable manifest-indexed export. Each app bundles its own copy at build time.

Extract portable models, validators, pack resolution, character exchange and proven calculations into `packages/core/` in small batches. Keep React, DOM, storage, Foundry globals, Node I/O and bundler APIs in their adapters. Separate the JSON codec from file handling. Extract calculations from UI callbacks and automatic-play orchestration only as their inputs, overrides and existing behavior are covered. Switch the Companion to each batch immediately and compare against the baseline.

## Phase 4 — Foundry installation and character exchange

Select a supported Foundry major version. Create `apps/foundry/` with its own instructions, system manifest, Actor and Item sheets, Skill/Flaw editing, and shared BP and Skill Total displays. Map native document IDs to stable MUTTS IDs. Preview imports, preserve exact dependencies and custom data, and verify Companion → Foundry → Companion against the fixed complex backup.

Accept the first system build after clean-world installation and a lossless character round trip. Build each app with its shared dependencies from a clean checkout. Each app owns its release version and artifact. Foundry distribution uses a stable manifest URL and a versioned installable ZIP. Settle public distribution and code licensing with the owner before publication.

## Phase 5 — Foundry assisted play

Add shared Tag modifiers and penalties, Bane/Boon management through Active Effects, then supported Magnitude calculation, stacking and reduction. Preserve each source and Static baseline. Add resource buttons and interactive chat cards for a user-selected recipient and change. Test permissions and repeated clicks. Players and GMs determine target legality, reactions, Skill eligibility, combat resolution and subsequent actions. Keep these decisions at the table.

Both apps run their relevant checks when shared packages change. Each app releases on its own schedule. For an ambiguous mechanic, record the question and source, keep a manual path, and continue unrelated work.
