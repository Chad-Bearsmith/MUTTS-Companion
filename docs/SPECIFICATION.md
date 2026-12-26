# MUTTS Companion — proposed product specification

Status: draft for owner review. All UI and architecture choices here are proposals. Rules authority: RULES.md.

## Current Build and Play workflow

- The Companion installs updates automatically and defers reloading a tab with unsaved edits. The main navigation contains Sheets, Combat, Reference, and Rulebook. All five Sheet Library tabs offer **Export Library**, **Import Sheets & Library** and **Import TXT Sheets**. JSON imports accept full backups, individual sheets and standalone Skills and Flaws. The offline TXT importer recognizes Environmental Zones, standalone Skills and Flaws (including mixed lists), and explicitly labeled Characters and Enemies. Ambiguous files require a type choice. The user can change each file’s type before importing. It recognizes names, Markdown headings, labeled resources, section-based Skills, and pipe-separated entries. Review Lines shows the original line and its interpretation and lets the user correct a field or mark a sheet boundary before import. Review the selected sheets before adding new records. TXT import reconstructs BP and Flaw Points from printed base values and the Build cost breakdown. Import confirms the listed credits. Passive Magnitudes use zero unprinted remainder BP. Unresolved costs retain the printed value for review. Named custom Banes and Boons use the corresponding Z Tag. The MUTTS header icon returns to the relevant Sheet Library. Sheets returns from Reference to the open sheet. Character and Enemy sheets have Export, Duplicate and Delete in the Build footer and in each sheet’s Library actions menu. Organize can move a sheet to the top level. The Build profile shows each available BP pool once.

