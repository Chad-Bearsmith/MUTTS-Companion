# MUTTS Companion architecture

**Companion architecture.** The [repository roadmap](ROADMAP.md) defines the shared package boundaries and migration milestones for Companion and FoundryVTT. MUTTS Companion is a standalone, setting-agnostic PWA for one player managing multiple local characters on one device at an in-person table. The MVP covers a manual character sheet, session bookkeeping and backup/restore. Physical dice and table adjudication are sufficient for the entire MVP. [Specification](SPECIFICATION.md) · [Roadmap](ROADMAP.md)

## Rules the application must represent

| Rule-derived requirement | Source |
| --- | --- |
| Everything a character uses is represented by Skills. Health and Stamina are the only Universal Skills. Each has only the Universal Tag. Skill Totals have no rules cap. Keep spent Build Points, Skill Total, Static Magnitude and Flaw Points distinct. Passive Skills spend BP on Static Magnitude at 5:1 and retain unspent remainder for Improvement. | [Skill Rules](RULES.md#skill-rules) · [Improving & Upgrading a Passive Skill](RULES.md#improving--upgrading-a-passive-skill) |
| A Skill has one Function Tag. Canonical labels order the other Tags by function and category. Signed individual Tag costs contribute to the net cost, which can fall below zero with explicit GM approval. Flaws have their own Function Tag, Flaw Points, Flaw Tags, one Bane Tag and Static Magnitude, including stated minimum exceptions. | [Creating Passive Skills and label order](RULES.md#creating-passive-skills) · [Skill Tags](RULES.md#skill-tags) · [Creating Flaws](RULES.md#creating-flaws) · [Flaw Tags](RULES.md#flaw-tags) |
| An Independent Skill's Skill Total serves as its Health. The subordinate entity owns Skills, Flaws, Damage Value and effects. It ordinarily spends its parent's AP on the parent's turn. Autonomous grants a separate pool, and Self-Directed restricts which pool it may spend. | [Independent Skills](RULES.md#independent-skills) · [Independent Tags](RULES.md#independent-tags) |
| Defeat Threshold is Health Skill Total × 3 with applicable modifiers and penalties. AP Threshold is Stamina Skill Total ÷ 10, rounded up, with applicable modifiers and penalties. AP Threshold limits retention at end of turn. Defeated has its own recovery conditions and can persist when Damage Value is below the threshold. | [Always Round Up](RULES.md#always-round-up) · [Action Point Threshold](RULES.md#action-point-threshold) · [Damage & Defeat](RULES.md#damage--defeat) · [Designer rulings R03, R09, R14](RULES_REVIEW.md#designer-decision-log) |
| Static and non-Static sources and their current Magnitudes matter independently. Reset rules vary by source and effect. Improvement is marked and resolved at most once per Skill per session, with exceptions such as a Passive Skill requiring Training to be marked. | [Passive Skills](RULES.md#passive-skills) · [Flaw Rules](RULES.md#flaw-rules) · [Banes & Boons](RULES.md#banes--boons) · [Going Without Rest](RULES.md#going-without-rest) · [Skill Improvement](RULES.md#skill-improvement) · [Training a Skill](RULES.md#training-a-skill) |

## Recommended technical architecture

Use React, strict TypeScript and Vite, with plain CSS, browser-native IndexedDB, a web app manifest and a small service worker. Start with React state for the open screen and a typed repository for persistent reads and writes. Static HTTPS hosting is sufficient when hosting is separately approved. There is no server, account, external runtime API, analytics, sync or required connection during play. Use an active Node LTS and a lockfile when implementation starts. Defer wrappers, PWA plugins and browser test dependencies until a milestone demonstrates a need. [Specification](SPECIFICATION.md#proposed-implementation)

UI components call application operations such as save build, adjust tracker and restore backup. Domain types and pure formatting, rule and validation functions are independent of the UI, IndexedDB and service worker. The persistence adapter handles transactions and revisions. Add narrowly scoped rule functions with source citations and tests as each mechanic is approved. Structural validation covers file shape, value types and references. A manual character remains labeled as manually entered even after it passes structural validation.

Repository layout at Companion build `[v.41]`. Both shared packages expose ES modules through npm workspaces. An app bundles the shared code and official data in its own distribution.

```text
apps/companion/
  src/app/               React screens, controls and application workflows
  src/domain/            Companion library organization
  src/library/           Catalog wiring, pack migrations and automatic-play orchestration
  src/storage/           IndexedDB persistence and restore transactions
  src/service-worker.js  App shell cache and update lifecycle
  public/                Manifest and local icons
  config/                Build and browser test configuration
  tests/                 Unit tests, browser checks and backup fixtures
  examples/              Sample custom packs
packages/core/
  src/domain/            Build, play, layout and exchange models and validators
  src/library/           Costs, budgets, totals, modifiers, trackers and pack resolution
  tests/                 Source examples and mechanics regression tests
packages/data/
  index.ts               Bundled catalog entry point
  manifest.json          Core catalog identity and file index
  tags/                  Tag definitions by category and context
  conditions/            Bane and Boon definitions
```

Consumers import shared functions by package subpath. For example, both applications can construct the same in-memory Tag reference without filesystem or platform access.

```ts
import { manifest, tagFiles } from '@mutts/data'
import { loadReferencePack } from '@mutts/core/library/reference'

const reference = loadReferencePack(manifest, tagFiles)
```

The exchange entry points are `createBackup` and `parseBackup` in `@mutts/core/domain/backup`. Browser file size checks, UTF-8 decoding and download handling belong to the Companion. Its play adapter chooses when to synchronize sources and counters. A Foundry adapter can call the calculation functions with decisions supplied by its user.

## Character and session model

Use generated stable IDs within each character aggregate, with names editable. Keep one build record and one play-state record per character in IndexedDB. Save edits that span both stores in one transaction. Lists hold arbitrary numbers of Skills, Flaws, Tags, trackers and effects. Represent the character as root and give each Independent Skill a child entity keyed by the enclosing Skill ID. Ownership follows the child entity even when the app displays both together.

| Record | Proposed persisted data |
| --- | --- |
| Character build | ID, name, description and notes, rules revision, exact pack locks, optional creation package reference, root entity and its subordinate entities. Health and Stamina are Skill records with stable roles on the root. A child refers back to its enclosing Skill for Health and gets no Stamina record by default. |
| Skill | ID, owner entity, name, Function, ordered Tag instances, description, BP and an explicit value variant for Skill Total or Passive Static Magnitude and remainder BP. Track the creation-time Independent Flaw allowance separately if the table records it, since later BP changes do not increase it. |
| Flaw | ID, owner entity, name, description, Flaw Points, Flaw Tags, one Bane Tag and base Static Magnitude. The Build editor can retain an incomplete draft while a Bane has yet to be selected. |
| Tag instance | Stable instance ID with either an exact definition reference and typed bindings or literal manual text with optional category, named variable values and notes. Retain player-supplied names and bindings. Known entries sort by the source order within their Function, with stable ordering within categories. Uncategorized entries retain their entered order and wording. |
| Play state | Active session marker and current values keyed by entity ID. The root has current AP, and a child with Autonomous may have a manually managed AP pool. Each entity has Damage Value, an explicit Defeated state, effects and trackers. Optional Wealth and notes persist across sessions. A Skill's Improvement marker records pending or resolved status for the current session so resolving it stays distinct from clearing it. Starting a new session is explicit and previews any pending marks. |
| Effect instance | Stable ID, receiving entity, Bane/Boon kind, definition reference or manual name and bindings, source reference or source label, and active status. A discriminated Static record has a baseline and current Magnitude. A non-Static record has a current Magnitude. Keep distinct Static sources and any separately tracked applications identifiable. When a baseline comes from a linked build record, derive it there and preserve the mutable current value independently. |
| Tracker | Stable ID, owning entity and optional Skill and Tag instance IDs, label, kind (counter, toggle or pending item), current value and reset scope (turn, round, combat/scene, session, persistent or manual). Keep reset scope as information for the player in the MVP. |

Where the app can calculate a base display directly, derive it from the stored build value. Label base thresholds and player-entered effective thresholds explicitly, and leave an unentered value blank. Store manual effective values as overrides with optional notes. The manual controls permit AP above the threshold and preserve Damage Value and Defeated when a threshold changes. The table applies any required limit, AP loss or recovery. Display the relevant rule reminder and preserve the entered values. When an edit removes a Skill, Tag or entity with live state, preview the affected state before saving. Preserve usable labels for historical source references.

## Phone screen flow and mode boundaries

1. **Character library → Play.** Show recent characters and a short identifying summary. Provide Create and Import, with duplicate, export, rename and delete under character actions. Create opens Build for name and Universal Skills. An existing character opens directly in Play.
2. **Play → Skill detail or Independent sheet.** Keep Health, Stamina, Damage Value and Threshold, AP and Threshold, and Defeated visible in the summary. Put large AP and damage controls within thumb reach, including tap-to-enter a value. Group collapsible Skill cards by Function, with search and relevant counters only. Provide Effects and Improvement one tap from the summary, with Flaws, optional Wealth and notes close by. An Independent sheet shows its own Health, damage, effects, Skills and Flaws, plus a labeled view of parent AP and its Autonomous pool when relevant. Back returns to the previous scroll position and open group.
3. **Play → Build → Play.** Build edits names, descriptions, BP, totals, Passive remainder, Flaw Points, ordered Tags and Independent builds. A manual progression edit can update the BP and recorded total or Magnitude and resolve the pending Improvement mark together. Save or discard the draft before leaving. Play handles quick state changes with immediate local persistence.
4. **Character library → System.** A secondary menu leads to read-only reference and pack tools as those capabilities arrive. For the MVP, provide the bundled rules reference from Help and backup/restore from the character library. Phase 3 adds offline search, context filters, parameter and capability descriptions, pack installation and per-character selection. Phase 5 adds local draft/clone editing and export for owner review. Official definitions remain repository-controlled and read-only in the app. [Tag Library](TAG_LIBRARY.md#6-system-mode-and-authoring-workflow)

Use Play and Build controls inside the character view, with System outside the primary play path. Verify readable contrast, text labels for state, keyboard and screen-reader operation, and no horizontal scrolling at narrow phone widths. Real-device playtests should include both a short sheet and one with many Tags and Independent Skills. [Specification](SPECIFICATION.md#nonfunctional-requirements)

## Offline storage and backup

- **App assets.** Cache the versioned app shell, fonts/icons if used, rules reference and available official pack files after a successful first online load. Show offline readiness after the complete cache is available. Use a versioned build and keep the active version usable while its successor caches. Prompt for reload at a safe point after pending edits save. Failed downloads leave the prior version usable. Deep links must work from the cached shell. Installation is optional and follows browser support.
- **Player records.** Use IndexedDB stores for builds, play state, installed immutable pack versions and app metadata. Store opening/UX preferences separately from character rules. Acknowledge saves after transaction completion, and report failures with the draft still available to retry. Use a record revision checked in the write transaction so a second tab cannot silently overwrite a newer edit. Request persistent storage when supported. Explain that clearing site data, browser eviction, origin changes or device loss can remove the local copy.
- **Backup envelope.** Export versioned UTF-8 JSON for one character or the full library. Include the format identifier, export schema version, exported-at timestamp, each build and its play state, and exact rules/pack references and transitive pack payloads when used. Include custom definitions, nested bindings, pending Improvement and current values. Use a consistent read transaction so build and play state match. The downloaded file supplies the portable backup.
- **Restore.** Validate size, supported format/schema, shape, references, pack dependencies and identity conflicts before writing. Preview characters, packs and collisions. Default to importing a copy for an existing character ID and remap any references to its identity. Replacement requires an explicit selection and a chance to export the prior record. Commit referenced packs, builds and play state together, or leave the library as it was. Reject duplicate IDs inside a file and incompatible pack collisions. Keep source labels for external entities when restoring a single character. Older supported formats migrate on a staged copy; an unsupported future export produces a clear error.
- **Storage upgrades.** Storage and export schema versions are separate from content versions. Prefer additive migrations and validate transformations before committing. Keep a recoverable pre-migration copy for any rewrite and support export before applying a destructive format upgrade. Failures abort the transaction and surface a recovery path. A client that cannot read a newer storage format should stop writing. Exercise an interrupted update and storage failure as well as the normal airplane-mode path.

## Rules and library representation

Definitions describe system content, configured instances bind parameters, and play state records current values. For example, a Charges definition provides a template and reset description, a Skill contains a concrete `[5 Charges]` instance, and a tracker stores its current count. A Bane or Boon Tag applying an effect is separate from the ongoing condition description. Use the rule source and its qualifiers for any eventual automation. [Tag Variables](RULES.md#tag-variables) · [Banes & Boons](RULES.md#banes--boons) · [Tag Library](TAG_LIBRARY.md)

### Proposed schema

| Record | Fields and semantics |
| --- | --- |
| Pack manifest | `packId` (namespace), `displayName`, `kind` (core/campaign/custom), integer `schemaVersion`, immutable `contentVersion`, applicable `rulesRevision`, source and attribution/license, exact dependencies `[{packId, contentVersion}]`, and a relative file index. Pack source JSON can be split by category and bundled into a portable manifest-plus-records payload. |
| Definition identity and source | `id` unique within the pack, `kind` (Tag, condition or creation package), source section path, stable heading anchor and exact wording. Mark editorial notes separately. The identity of a referenced definition includes the exact pack ID and version. |
| Tag definition | Category, contexts (ordinary Skill, Flaw, Reward, as applicable), allowed functions where the rules specify, canonical label template, parameter schema, signed cost and unit, confirmed requirements/incompatibilities and optional display/tracker hints. Use separate IDs where the same name has distinct meaning, cost or constraints. Flaw Function and Flaw-only Banes have their own contexts. Unpriced inherent Function Tags use a distinct cost variant. |
| Condition definition | Bane/Boon kind, name/template, parameter schema, exact ongoing effect wording and source. Where a Tag has a known link, declare the condition reference and approved parameter mapping. A named custom condition can retain its literal name with a local identity for explicit references. |
| Creation package definition | Source and text, named BP budget buckets with stated eligibility, limits and optional starting Wealth restrictions. Phase 3 curates only defined packages. Keep allocation/validation manual where the text leaves decisions open. |
| Parameter schema and bindings | Typed integer, literal text, stable Skill/entity reference, nested Tag selection, condition selection or a documented union. A nested Tag selection contains its own exact reference and bindings. Keep an explicit `unspecified` binding for nested N only where permitted. Keep unresolved manual references as original text. Distinguish parameters bound at build time from values chosen at use time, such as a compulsion. |
| Cost and capabilities | Cost uses a signed fixed amount, a closed identifier for a tested app calculation with its source formula, an inherent/unpriced marker, or source text for manual evaluation. Track description, cost, validation, tracker and execution independently as `supported`, `manual` or `notApplicable`. Reference wording, capability declarations and tracker hints are data. The app determines what it actually supports. |

Use allowlisted pure calculation functions when cost support is approved. The app owns contextual operations such as the Trigger cost cap, first/additional Damage Tags, Stunting, nested cost exceptions and exceptions to the net-cost floor. Formula strings and imported handler names stay inert. Unknown calculations remain manual. Validate category/function constraints where sourced, and label partial checks. Structural import checks reject cyclic dependencies and malformed or excessive nesting. In Phase 3, review catalog entries by category using a source-to-ID inventory and report coverage separately from automation status. [Skill Tags](RULES.md#skill-tags) · [Tag Library](TAG_LIBRARY.md#3-calculation-and-execution-boundaries)

### Representative records for review

These excerpts illustrate fields and IDs. The capability values describe a proposed reference release, where costs, validation, trackers and execution can remain manual. The example manifest and IDs are for schema review.

```json
{
  "packId": "mutts.core",
  "displayName": "MUTTS Core",
  "kind": "core",
  "schemaVersion": 1,
  "contentVersion": "0.1.0",
  "rulesRevision": "example-rules-revision",
  "source": {"path": "docs/RULES.md", "attribution": "MUTTS", "license": "CC-BY-NC-SA-4.0"},
  "dependencies": [],
  "files": ["tags/effect.json", "tags/restriction.json"]
}
```

```json
[
  {
    "id": "effect.attack",
    "kind": "tag",
    "category": "Effect",
    "contexts": ["skill", "reward"],
    "allowedFunctions": ["Action", "Reaction"],
    "label": "Attack",
    "parameters": {},
    "cost": {"kind": "fixed", "unit": "BP", "amount": 5},
    "requirements": {"anyTagCategory": ["Damage", "Bane"]},
    "source": {"section": ["Skill Tags", "Effect Tags"], "anchor": "effect-tags"},
    "ruleText": "This Skill is used to Attack a target. [Attack] Skills must include at least one Damage or Bane Tag.",
    "support": {"description": "supported", "cost": "manual", "validation": "manual", "tracker": "notApplicable", "execution": "manual"}
  },
  {
    "id": "restriction.charges",
    "kind": "tag",
    "category": "Restriction",
    "contexts": ["skill", "reward"],
    "label": "{N} Charges",
    "parameters": {"N": {"type": "integer", "minimum": 1, "maximum": 10}},
    "cost": {"kind": "calculation", "unit": "BP", "key": "charges", "sourceFormula": "-((11-N)×5)"},
    "trackerHint": {"kind": "counter", "limitParameter": "N", "scope": "combatOrScene"},
    "source": {"section": ["Skill Tags", "Restriction Tags"], "anchor": "restriction-tags"},
    "ruleText": "A Skill with this Tag can only be used N time(s) per combat (or scene).",
    "support": {"description": "supported", "cost": "manual", "validation": "manual", "tracker": "manual", "execution": "manual"}
  }
]
```

| Additional definition excerpt | Example binding and what it demonstrates | Rule source |
| --- | --- | --- |
| `trigger.on-tag` · `On {X}` · 5 BP · `X: tagSelection(Damage, Bane, Boon, Unique, Restriction)` | `X` selects `restriction.use-boon` with `N: unspecified` and `X: condition.boon.boost`. The label is `[On Use N Boost]`. The exact records survive round-trip, and matching is a separate rule operation. | [Tag Variables](RULES.md#tag-variables) · [Trigger Tags](RULES.md#trigger-tags) |
| `restriction.use-boon` · `Use {N} {X}` · formula `-((N×5)+10)` BP · `N: integer`, `X: conditionSelection(Boon)` | As a standalone Tag `N=5` and `X=condition.boon.boost` give `[Use 5 Boost]`. The condition record describes Boost's Skill Total modifier. The Tag describes the use requirement and how it spends Magnitude after resolution. | [Restriction Tags](RULES.md#restriction-tags) · [Boons](RULES.md#boons) |
| `restriction.if-condition` and `flaw.if-condition` · `If {X}` · −10 BP and −25 Flaw Points respectively | Same rendered label with the same condition binding, separate definition IDs, contexts, wording and point units. The Flaw row concerns when the Flaw is active. | [Skill Restriction Tags](RULES.md#restriction-tags) · [Flaw Tags](RULES.md#flaw-tags) |
| `damage.fire` · `Fire` · contextual BP cost | The typed cost key points to 10 BP for the first Damage Tag, 5 for additional Damage Tags and 10 when Stunted. No owner-specific calculation can be embedded in a pack. | [Damage Tags](RULES.md#damage-tags) |
| `boon.named` · `{Z} Boon` · 5 BP · `Z: literalText` | `Z="Focus"` gives `[Focus Boon]`. The player's named Boon can be tracked and referenced by other configured Tags. Its use is adjudicated at the table in the MVP. | [Boon Tags](RULES.md#boon-tags) · [Boons, Z](RULES.md#boons) |
| `reward.restriction.uses` · `{N} Uses` · formula `-((11-N)×25)` BP | `N=5` has a persistent remaining counter. Reward context and the GM approval exception accompany the definition. Access after depletion is recorded by the player in the MVP. | [Wealth & Rewards, Restriction Tags](RULES.md#restriction-tags-1) |

A configured Tag instance and a tracker can be linked by ID while keeping their values independent. The signed Tag cost for `N=5` is −30 BP before Skill-level cost rules. [Restriction Tags](RULES.md#restriction-tags)

```json
{
  "tagInstance": {
    "id": "tag-1",
    "definition": {"packId": "mutts.core", "contentVersion": "0.1.0", "definitionId": "restriction.charges"},
    "bindings": {"N": 5}
  },
  "playTracker": {
    "id": "tracker-1",
    "entityId": "entity-1",
    "skillId": "skill-1",
    "tagInstanceId": "tag-1",
    "label": "Charges remaining",
    "kind": "counter",
    "value": 2,
    "resetScope": "combatOrScene"
  }
}
```

## Pack versions and migration

1. **Publish immutable versions.** Use semver-shaped content versions and exact dependency pins in MVP-era schemas. Track app release, IndexedDB schema, export schema, pack schema, pack content version and rules revision independently. Assign an immutable rules revision ID to the exact reviewed rules text. Repository-controlled core releases are bundled with future app builds. Phase 1 reserves the reference fields and supports manual records with an empty pack lock list.
2. **Resolve by identity offline.** Resolve only the locked pack versions and their exact dependency closure. Allow several versions to coexist for different characters. Within one character, require a single version per pack ID across the closure. Reject missing dependencies, cycles, incompatible rules revisions and competing versions with a message naming the affected reference. Campaign and custom packs are explicit additions with their own namespaces. Core edits and replacement require a separate approved workflow.
3. **Retain referenced versions.** Keep installed snapshots while characters pin them, even after app upgrades. Embed the resolved packs in portable backups. Treat same-ID/version content as idempotent only if its normalized payload matches. Reject conflicting content. Give the app its expected core versions and payload digests from repository releases so an embedded snapshot claiming official provenance can be checked offline. Unknown official payloads require a compatible app with trusted release metadata. Imported text is rendered as text. [Tag Library](TAG_LIBRARY.md#4-core-and-extension-packs)
4. **Migrate characters explicitly.** Install a new version alongside the old. Preview the candidate lock and dependency closure, changed or dropped definitions, unresolved nested references, any known cost/total changes and affected trackers/effects. Ask for mappings and user/GM decisions where consequences are unclear. Preserve a portable pre-migration backup. After confirmation, save the new locks, references and any agreed edits in one transaction, keeping stable instance IDs and preserving notes, manual overrides and current state. A failure leaves the old build and session usable. Test preview, cancellation, failure, offline restore and unchanged results for characters still pinned to the old version. [Tag Library](TAG_LIBRARY.md#5-versioning-offline-storage-and-migration)

## Manual coverage and decisions before automation

| Area | MVP table workflow | Later work or owner decision |
| --- | --- | --- |
| Build, Tags and Flaws | Enter a sheet with separate BP, totals, Static Magnitude, remainder and Flaw Points. Store Tag labels, variables and rulings. The app can format recognized categories and enforce file structure. | Resolve remaining cost and compatibility exceptions, nested matching and unstated bounds before enforcing them. Use the confirmed Charges and Uses bounds and Permanent Flaw ruling. Package budgets follow the selected package where specified. Acquisition/removal of Flaws and other unfinished sections remain table decisions. [Rules review R01, R04–R05, R13, R20, R22](RULES_REVIEW.md#designer-decision-log) |
| Dice and resolution | Roll physical dice, consult the sheet, and enter the result that changes play state. Free-form notes cover temporary modifiers, delayed events, targeting and reactions. | An optional later roll helper can implement verified basics. Use the designer’s Final DoS and result-dependent Reaction rulings as test cases before enabling that automation. [Rules review R02, R10–R12, R16–R17](RULES_REVIEW.md#designer-decision-log) |
| AP, damage and defeat | Adjust AP and Damage Value independently. Enter effective thresholds and mark Defeated or recovery when resolved at the table. | Apply the confirmed threshold and Defeated transition rulings in later automation and verify the timing of applicable Stamina modifiers. [Rules review R03, R09, R14, R21](RULES_REVIEW.md#designer-decision-log) |
| Effects and subordinate entities | Record effect sources, baselines, current values, activation and manual counters. Show parent or Autonomous AP by ownership. Record shared/inherited entries with source links when needed. | Use the confirmed Passive stacking, Independent Reset and wound-gated Flaw rulings. Confirm the remaining effect lifecycle and shared/inherited examples. [Rules review R06–R07, R15, R18, R21](RULES_REVIEW.md#designer-decision-log) |
| Progression and rewards | Mark and review Improvement, then enter resolved BP, totals and Tag changes. Keep optional Wealth, persistent Uses and downtime notes. Record transfers as table-managed edits. | Confirm cost/accounting and Training/Learning cases before guiding progression; use the confirmed GM approval rule for Reward builds and resolve transfer details before automation. [Rules review R07–R08, R19–R20](RULES_REVIEW.md#designer-decision-log) |

GM choices such as narrative outcomes, relevant Skills, meaningful limitations, setting details, optional death rules and rewards remain table decisions. The app can record a choice with notes and show the applicable rule context. [Character Creation](RULES.md#character-creation) · [Expertise Skills](RULES.md#expertise-skills) · [Death & Consequences](RULES.md#death--consequences) · [Wealth & Rewards](RULES.md#wealth--rewards)

## Small implementation tasks after approval

| Task | Reviewable acceptance check |
| --- | --- |
| **1. Phase 1 PWA shell and local character library** | Scaffold the approved stack and project checks. Create, open and rename local character records using a versioned repository and stable IDs. Cache the minimal shell. Create two named records, reload offline after first load and reopen both. |
| **2. Versioned backup and restore** | Add one-character and full-library JSON export and previewed restore with import-as-copy by default. Exercise a round trip, invalid/future input and atomic handling of collisions. Reserve exact rules/pack reference fields. |
| **3. Manual Build and read-only Play sheet** | Enter Health/Stamina, Skills by Function, arbitrary Tags with variable values, Flaws and Passive remainder, then save and reopen. Distinguish manual values, keep custom wording and show source category order where known. Add character duplication and confirmed deletion. |
| **4. Independent builds and state ownership** | Open a child sheet from an Independent Skill, add subordinate Skills and Flaws, and show Health from the enclosing Skill. Round-trip ownership and child data. Check a dense sheet on a narrow viewport. |
| **5. Phase 2 Play controls** | Persist AP, Damage Value, explicit Defeated, manual thresholds, effect instances, trackers, optional Wealth and Improvement marks. Verify AP above the threshold, separate Static sources, persistent Uses, separate Autonomous AP and a restart during a pending Improvement. |
| **6. Offline and restore acceptance pass** | Bundle the rules reference. Complete a simple and a complex physical-dice session offline, reopen after browser restart, restore the backup in a clean profile and test an app update with existing state. Check iOS Safari/home-screen and Android Chrome where available and report actual device coverage. |

For each task, run the available lint, typecheck, tests and production build. Test storage transactions and backup migrations with representative manual records. Add focused browser tests for the core offline and restore path, and use source examples and edge cases for each approved rule calculation. Keep catalog curation, guided construction, optional dice and execution in later approved phases. [Roadmap](ROADMAP.md)

## Decisions for owner approval

1. Approve the manual MVP boundary, mobile mode flow and use of labeled base and manually entered effective thresholds.
2. Approve React, strict TypeScript, Vite, native IndexedDB and a small service worker, with one-device storage and portable JSON backups.
3. Approve the character/build and play-state split, subordinate ownership and the proposed progression and tracker fields.
4. Approve definition IDs, typed parameters, separate capability statuses, exact pack pins and dependencies, retained version snapshots, import-as-copy and explicit migration. Confirm the extension policy for campaign/custom namespaces and the policy for official core replacements.
5. Use the recorded designer decisions for later automation. Resolve remaining questions before implementing the affected mechanics. [Rules review](RULES_REVIEW.md#designer-decision-log) Review catalog scope, optional dice and licensing/publication separately when those milestones are proposed.

**First implementation task recommended:** Task 1, the PWA shell and versioned local character library. Its acceptance check proves that two local characters can be created and reopened offline before the sheet and tracker work starts.
