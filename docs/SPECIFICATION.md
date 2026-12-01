# MUTTS Companion — proposed product specification

Status: draft for owner review. All UI and architecture choices here are proposals. Rules authority: RULES.md.

## Current Build and Play workflow

- Build calculates Skill Totals and Passive Magnitudes from BP and Tag costs. Flaw Static Magnitudes use the Flaw Points left after Tag costs. A previous recorded Magnitude is shown separately when the cost needs review. Linked prices are locked until the Tag is unlinked. Use **Optional Overrides** in **Settings** for threshold overrides, general counters, and **Add Static Bane/Boon Buttons**. The Static add buttons are hidden by default and can be enabled separately for each sheet. Configure Skill counters within each Skill. Manual counters open for editing from a collapsed row. Main and Independent sheets have their own Character Art and description in Build. Art is stored on the device and included in JSON backups.
- Play shows adjusted totals before the Health and Stamina names. It uses those totals to calculate Defeat Threshold and Action Point Threshold unless overridden. Clearing a number saves zero. Use the calculated-threshold button in Build to remove an override. The Defeated checkbox is separate from its caption. Skills, Flaws, Banes, Boons, and counters display alphabetically within their groups. Banes and Boons show current Magnitudes in their titles. Build and Play use the same rules-ordered Skill and Flaw summaries. Play shows a modified Skill Total in parentheses after the base total when it differs. Wealth sits beneath the main sheet’s Damage Value and Action Points. See [Tag Library](TAG_LIBRARY.md).
- Mark Improvement directly on a Skill. **End Scene/Combat** previews temporary condition removal, Static resets, scene counters, and linked Independent Reset. Select exceptions on the individual condition. **End Session** in Build shows the unmodified target for each marked Skill, including the BP spent on Passive Magnitude plus remainder BP. Players resolve rolls at the table and enter each gain, including zero. Subordinate Skills identify their owner. Confirming saves the gains, resets Action Points for the character and its Independents, and clears session counters and Improvement marks. Cancel leaves the sheet as it was. End Scene/Combat is available on Combat and Effects. Custom sheets use the cleanup section in their authored layout. [Skill Improvement](RULES.md#skill-improvement) · [Banes & Boons](RULES.md#banes--boons)

- The library has Characters, Enemies, and installed Content Pack sheet types. Change a sheet’s type in **Build → Settings**. Enemy sheets show tier and threat, published Basic budgets, R27 pool balances, and the damage lock until combat ends after defeat. Higher-tier budgets remain manual. Custom types select Character or Enemy rules and retain their exact pack identity in backups. [Enemy Rules](RULES.md#enemy-rules)

## Goal

Enable a player to manage a MUTTS character with a phone at a physical table, including between-session progression. Make simple characters simple to use and allow complex characters to expose extra mechanics only when relevant. The player and GM retain control of narrative interpretation and adjudication.

## Scope

MVP: one device, multiple local characters, flexible character editing, quick session tracking, offline access, reliable backup and restoration. No user accounts, multiplayer synchronization, combat maps, chat, initiative service, remote GM controls, setting-specific sheets, or Foundry integration. Full automatic resolution is not required. Optional dice assistance, advanced validation and print support follow the roadmap.

## Screen concepts

### Navigation

Organize the app into Play Mode (default for an open character), Build Mode (editing and guided construction), and System Mode (reference, library/data-pack management and later authoring). These are product concepts, not necessarily three persistent navigation tabs; validate the mobile layout in Phase 0. System management must never be required for routine play.

### Character library

Create, open, rename, duplicate, delete, export and import characters. Duplicate and Delete each open a confirmation prompt. Pressing the same button again cancels the prompt. Show enough summary to distinguish characters. Provide visible backup controls and clear errors for invalid files. Avoid destructive automatic replacement.

Each library tab has nested folders. **Organize** stages drag or placement changes until **Done**. **Cancel** discards the arrangement. Folder removal can move children up a level or delete the whole subtree after confirmation. Removing a sheet from a folder puts it at the tab's top level. Library export and restore include folders and their order. Custom type layouts use a [visual editor and versioned Content Packs](SHEET_LAYOUTS.md).

### Play view (default)

Top summary: Health and Stamina Skill Totals, Damage Value / Defeat Threshold, Action Points / Action Point Threshold, Defeated state, and optionally Wealth. Thresholds must be based on the relevant effective values according to the rules, or clearly labeled base values if effects are not automated. The AP Threshold is an end-of-turn retention limit, not a cap during play. Large touch targets for AP and damage adjustments; allow numeric entry for large changes. No compulsory rolling.

Skills: expandable cards grouped by Function Tag (Action, Reaction, Passive, Independent, Expertise; Universal in summary). Show name, Skill Total or Static Magnitude, Tags in canonical order, and relevant counters; expanded view includes BP, Tag details, descriptions, Improvement marker and edit actions. Allow arbitrary list lengths, search and sensible ordering. Provide Flaws and notes without imposing genre-specific fields. On a phone, primary controls should be easy to reach with one hand.

Effects: dynamic Banes/Boons, with name, variables, separate instances and current Magnitudes, static baseline where relevant, optional source reference and activation state. Display effect descriptions. Manual add, change, reduce and remove controls for MVP. Handle Fatigue and other distinct reset rules explicitly in later automation; never blindly reset all effects.

Independent Skills: open a subordinate view for their Skills, Flaws, Damage Value and effects. Their parent Skill Total functions as Health. Allow players to adjust shared parent AP from either sheet. The Autonomous Tag shows a separate AP pool. Independent Build can override whether to show the pool. Players enter AP gained at the table. Support manual handling of shared/inherited skills and other restrictions before automation.

### Edit/build view

Add, edit, duplicate and remove Skills/Flaws without fixed slots. Choose a Function Tag; add variable-length typed Tags (or explicitly custom entries); preserve Tag variables and notes; enter BP or Flaw Points and relevant totals/magnitudes. Show the canonical label and allow a player-authored plain-language description. Provide a manual mode first; never present a manually entered total as validated. A later builder calculates cost, flags incompatible Tags, shows GM-approval exceptions and explains each adjustment. Character creation package budgets are a later aid, not a hardcoded limit on all characters.

### System Mode — Tag library and data packs

Read-only searchable catalog of Tags, Bane/Boon effects and creation packages, with exact rule text, parameters, cost information and automation support status. Official core data is maintained in GitHub and bundled offline. Allow user-created packs to be installed locally, selected for characters, and exported with their dependencies. Later provide a library editor with draft/clone, validation, preview, import/export and version comparison. It must not directly change the bundled core or require GitHub credentials. Official updates are reviewed and committed to the repository by the owner. Refer to TAG_LIBRARY.md for details, version locking and migration requirements.

### Reference and progression

Searchable Tag/effect descriptions, optional rule reference links, Improvement checklist and eventually guided Improvement/Upgrade, Training and Learning. Keep all uncertain or incomplete mechanics manual. Printable sheets and Skill Cards are later features.

## Proposed data model (conceptual, not a final schema)

- Character: ID, name, optional description and player notes, Universal Skill records, variable Skill and Flaw collections, optional Wealth, optional creation-package information; version metadata.
- Skill: ID, name, Function Tag, ordered Tag instances, BP, Skill Total or Static Magnitude as appropriate, optional description, parent entity ID where relevant. Passive remainder BP must survive edits. Independent Skill has subordinate entity data, not an extra ordinary character with Universal Skills by default.
- Flaw: ID, name, Flaw Points, Flaw Tag instances, exactly one Bane Tag, base Static Magnitude, description.
- Tag definition: stable key, category and context, canonical name/template, variable schema, cost description, rule text/reference, compatibility/requirements metadata where confirmed. A Tag instance references a definition and binds parameters such as X, Y, Z, N; custom or unresolved entries preserve literal text. Referenced Tags may themselves have variables; do not force all parameters into simple strings or invent constraints. Use deterministic typed calculation functions for complex costs, not eval.
- Entity session state: Damage Value, Defeated, AP where applicable, current effects, session-specific Improvement flags and trackers. A tracker identifies the owning Skill and reset scope; persistent uses must not reset with charges. Preserve manual changes across reload.
- Effect instance: ID, Bane/Boon kind, name or definition and bound variables, source, static/non-static, baseline/current Magnitude as applicable, active state. Do not collapse multiple static sources into one stored value; derived effective magnitude uses the appropriate rules when implemented.
- Export envelope: schema version, exact rules and pack versions plus required definition snapshots or embedded packs, export timestamp and character records including referenced custom content and state. Validate and migrate explicitly; unknown versions should fail safely without data loss.

## Tag-driven interface (later automation)

Examples: [N Charges] → per combat/scene tracker; [N Uses] → persistent counter; [N Free] → turn-reset free-use counter; [Cooldown 1/2] → round-based availability; [Activated] → toggle; [Autonomous N] → separate AP pool; [Delay] / [Delayed N] → pending effects; [No Improvement] → prevent marking where applicable. Follow the actual reset timing and exceptions in RULES.md. Initially these can be manually managed, with clear labeling. Never force automation onto custom entries.

## Proposed implementation

React + TypeScript + Vite; IndexedDB (possibly through Dexie or idb); PWA manifest, icons and service worker (possibly vite-plugin-pwa); Vitest for domain tests and a small browser test suite such as Playwright. Validate library choices and supported versions at initialization, pin dependencies via lockfile, and use an active Node LTS. Static hosting with HTTPS; evaluate host and base path later. No backend required for MVP. Separate domain types and pure rules, persistence adapters, UI, and curated rule data. Store user data in IndexedDB, app shell in service worker cache. Do not store user data only in the service worker cache. Provide update behavior that does not interrupt play; verify migration before data writes.

## Nonfunctional requirements

- Phone-first responsive layout, readable text, keyboard access, labeled controls, accessible contrast, non-color-only status cues, no horizontal overflow in ordinary use.
- Operates offline after a successful initial online load/cache; app installable where platform supports it. Test iOS Safari/home-screen and Android Chrome where possible. Offline storage is device/browser/profile-specific and can be cleared or evicted; warn users and encourage exports. No guaranteed cross-device sync.
- Export/import round trip preserves all fields, custom Tags, dependent entities and session state. Invalid, oversized or unsupported imports fail clearly without overwriting saved characters. Deletion and reset actions require suitable confirmation or undo.
- When a new release is ready, **Update** refreshes the current tab after its edits are saved or discarded. Other open tabs can update separately.
- Core gameplay updates should be immediate; no network round trips for routine actions. No telemetry or required external resources. Test airplane-mode reload and reopen, data persistence after restart, and app update behavior.

## Design decisions pending owner approval

Confirm proposed stack, manual-first MVP boundary, exact home-screen layout, campaign-specific extension policy, library schema and supported extension mechanisms, pack dependency/version policy, optional dice workflow and publishing/license strategy. Rules ambiguities are separate in RULES_REVIEW.md. No assumption here changes the underlying game.