- Build calculates Skill Totals and Passive Magnitudes from BP and Tag costs. Flaw Static Magnitudes use the Flaw Points left after Tag costs. A previous recorded Magnitude is shown separately when the cost needs review. Linked prices are locked until the Tag is unlinked. Players can choose Temporary or Static when adding any Bane or Boon. Earlier sheets retain their saved threshold and Autonomous AP overrides, identified on the affected sheet. New sheets use calculated thresholds and the Autonomous Tag. Expanded Skills show counters supplied by their Tags. Existing manual Skill and general counters are preserved in backups and hidden on sheets. The main header edits the name and portrait on Character, Enemy, Independent Skill and Environmental Zone sheets. Enter or leaving the name saves it. Escape cancels. Header changes preserve unsaved Build edits. Character, Enemy and Independent Skill sheets place Description directly below Build Profile. It starts collapsed and fits the full text as the sheet width or contents change. Temporary encounter sheets show the header without editing controls. Companion autosaves valid Build edits locally and flushes pending text on navigation. Incomplete entries stay in the editor for correction. A revision conflict keeps the edits visible and offers a confirmed reload of the latest saved sheet. Done returns to the originating Skill or Flaw. Existing Details and Build profile bookmarks open Build. Art is stored on the device and included in JSON backups.
- In Play, Health and Stamina show their adjusted totals. Each shows its base and combined standard modifier on one line. Conditional Health and Stamina totals are available in Effects when applicable. Damage and Action Points appear above the sheet tabs. Character sheets also show Wealth. Build uses the same header and resource controls as the other tabs. Header resource edits in Build autosave. A Defeated entity has zero AP and its AP controls are disabled. Clearing a gameplay amount sets it to zero. Clearing a manual Tag cost leaves the price unresolved. Saved threshold overrides are labeled in Play.
- Skills and Flaws are grouped alphabetically. Larger rosters support search. Skill summaries show Tags in Function category order and alphabetically within each category. The expanded Skill holds its counters and Skill Total modifier breakdown. Conditional Passives and Flaws show their status on the collapsed row. Named conditions use active Bane and Boon sources on that entity. Wound percentages use the current Defeat Threshold and include the exact boundary for both Over and Under. The Effects tab lists active and inactive sources together. Matching conditions show their combined Magnitude and each source can be adjusted individually. [Tag Library](TAG_LIBRARY.md)
- **Sheets → Environmental Zones** uses the same searchable, sortable folder tree as Characters and Enemies. Each zone can be edited, exported, duplicated or deleted. Select the name to rename a zone inline. Enter or leaving the field saves it and Escape cancels. Select the portrait to upload, replace or remove an image. Initials appear when no portrait is set. The library and both Combat Trackers show the thumbnail. Only the GM edits the shared encounter copy. Zone files and mixed libraries use backup version 22 when a zone contains embedded art and version 21 otherwise. Foundry imports uploaded images as Actor and prototype token art. Foundry file-picker paths stay local. Full library backups preserve zones and their folder positions. The TXT importer accepts zone names with optional ranks, Combat Zones such as 12345, and Magnitude N [Condition] fields on one line or bullet lines. A bulleted list can contain one zone per line. A trailing [Interactable] marks the zone as interactable while rank labels remain in the name. Newly restored and duplicated zones start outside the local encounter. The Combat tab lets the GM select saved zones for a local or hosted encounter.
- **Combat** holds temporary copies of Character and Enemy Sheets. Local users and shared encounter hosts can add distinct Characters from their library one at a time. Characters keep their names and current resources. The host chooses Initiative for each hosted copy and controls it. Each guest can join with one Character. Changes to combat copies stay in the encounter. Adding an enemy snapshots its saved sheet and starts its Damage Value and AP at zero, including its Independents. Library Enemy Sheets offer Add to Combat. The tracker shows each copy’s portrait or initials beside its numbered name. Both open its temporary sheet. GMs can add Banes and Boons to combat copies and their Independents. Library Enemy Sheets keep their existing effects and Skill and Flaw definitions. The tracker and its temporary sheets show the combat resources. Temporary sheets have the play tabs only. Remove asks for confirmation by name and discards that copy’s combat state. The remaining copies keep their numbers. Ending the encounter removes all its copies. Library backups contain the saved sheets.
- Character Build offers **Rest** and **Go Without Rest** for the Character and each Independent without [Reset]. Rest clears Fatigue before displaying Health and applying signed Damage reductions resolved at the table. The −/+ controls adjust each reduction by one. Critical Success previews a Damage Value of zero for that participant, applied with Confirm Rest. Each missed Interval adds 10 cumulative Static Fatigue with each participant’s own incoming modifiers. Enemy Tier and Threat are editable in Build. Existing Session Notes are retained in backups.
- **End Session → Train Skills** previews each eligible Skill’s price using its pre-award investment and shows the resulting Wealth. Training and ordinary marks share the manual BP award list. Confirmation pays the Training cost once, including when a trained Skill gains zero BP.
- Characters share one Improvement mark between Health and Stamina. Marking or clearing either updates both. Train **Universal Skills** once at the price for their combined BP. At End Session, choose Health or Stamina before rolling against its own unmodified total. Only that Skill gains BP. An Independent’s Health advances with its Independent Skill.
- Characters can mark other eligible Skills directly. Passive Skills can only be marked through Training. Enemies and their Independent sheets have no Improvement marks or BP awards. The Session section and End Session action are absent from Enemy sheets. On Character sheets, **End Scene/Combat** sits beneath the name across all tabs. It previews temporary condition removal, Static resets, scene counters, and linked Independent Reset. Select exceptions on the individual condition. On Character sheets, **End Session** appears in **Build → Improvements**, including when no Skills are marked. It shows the unmodified target for each marked Skill, including the BP spent on Passive Magnitude plus remainder BP. Players resolve rolls at the table and enter each gain, including zero. Subordinate Skills identify their owner. Confirming saves the gains, resets Action Points for the character and its Independents, and clears session counters and Improvement marks. Cancel leaves the sheet as it was. Both commands wait for pending Build edits to save before opening the review. [Skill Improvement](RULES.md#skill-improvement) · [Banes & Boons](RULES.md#banes--boons)

- New sheets use Character or Enemy rules. Change a sheet’s type in **Build → Settings**. Enemy sheets show tier and threat, published Basic budgets, R27 pool balances, and the damage lock until combat ends after defeat. Higher-tier budgets remain manual. [Enemy Rules](RULES.md#enemy-rules)

## Transfer Skill

Companion [v.155] and Foundry 0.15.179 follow **Wealth & Rewards → Unique Tags** in published SRD edition 41. Expand a [Transferable] Skill on the owning sheet. The Skill and its [Attached To X] Skills require [No Improvement]. Resolve unfinished uses before transferring. If more than one copy matches a name, choose which copy owns each attachment. The transfer binds these links to portable IDs and preserves the current counters.

Outside combat a transfer costs no AP. In combat the participants must be in the same Combat Zone. Choose which entity spends 1 AP. An Independent can use the parent pool, its own Autonomous pool, or only its own pool with [Self-Directed]. Independents cannot be nested. Companion filters by assigned zone. Foundry reminds the table to check the zone when selecting a visible token.

Companion combat copies are temporary. **Keep on Library Sheets** also moves the bundle between the saved originals, leaving the combat AP payment in the encounter. Local transfers update the participating records in one transaction. In a shared encounter, the owner can withdraw while waiting. The recipient can accept or decline. Both owners must opt in for library changes. Each browser saves its own side on receipt of the accepted transfer. Keep the encounter open on both devices until the update arrives. A changed or missing library record is protected from replacement. Ending an encounter discards the encounter copies and outstanding requests.

## Library Selection

Companion and Foundry use a searchable picker for JSON imports and exports. Select a whole type, folder or individual sheet. The selection includes required ancestor folders and explicitly selected empty folders. The picker opens on the first populated tab. **Select All** always includes hidden rows on all tabs. The second checkbox selects the current type and becomes **All Results** while searching, limited to matches in the active tab. Searching a Character or Enemy reveals the sheet with its Skills and Flaws collapsed. Searching an entry reveals its path. Clearing the search restores the previous tab and expansion state without changing selections. All groups start collapsed, including Build imports and TXT files. Closing a group closes its descendants and retains selections. Search opens matching paths temporarily. TXT files needing corrections show **Needs Review** while collapsed. Files with an unknown type remain available under **Review** until classified.

A single folderless JSON import uses a compact preview. Build selects all eligible Skills and Flaws in a single direct Character or Enemy export, with both groups initially collapsed. **Add from Library** uses the saved Skill and Flaw folders. In Foundry this reads World Items with Observer access or higher.

For library backups, **Existing Sheets** appears when portable IDs match in a batch. A single direct import uses its own action dropdown. **Skip Existing** is the default. **Replace Existing** updates matches in place after confirmation. **Create Copies** assigns fresh IDs and unique editable names. Individual choices override the bulk setting. Selecting a folder alone never authorizes replacement. The summary counts new sheets, copies, replacements and skipped matches. Only actionable rows contribute required folder paths. Identical names with distinct IDs are independent sheets.

Each MUTTS sheet export suggests its display name with a JSON extension, preserving spaces and rank brackets. A library selection uses a single record, folder or type name when applicable. Full mixed libraries use MUTTS Library. Foundry retains the source filename for an unchanged filename selection.

## Skill and Flaw Files

**Sheets** presents Characters, Enemies, Skills, Flaws and Environmental Zones in one row on desktop. On phones Characters and Enemies occupy the first row. Skills, Flaws and Environmental Zones share the second. Skills and Flaws support standalone autosaved builds, folders, search, duplication, deletion, TXT and JSON import, individual JSON exports and inclusion in full library backups. **Add from Library** copies selected entries into a Build. **Save to Library** copies a sheet entry into the corresponding library. Copies can be edited independently. They retain subordinate builds and omit play state.

A full Companion backup uses schema 23 when standalone entries or their folders are present. It stores definitions and folder placement in `savedEntries`. Older backups and the separate version 1 exchange remain supported. Foundry’s **Export Library** includes selected world Items. Skills and Flaws in a mixed Item folder get parallel folder paths. Empty Item folders go under Skills. Embedded Items stay on their Actors. Compendiums are outside the world directories. Both Foundry directories offer **Export Library**, **Import Sheets & Library** and **Import TXT Sheets**. A GM can restore all five types together with nested folders and sorting. Existing matches default to Skip. Replacing a match preserves its Foundry ID. The TXT review uses the Companion picker and parsers. Creation permissions apply to individual imports.

The approved Build controls on Character, Enemy, and Independent sheets exchange version 1 JSON with `format` set to `mutts-items`, `schemaVersion` set to 1 and separate `skills` and `flaws` arrays. The **Import Skills & Flaws** picker accepts both kinds together, including from a Character, Enemy or complete library. Each source keeps its own bindings. An Independent and its subordinate build travel together. Both Foundry directories accept mixed files. Files are limited to 32 MiB. A file adds copies, even when names match. This keeps reusable builds independent of the original sheet and its game state.

Keep the build, manual Tags, linked references and nested bindings, BP, FP, manual Static Magnitudes and the Independent’s own subordinate build and portable portrait. Offer attached Skills with the Transferable Skill. Refresh official links under the same policy as a sheet. Issue new IDs on import, including for subordinate entries, Tags and ID-based attachments. Apply the incoming Skill cost defaults. Do not copy Universal Skills, inherited Shared Skills, Improvement marks, current effects, resource balances or usage counters. The exchange does not transfer ownership during play or change a sheet backup.

### Skill Cost Approvals

When importing or transferring Skills, check applicable Reward and Restriction costs, Self Only overlap credits, and negative Tag totals by default. This includes attached and subordinate Skills. Use the current rules to determine which boxes apply. Unknown costs and incomplete bindings still need review. Whole-sheet and library restores preserve explicitly unchecked approvals. The defaults apply once, so the recipient can uncheck them in the Skill Editor. Transfer consent and AP payment are separate.

### TXT Imports

The same controls accept UTF-8 TXT files with one or more entries. In a sheet's Skills or Flaws list, the preview shows matching top-level entries and counts those of the other type. Both Foundry directories accept mixed lists. Both applications use the same SRD definitions and calculations.

```text
65 Ember Lance [E Rank] [Action] – [Attack] [Fire] [1]
Description: A thin arc of fire.
90 Fang of the Bog [Artifact] [E Rank] [Action] – [Attack] [Piercing] [Recurring Acid] [Transferable] [No Improvement] [0]
50 Scout [Independent]
  95 BP Signal [Action] – [Attack] [Fire] [1]
Frayed Nerves [Flaw] – [10 When Failure] – Magnitude 1 [Misfortune Stamina]
```

In whole sheets and item lists, the name extends up to the first Function Tag or `[Flaw]`. In the example above, `[Artifact] [E Rank]` stays in the name `Fang of the Bog [Artifact] [E Rank]`. Put gameplay Tags after the Function.

A leading number gives a base Skill Total. Passive Skills and Flaws use Magnitude. Explicit BP or FP preserves the investment. Printed adjustments are local to the source. Indent subordinate Skills and Flaws under an Independent. In a standalone list, following prose belongs to the preceding entry. Use a line beginning with `Description:` to specify an entry description in a whole sheet.

Select the intended definition when a printed Tag matches multiple applicable definitions. The preview recalculates costs before confirmation. Edit Text and Update Preview re-read the file locally and reset choices. Imports create new copies with fresh IDs. Exports remain JSON.

## Goal

Enable a player to manage a MUTTS character with a phone at a physical table, including between-session progression. Make simple characters simple to use and allow complex characters to expose extra mechanics only when relevant. The player and GM retain control of narrative interpretation and adjudication.

## Scope

MVP: one device, multiple local characters, flexible character editing, quick session tracking, offline access, reliable backup and restoration. No user accounts, multiplayer synchronization, combat maps, chat, initiative service, remote GM controls, setting-specific sheets, or Foundry integration. Full automatic resolution is not required. Players roll physical dice.

## Screen concepts

### Navigation

Organize the app into Play Mode (default for an open character), Build Mode (editing and guided construction), and the offline rules reference. These are product concepts, not necessarily three persistent navigation tabs; validate the mobile layout in Phase 0. System management must never be required for routine play.

### Character library

Create, open, rename, duplicate, delete, export and import characters. Duplicate and Delete each open a confirmation prompt. Pressing the same button again cancels the prompt. Show enough summary to distinguish characters. Provide visible backup controls and clear errors for invalid files. Avoid destructive automatic replacement.

A populated library opens on its saved sheets. Use **+ New** to create an entry in the current tab. **Theme** offers System, Light and Dark and saves the preference on the device. Each library tab has nested folders. **New Folder** opens a focused name field beneath the control. **Organize** stages moves and **Sort A–Z** until **Done**. Sorting places folders first and alphabetizes each level of the current tab, including closed folders. **Cancel** discards the arrangement. Folder removal can move children up a level or delete the whole subtree after confirmation. Removing a sheet from a folder puts it at the tab's top level. Library export and restore include folders and their order.

### Play view (default)

Top summary: Health and Stamina Skill Totals, Damage Value / Defeat Threshold, Action Points / Action Point Threshold, Defeated state, and optionally Wealth. Thresholds must be based on the relevant effective values according to the rules, or clearly labeled base values if effects are not automated. The AP Threshold is an end-of-turn retention limit, not a cap during play. Large touch targets for AP and damage adjustments; allow numeric entry for large changes. No compulsory rolling.

Skills: expandable cards grouped by Function Tag (Action, Reaction, Passive, Independent, Expertise; Universal in summary). Show name, Skill Total or Static Magnitude, Tags in canonical order, and relevant counters; expanded view includes BP, Tag details, descriptions, Improvement marker and edit actions. Allow arbitrary list lengths, search and sensible ordering. Provide Flaws and notes without imposing genre-specific fields. On a phone, primary controls should be easy to reach with one hand.

Effects: dynamic Banes/Boons, with name, variables, separate instances and current Magnitudes, static baseline where relevant, optional source reference and activation state. Display effect descriptions. Manual add, change, reduce and remove controls for MVP. Handle Fatigue and other distinct reset rules explicitly in later automation; never blindly reset all effects.

Independent Skills: open a subordinate view for their Skills, Flaws, Damage Value and effects. Their parent Skill Total functions as Health. Allow players to adjust shared parent AP from either sheet. The Autonomous Tag shows a separate AP pool. Independent Build can override whether to show the pool. Players enter AP gained at the table. Support manual handling of shared/inherited skills and other restrictions before automation.

### Edit/build view

Add, edit, duplicate and remove Skills/Flaws without fixed slots. Choose a Function Tag; add variable-length typed Tags (or explicitly custom entries); preserve Tag variables and notes; enter BP or Flaw Points and relevant totals/magnitudes. Show the canonical label and allow a player-authored plain-language description. Provide a manual mode first; never present a manually entered total as validated. A later builder calculates cost, flags incompatible Tags, shows GM-approval exceptions and explains each adjustment. Character creation package budgets are a later aid, not a hardcoded limit on all characters.

### Offline reference

Read-only searchable catalog of Tags, Bane/Boon effects and creation packages, with exact rule text, parameters, cost information and automation support status. Official core data is maintained in GitHub and bundled offline. Players can add custom Tags and manual Banes or Boons directly on a sheet. Official catalog updates ship with the app.

### Reference and progression

Sheets and Reference open directly to their left-aligned section tabs. An 8 px gap shows the page background below the main navigation on Sheets, Reference and Rulebook. Library rows and individual changelog entries have their own borders. The Changelog lists published SRD editions newest first. Editions and their topics start collapsed. Each topic groups all its changes, including formatting and cross-references. Revised passages show Previous and Published wording, with removed words struck through on rose and additions highlighted in green. Each truncated passage expands independently using an inline arrow. Available source links open the Rulebook or Reference. The Companion bundles this history for offline reading.

Searchable Tag/effect descriptions, optional rule reference links, Improvement checklist and eventually guided Improvement/Upgrade, Training and Learning. Keep all uncertain or incomplete mechanics manual. Printable sheets and Skill Cards are later features.

## Proposed data model (conceptual, not a final schema)

- Character: ID, name, optional description and player notes, Universal Skill records, variable Skill and Flaw collections, optional Wealth, optional creation-package information; version metadata.
- Skill: ID, name, Function Tag, ordered Tag instances, BP, Skill Total or Static Magnitude as appropriate, optional description, parent entity ID where relevant. Passive remainder BP must survive edits. Independent Skill has subordinate entity data, not an extra ordinary character with Universal Skills by default.
- Flaw: ID, name, Flaw Points, Flaw Tag instances, exactly one Bane Tag, base Static Magnitude, description.
- Tag definition: stable key, category and context, canonical name/template, variable schema, cost description, rule text/reference, compatibility/requirements metadata where confirmed. A Tag instance references a definition and binds parameters such as X, Y, Z, N; custom or unresolved entries preserve literal text. Referenced Tags may themselves have variables; do not force all parameters into simple strings or invent constraints. Use deterministic typed calculation functions for complex costs, not eval.
- Entity session state: Damage Value, Defeated, AP where applicable, current effects, session-specific Improvement flags and trackers. A tracker identifies the owning Skill and reset scope; persistent uses must not reset with charges. Preserve manual changes across reload.
- Effect instance: ID, Bane/Boon kind, name or definition and bound variables, source, static/non-static, baseline/current Magnitude as applicable, active state. Do not collapse multiple static sources into one stored value; derived effective magnitude uses the appropriate rules when implemented.
- Export envelope: schema version, rules revision and linked definition snapshots, export timestamp and character records including referenced custom content and state. Validate and migrate explicitly; unknown versions should fail safely without data loss.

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

Confirm proposed stack, manual-first MVP boundary, exact home-screen layout, catalog schema and publishing/license strategy. Rules ambiguities are separate in RULES_REVIEW.md. No assumption here changes the underlying game.

### Build Profile After Character Creation

A Character’s Build tab can mark Character Creation complete. The sheet keeps the chosen package visible and hides its creation budget while Skills and Universal Skills continue to gain BP. Reopening creation displays the original package against current investments. Companion autosaves the confirmed change. Foundry saves the confirmed change on the Actor. The completion state travels with the character in backups and library exchange. Existing characters open in creation mode until their owner completes creation.

### Activated Passive Skills (SRD edition 42)

- **[Activated]** uses one declaration per acting entity and Passive Skill. Combat and Effects open the same selector. Each Boon keeps its existing source ID, current Magnitude and on/off state. New sources start off. Inactive Magnitudes stay frozen through adjustments and cleanup. Activation creates no Skill use or trigger event.
- **[X Activation]** applies its bound Restriction once when enabling one or more Boons together. There is no base AP charge. Disabling is free. Resolve Exhausting, Draining, Charges, Use and verifiable conditions from the acting entity's resources. The table confirms timing and other situational restrictions. Shared Skills use the acting Independent's state and normal payment pools.
- Deployment combines available Skills into one declaration. Restricted groups start inactive. Companion prompts on first assignment from an unassigned Zone and Foundry prompts the responsible user on the Deployment turn. The sheet's Deploy control covers manual deployment, including Independents and redeployment. Movement between assigned Zones does not redeploy. Canceling leaves the previous state intact.
