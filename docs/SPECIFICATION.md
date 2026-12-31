# MUTTS Companion — proposed product specification

Status: draft for owner review. All UI and architecture choices here are proposals. Rules authority: RULES.md.

## Current Build and Play workflow

- **Compel** reminds the active combatant at Start of Turn and upon a new application. Banes offers Mark Fulfilled and Record Another. End of Turn previews the remaining Magnitudes and separates actions before and after new applications. Each combatant and Independent has its own counts. Cancel discards only pending adjustments. End Turn applies only the difference above already recorded confirmations.

- The Companion installs updates automatically and defers reloading a tab with unsaved edits. The main navigation contains Sheets, Combat, Reference, and Rulebook. All five Sheet Library tabs offer **Export Library**, **Import Sheets & Library** and **Import TXT Sheets**. JSON imports accept full backups, individual sheets and standalone Skills and Flaws. The offline TXT importer recognizes Environmental Zones, standalone Skills and Flaws (including mixed lists), and explicitly labeled Characters and Enemies. Ambiguous files require a type choice. The user can change each file’s type before importing. It recognizes names, Markdown headings, labeled resources, section-based Skills, and pipe-separated entries. Review Lines shows the original line and its interpretation and lets the user correct a field or mark a sheet boundary before import. Review the selected sheets before adding new records. TXT import reconstructs BP and Flaw Points from printed base values and the Build cost breakdown. Import confirms the listed credits. Passive Magnitudes use zero unprinted remainder BP. Unresolved costs retain the printed value for review. Named custom Banes and Boons use the corresponding Z Tag. The MUTTS header icon returns to the relevant Sheet Library. Sheets returns from Reference to the open sheet. Character and Enemy sheets have Export, Duplicate and Delete in the Build footer and in each sheet’s Library actions menu. Organize can move a sheet to the top level. The Build profile shows each available BP pool once.

- Build calculates Skill Totals and Passive Magnitudes from BP and Tag costs. Flaw Static Magnitudes use the Flaw Points left after Tag costs. A previous recorded Magnitude is shown separately when the cost needs review. Linked prices are locked until the Tag is unlinked. Players can choose Temporary or Static when adding any Bane or Boon. Earlier sheets retain their saved threshold overrides. Legacy Autonomous AP overrides are preserved for backup compatibility and ignored during play. Expanded Skills show counters supplied by their Tags. Existing manual Skill and general counters are preserved in backups and hidden on sheets. The main header edits the name and portrait on Character, Enemy, Independent Skill and Environmental Zone sheets. Enter or leaving the name saves it. Escape cancels. Header changes preserve unsaved Build edits. Character, Enemy and Independent Skill sheets place Description directly below Build Profile. It starts collapsed and fits the full text as the sheet width or contents change. Temporary encounter sheets show the header without editing controls. Companion autosaves main Build fields locally. Skill and Flaw editors keep an independent draft until **Save** or **Cancel**. The trash icon asks for confirmation before removing an entry. The footer omits routine save status messages. Incomplete entries stay in the editor for correction. A revision conflict keeps the edits visible and offers a confirmed reload of the latest saved sheet. Closing an editor returns to its original card or library. Existing Details and Build profile bookmarks open Build. Art is stored on the device and included in JSON backups.
- In Play, Health and Stamina show their adjusted totals. Each shows its base and combined standard modifier on one line. Conditional Health and Stamina totals are available in Effects when applicable. Resources and Active Effects appear at the right on wide sheets and above the tab contents on small screens. Character resources include Wealth. Selecting an effect scrolls to its group and preserves its disclosure state. Build uses the same header and resource controls as the other tabs. Resource edits in Build autosave. A Defeated entity has zero AP and its AP controls are disabled. Clearing a gameplay amount sets it to zero. Clearing a manual Tag cost leaves the price unresolved. Saved threshold overrides are labeled in Play.
- Skills and Flaws are grouped alphabetically. Larger rosters support search. Skill summaries show Tags in Function category order and alphabetically within each category. The expanded Skill holds its counters and Skill Total modifier breakdown. Conditional Passives and Flaws show their status on the collapsed row. Named conditions use active Bane and Boon sources on that entity. Wound percentages use the current Defeat Threshold and include the exact boundary for both Over and Under. The Effects tab lists active and inactive sources together. Matching conditions show their combined Magnitude and each source can be adjusted individually. [Tag Library](TAG_LIBRARY.md)
- **Sheets → Environmental Zones** uses the same searchable, sortable folder tree as Characters and Enemies. Each zone can be edited, exported, duplicated or deleted. Select the name to rename a zone inline. Enter or leaving the field saves it and Escape cancels. Select the portrait to upload, replace or remove an image. Initials appear when no portrait is set. The library and both Combat Trackers show the thumbnail. Only the GM edits the shared encounter copy. Zone files and mixed libraries use backup version 22 when a zone contains embedded art and version 21 otherwise. Foundry imports uploaded images as Actor and prototype token art. Foundry file-picker paths stay local. Full library backups preserve zones and their folder positions. The TXT importer accepts zone names with optional ranks, Combat Zones such as 12345, and Magnitude N [Condition] fields on one line or bullet lines. A bulleted list can contain one zone per line. A trailing [Interactable] marks the zone as interactable while rank labels remain in the name. Newly restored and duplicated zones start outside the local encounter. The Combat tab lets the GM select saved zones for a local or hosted encounter.
- Use the die button on a Skill to review its adjusted total, declarations and costs. Enter the original D100. Companion accounts for Advantage and Disadvantage, including eligible Fortune and Misfortune. The preview spends nothing. Confirmation records the roll and applies eligible Improvement marks, resource costs and roll modifiers once. Record the GM’s Critical choice for [Automatic] Skills and Critical Failures. A count on the same button opens **Pending Uses**. Resume one payment or select **New Use** to start another. Each paid use keeps its roll, targets and remaining effects through reloads. Older pending uses still accept manual degrees. In Companion and Foundry, open one recipient at a time. Confirm the last outstanding effect to finish that recipient or use **Apply All Effects** when several remain. Foundry retains the GM request for a recipient the roller cannot update. Opposing Final DoS and Support FDoS apply to pending recipients. Changing a shared value preserves individual offsets. Recover reduces Damage Value by adjusted Final DoS, to a minimum of zero. Recover and Remove can resolve in sequence for one payment.
- Close a resolution to resume the paid use later. Companion retains unsubmitted adjustments and staged confirmations through a reload of the same tab. Changes to the preview require fresh confirmation. Use the failure confirmation for a failed effect. Foundry keeps completed recipient summaries on the chat card and closes target editing once the last recipient resolves.
- Outside tracked combat in Companion, declaring **At the Table** ends the automated portion when the cost is paid. Release voluntary delays at any time and numbered delays when due. A recipient that leaves, including on a Critical Failure during Defeat recovery, or a selected [Remove] condition that disappears is recorded as unavailable. A pending delay retains the original recipients until release. Completed recipients show the Final DoS for each effect after adjustments and Critical or [Minimal] limits. Other effects and recipients remain pending. A library sheet can target its own entities or declare play at the table. Encounter participants and active Zones are available only from that encounter.
- In combat, Expertise uses the Skill payment controls. Overextended Effort costs the extra AP. Companion evaluates [Minimal] and Critical limits after each effect’s Final DoS adjustments and reports consumed roll modifiers and upcoming Advantage or Disadvantage on confirmation.
- **Cooldown** checks the current encounter round. Outside tracked combat, check timing at the table. The Skill button shows the first available round, depleted Charges or expended Uses. Expand the Skill to adjust counters. Printed or stunted [Ignore] can bypass Cooldown and depleted Charges for the current use. It cannot bypass expended [N Uses].
- **Effects** and the active sidebar group Banes before Boons in alphabetical order. An effect’s minus button reduces all eligible sources. Its plus button offers a choice when several sources qualify. Expanding it gives access to individual sources. The Stamina panel shows **Initiative** only when its adjusted total differs. A divider spans the label and value columns. Initiative aligns with Base, its number is centered beneath the Stamina total, and Health and Stamina stay level.
- The Skill and Flaw editors keep Selected Tags visible while browsing. Search prioritizes exact names, then prefixes and other name matches, followed by rule text. Selected Tags and search results start collapsed. **Save to Library** makes an independent copy.
- The local user or hosted GM selects **Start Combat** to enter D100 rolls or manual Initiative scores and select Surprise turns. Reorder tied scores only when needed. A swapped D100 appears above the input. **Confirm & Start Combat** saves the complete order and begins Deployment. Cancelling leaves combat unstarted. Adding or joining requires no Initiative entry. During combat, only new arrivals prompt for scores. After cancelling, use **Set Initiative** before advancing. **Edit Initiative** preserves current scores (including zero), Tie Order, Surprise and the current turn. Only a newly entered D100 spends eligible modifiers.
- Before combat, **Combat Sides** lets the host assign allies and opponents. The Zone overview appears after Initiative. Choose starting positions only in **Deployment** so a tracker edit cannot bypass initial Boons or Independent placement. A new arrival sets Initiative and deploys without replacing the active turn.
- After mandatory Start of Turn tasks, ordinary movement costs 1 AP per adjacent Zone. If the mover changes position during a Reaction, the Foundry Move window switches to GM adjudication and retains the original payment. Confirm each step separately to leave time for Reactions. A [Move] Skill uses its Final DoS allowance and costs no extra movement AP. The five destinations show the current Zone and disable unreachable choices. Companion previews Immobile and changes in Environmental Zone coverage. On a mapped Foundry Scene, moving within a Zone is free. The GM can correct placement without paying AP. Only Environmental Zones with tokens on that Scene project effects there.
- In tracked combat, Actions and Reactions require eligible targets before the roll, or at release when targeting was deferred. **Choose Targets** shows the selection count. **Show Ineligible** explains exclusions. Self and automatic selections follow their Tags. Native Foundry targets seed the selection. A GM can correct pending targets with **Edit Targets** and **GM Correction**. Completed recipients stay locked. **At the Table** is available only outside tracked combat.
- On **Deployment**, choose a legal zone, Independent placements and initial Boons. **End of Deployment** lists eligible Skills by combatant. Use each once for 0 AP or pass. Companion treats Characters and Enemies as opposing sides for placement and allied targeting. **Deploy** remains available for untracked Character play.
- **Deployment Round** keeps existing Action Point pools at zero from combat start through final placement and the end-of-round review, including separate Independent pools. Ordinary Actions and Reactions are unavailable even when free. Only unresolved [Deployment] uses and available free [Deployment] Skills prompt at the end of the round. Skip ordinary turn effects and AP retention during Deployment. Granted Surprise turns and normal turns use the regular turn checks.
- **Start of Turn** reviews rolls, due effects and automatic refreshes. Companion keeps required tasks open with **Later** and reopens them from the tracker. In Foundry, close with the header control and reopen the review from chat. **End Turn** reviews outstanding uses and end-of-turn changes before advancing. Cancel keeps the current turn and AP. Separately confirmed rolls and effects remain recorded. On confirmation the outgoing combatant loses AP above the current Action Point Threshold. Use ordinary modified Stamina and any explicit threshold override. Initiative-only modifiers do not affect retention. Other combatants and separate Autonomous pools keep their AP. The tracker highlights the current combatant and remembers the turn across reloads. Deployment is Round 1. Round 2 includes only eligible Surprise turns and is skipped when empty. Normal rounds start at 3. Removing the current combatant advances to the next eligible turn. Initiative includes its Stamina modifiers and doubles signed degrees on Criticals. The die beside **Action Points** previews an AP gain and any next-roll penalty. The die beside **Damage Value** offers eligible Defeated participants a Health roll. A Critical Failure locks recovery and damage reduction until cleanup.
- **Combat** holds temporary copies of Character and Enemy Sheets. Local users and shared encounter hosts can add distinct Characters from their library one at a time. Characters keep their names and current resources. The host controls the copies they add. Each guest can join with one Character. Opening a participating Character from the library takes its owner to the encounter sheet. Adding an enemy snapshots its saved sheet and starts its Damage Value and AP at zero, including its Independents. Library Enemy Sheets offer Add to Combat. The tracker shows each copy’s portrait or initials beside its numbered name. Both open its temporary sheet. GMs can add Banes and Boons to combat copies and their Independents. Library Enemy Sheets keep their existing effects and Skill and Flaw definitions. The tracker and its temporary sheets show the combat resources. Temporary sheets have the play tabs only. Remove asks for confirmation by name. Enemy progress stays in the encounter. The remaining copies keep their numbers. Removing a Character or ending the encounter returns its play state to its owner’s library after scene cleanup. Damage, Defeated, Improvement marks, Wealth, persistent effects, counters and Independent state follow the normal cleanup rules. AP, temporary effects and pending uses clear. The saved build and private notes stay intact. Use **Keep on Library Sheets** to make a Skill transfer permanent. Library backups contain the saved sheets.
- A changed or missing original, including a copy without a known starting revision, produces a separate **Combat Recovery** Character. Hosted owners who were offline should reopen Companion in the same browser within seven days to receive their progress.
- Character Build offers **Rest** and **Go Without Rest** for the Character and each Independent without [Reset]. Rest previews Health after removing Fatigue. Enter a D100 for each injured participant and adjust the roll with −/+. Success reduces damage by the degrees rolled. Critical Success clears damage, and Critical Failure increases it by the degrees of failure. **Confirm Rest** saves the changes together. Each missed Interval adds 10 cumulative Static Fatigue with each participant’s own incoming modifiers. Enemy Tier and Threat are editable in Build. Existing Session Notes are retained in backups.
- **End Session → Train Skills** opens a searchable list of eligible Skills grouped by owner, with prices based on pre-award investment. Filtering keeps selections and the running Wealth preview. Confirm adds the selection to the Improvement roll list. Cancel discards just the picker edits. Only confirming End Session pays for Training. End Session warns about unresolved Skill uses and omits the routine cleanup list. End Scene/Combat keeps its preview and uses **Confirm**.
- Characters share one Improvement mark between Health and Stamina. Marking or clearing either updates both. Train **Universal Skills** once at the price for their combined BP. At End Session, choose Health or Stamina before rolling against its own unmodified total. Only that Skill gains BP. An Independent’s Health advances with its Independent Skill.
- Characters can mark other eligible Skills directly. Passive Skills can only be marked through Training. Enemies and their Independent sheets have no Improvement marks or BP awards. The Session section and End Session action are absent from Enemy sheets. On Character sheets, **End Scene/Combat** sits beneath the name across all tabs. It previews temporary condition removal, Static resets, scene counters, and linked Independent Reset. Select exceptions on the individual condition. On Character sheets, **End Session** appears in **Build → Improvements**, including when no Skills are marked. It shows the unmodified target for each marked Skill, including the BP spent on Passive Magnitude plus remainder BP. Players enter each physical D100 roll or adjust it with − and +. The field accepts a blank or a whole number from 1 to 100 and ignores invalid edits. The preview shows only the resulting BP gain. Success grants 2 BP and failure grants 4 BP, with 1 additional BP for a Critical. Confirmation requires a valid target and a roll from 1 to 100 for every listed Skill. Subordinate Skills identify their owner. Confirming saves the gains, resets Action Points for the character and its Independents, and clears session counters and Improvement marks. Cancel leaves the sheet as it was. Both commands wait for pending Build edits to save before opening the review. [Skill Improvement](RULES.md#skill-improvement) · [Banes & Boons](RULES.md#banes--boons)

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

## Sheet controls in Companion v.175 and Foundry 0.15.202

Keep Improvement marks centered beside the name and Tags, including wrapped rows and resolved marks. Keep BP or FP and the trash button beside each Build entry, including on phones. Click the name or Tags to open the editor and export from its header. On phones the Companion editor uses 48 px controls for removal, Cancel and Save. Stack the Skill Name and Function fields in narrow editors. Independent Skills display **Health**. Compact the Theme control before it wraps. Environmental Zones use the same magnitude buttons as Effects.

Show **Defeated** under the Defeat Threshold. In Companion, mark Defeated manually with the checkbox. Once marked, use **Recover** to confirm a recovery permitted at the table. At or above the threshold, or during a recovery lock, show the reason in place of the action. Keep AP locked at zero while Defeated. These controls preserve existing automatic recovery and Enemy restrictions.

## Skill and Flaw Files

**Sheets** presents Characters, Enemies, Skills, Flaws and Environmental Zones in one row on desktop. On phones Characters and Enemies occupy the first row. Skills, Flaws and Environmental Zones share the second. Skills and Flaws support standalone builds, folders, search, duplication, deletion, TXT and JSON import, individual JSON exports and inclusion in full library backups. **Add from Library** copies selected entries into a Build. **Save to Library** copies a sheet entry into the corresponding library. Copies can be edited independently. They retain subordinate builds and omit play state.

The pencil at the right edge of the Skill or Flaw name row toggles its name and description fields. For standalone and sheet-owned Independent Skills in both apps, **Edit Independent** saves the Skill and opens its Build view. It sits immediately left of the pencil in wide editors and at the right of the Function Tag row in narrow editors. Use the portrait pencil to upload, replace or remove the image. Uploaded portraits travel with the Independent in JSON. Foundry server file paths remain local to Foundry. The Build view manages subordinate entries, Health BP, Creation Flaw BP and notes without creating a play session.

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

Independent Skills: open a subordinate view for their Skills, Flaws, Damage Value and effects. Their parent Skill Total functions as Health. Allow players to adjust shared parent AP from either sheet. Only [Autonomous N] grants a separate AP pool. [Self-Directed] prevents spending parent AP. Players enter AP gained at the table. Support manual handling of shared/inherited skills and other restrictions before automation.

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

### Independent Build Profile

Companion and Foundry show subordinate Skill BP and Flaw Points invested alongside the editable Creation Flaw BP. The SRD section “Building Flaws for an Independent Skill” fixes the award at creation, so changing current BP does not recalculate it. Description follows the profile. Universal Skills shows only Health and edits the owning Independent Skill’s BP. Edit Independent opens that Skill’s editor. Companion sheet section tabs scroll with the sheet.

### Build Profile After Character Creation

A Character’s Build tab can mark Character Creation complete. The sheet keeps the chosen package visible and hides its creation budget while Skills and Universal Skills continue to gain BP. Reopening creation displays the original package against current investments. Companion autosaves the confirmed change. Foundry saves the confirmed change on the Actor. The completion state travels with the character in backups and library exchange. Existing characters open in creation mode until their owner completes creation.

### Activated Passive Skills (SRD edition 42)

- **[Activated]** uses one declaration per acting entity and Passive Skill. Combat and Effects open the same selector. Each Boon keeps its existing source ID, current Magnitude and on/off state. New sources start off. Inactive Magnitudes stay frozen through adjustments and cleanup. Activation creates no Skill use or trigger event.
- **[X Activation]** applies its bound Restriction once when enabling one or more Boons together. There is no base AP charge. Disabling is free. Resolve Exhausting, Draining, Charges, Use and verifiable conditions from the acting entity's resources. The table confirms timing and other situational restrictions. Shared Skills use the acting Independent's state and normal payment pools.
- Deployment combines available Skills into one declaration. Restricted groups start inactive. Both apps prompt the responsible user during Deployment. Companion also offers manual Deploy on untracked Character sheets. Movement between assigned Zones does not redeploy. Canceling leaves the previous state intact.

### Reaction review in combat

The shared rules match an event against the effective Skill Tags, initiator, recipients, initial roll and relevant effect outcomes. Companion stores links on Skill uses and the combat turn review. Foundry uses visible ChatMessage cards and per-card selection identifiers. A paid child response waits for its own responses before the parent uses its opposition or support. Passing is scoped to the responder, event and timing window.

Open **Combat Settings** from the tracker gear. Companion remembers the local or host preference for new encounters. A hosted encounter keeps its own setting and guests can view it. Foundry uses the GM's world setting. The other Foundry gear still opens the native tracker settings.

Guided is the default for new encounters without a saved preference. It prompts eligible controllers and holds the outcome. Assisted prompts them and allows resolution to proceed. Manual suppresses optional prompts. Required [Automatic] Reactions and paid responses hold the affected outcome in all modes. The decision groups Skills by controller and combatant. **Pass** covers one combatant, event and timing window. **Pass All** covers the displayed optional responders. A disconnected player’s GM can respond or confirm a pass. An invalid opportunity disappears automatically. The next eligible trigger opens a new decision. Completed events close when the turn advances. Environmental projections and removals remain excluded.

Selecting targets, a destination or a payment can be cancelled before committing. A Skill becomes eligible to trigger Reactions on its paid roll, subject to delayed timing. A required Critical choice that affects payment must settle first. A confirmed regular Move spends its AP before responses and keeps its destination. Closing a review preserves the event. Resolve the innermost pending Reaction first, including one triggered by a completed child. A resumed outcome uses the original roll and payment. If the mover becomes ineligible the GM can record the result at the table.

In Foundry, the roller confirms effects on a selected, visible token. For unowned recipients the active GM checks the author, source ownership, declaration, costs, Critical choice, Reaction window and current recipient. The GM computes the outcome from the card and private recipient data. The requester supplies only the effect, selection, reviewed Reaction totals and any movement choice. The original card records completion once per recipient and effect or Remove selection. A disconnected GM leaves the action pending. Ambiguous bindings, legacy declarations and cross-scene applications still go to GM review.

Companion uses physical dice. The host chooses a hosted [Automatic] Critical outcome before payment. The decision shows each Skill’s total and cost. Pending cards show a waiting status while a decision is required. Both apps apply linked opposition and support once per recipient. Manual adjustment inputs appear in Manual mode or outside tracked combat. Existing adjustments stay attached to their pending use.

**Interpose** is an explicit option on an eligible opposing Reaction. Preview the substitution before committing. Opposing the initiator redirects all unresolved recipients. Opposing individual recipients redirects only those selected. Repeated recipients collapse to one and completed outcomes stay fixed. The original declaration and subsequent redirects remain distinct. For [Remove] and [Multiremoval], each original condition stays binding. An absent condition fails individually. Other selections continue without a new picker.

For Delayed Banes and Boons in Foundry, confirming a fully specified effect schedules its calculated Magnitude directly when the caster belongs to one active combat. Multiple clocks require an encounter choice. Without a clock the table tracks the delay.

Foundry keeps the Move and Reaction windows open together. The same pending Move can be reopened from chat. The active GM checks for other responders before the outcome is applied. On mapped Scenes, tokens can leave a region, move on unassigned ground and re-enter a region without an AP charge or a Move event. An unassigned position has no Zone. Overlapping regions still require disambiguation. Regular movement from one assigned Zone to another remains one step at a time. The GM client rolls a single eligible [Automatic] Reaction and prompts for order when several are due together. Health checks retain signed degrees through opposition and support. The final outcome drives subsequent Reactions.

Use a Reaction Skill directly from the sheet during untracked play. In Manual combat, ordinary Reactions can also link to a recorded trigger. Guided and Assisted combat retain their Reaction prompts. Tracked [Automatic] Reactions still require a recorded event.

The review in [Rules review](RULES_REVIEW.md#edition-42-reaction-review) distinguishes event timing from the application of Environmental Banes and Boons. Neither projection nor removal creates a response opportunity. Actual movement and turn Damage are independent events.

### Combat decisions and receipts · Companion 195 and Foundry 0.15.222

Reaction target lists identify the initiator and recipients. Offer rows include applicable targeting restrictions. Automatic targets are summarized, and fixed AP allocations show their cost without a payment choice. Unreleased uses with deferred targets say “Targets Deferred”. Show deferred Remove selections directly, with a single release action. Preserve the original recipients, ordered redirects and resulting Damage change on the receipt. Foundry shares only selection identifiers and honors document visibility for private outcomes.

### Combat and Skill rolls · Companion 196 and Foundry 0.15.223

A declared target or deferred selection fixes Roll Context. When automatic modifiers apply, Skill rolls show their effective Roll Mode and sources. The pencil edits just the situational modifier. None clears that choice. The ordinary dropdown stays available without automatic modifiers. Automatic Remove lists every eligible condition and Magnitude without checkboxes. Foundry shows a sole Damage Tag with the other Tags and offers a choice only for multiple types.

Both apps check the responder’s own restrictions before offering a Reaction. Tracked Explosive and Multitarget selections require combatants in assigned Combat Zones. Movement outside assigned Zones stays unrestricted. Companion retains secondary effects on a deferred Remove. Foundry removes stale choices from the open picker, relinks GM-corrected Reaction targets, and waits for a recorded caster turn before offering release. A rolled Skill can include interactible Environmental Zones in its trigger. Only Remove applies to these Zones. Automatic environmental changes create no trigger.

### Environmental targeting · Companion 197 and Foundry 0.15.224

Both target pickers include eligible Environmental Zones in Explosive selections and check whether all selected recipients fit the permitted number of Combat Zones. When the choice changes who is affected, select the Environmental Zone by its Combat Zone number. A single environmental source appears once in the resulting declaration. Local and hosted Companion encounters include eligible Zones in Remove Reaction prompts, passes and resolution checks, including after mixed outcomes and Interpose.

### Environmental Zone Reactions · Companion 199 and Foundry 0.15.225

Check the active conditions on each visible Environmental Zone when offering a Reaction and again before payment. A Zone cannot be Wounded or Defeated. A Reaction can check the original recipient even if it targets only the initiator. Respect Foundry observation permissions and use the selected visible token when a Zone has several linked copies.

A successful Move cannot count as a successful Remove. Match named reductions to their own results, including failures. When a guard takes a Zone's place, retain the original condition selections and resolve the remaining participant effects against the guard once.

If a Zone disappears after the first of several reductions in Foundry, restore the Zone or choose **Edit Targets → GM Correction → Fail Remaining Selections**. The latter records failures only for the outstanding picks on that Zone. Completed reductions remain locked.

### Damage declarations and Flaw events · Companion 201 and Foundry 0.15.227

Display Tags in Function category order, alphabetically within each category. Sort display copies so that the first permanent Damage Tag keeps its original price. This applies to Skill Use, Stunts, omissions, library and file previews, editor costs and Damage choices. Before rolling, show every available Tag in the header. Only temporary Tags have distinct styling. Show **Choose Damage** for two or more choices and indicate the selection only on the buttons. A single type is automatic. Only the declared type qualifies for Damage-specific modifiers, Fortune or Misfortune use, Reaction and Flaw matching and Damage resolution. A separate Bane such as Recurring Slashing stays in effect.

For **N When X**, **N When X Success** and **N When X Failure**, offer Skill names and Damage, Bane, Boon, Unique and Restriction Tags. Preserve manual text. Companion records qualifying events on the affected sheet and links pending events from the tracker. Confirm an event to increase the Flaw Bane's Static and current Magnitudes, or skip it. Use **Flaws → Declare a Flaw Event** for table rulings. A Skill-wide Success or Failure requires a consistent final outcome across all resolved effects and recipients, as in Foundry. A mixed result needs a manual ruling. Scene cleanup clears pending events and temporary increases. Automatic Environmental Bane and Boon changes do not count as incoming events.

### Manual outcomes and Flaw bindings · Companion 202 and Foundry 0.15.228

Outside tracked combat, **At the Table** leaves a paid Skill with unresolved effects in Pending Uses or on its chat card. The roller or GM records **Success** or **Failure** after resolving the effects. **Mixed** is available for multiple effects or possible recipients. It grants neither Skill-wide outcome. Recording the ruling leaves recipient sheets untouched and spends no further resources. Complete costs, Critical choices and delayed release first. A recorded target that disappears still requires normal target review. Tracked combat continues to require eligible targets.

Under the SRD sections Tag Variables and Flaw Tags, distinguish a Skill from a same-named Tag when selecting **When X**. Keep the Skill identity when copying it with the Flaw. Review ambiguous older bindings. Official templates accept an unspecified N and require values for X, Y and Z. Match the condition inside Cumulative and Delayed Tags. Check incoming Flaws at successful resolution, including 0 Final DoS, only once. Check When Summon for each confirmed deployment and redeployment, excluding removed children and scene setup.

Companion verifies the original Flaw, trigger and Bane before applying a pending increase. Skip an unverifiable event and use **Declare a Flaw Event** if the original increase still applies. The roll preview waits for a Damage choice before displaying the adjusted total. Receipts distinguish declared Damage from paid Stunt Tags.

### Universal Skills and delayed resolution · Companion 203 and Foundry 0.15.229

In Build, show each editable Universal Skill as a row with its improvement control when eligible, icon, name, BP stepper and **Base Total**. Center numeric entry and keep a blank investment distinct from zero. Independent Health uses its own Skill investment and calculated base. The header retains the adjusted Skill Total and Base breakdown.

For **Delay** and **Delayed N** outside tracked combat, Companion records the timing, payment and selection point once. Choose **Release Skill** when due. An empty recipient list for a released table Remove can be recovered from Companion 202 only without a tracked round, outstanding delay, recorded targets or application history. Under **Delayed N X**, resolve the incoming Bane or Boon now and check applicable Flaw events once. Apply immediate effects normally. Without a combat clock, the receipt gives the positive Magnitude and manual timing. Tracked play schedules the delayed application.

Under **Automatic**, allow **Mixed** for a table roll even with one effect. **When X** follows a linked Skill through renames while historical roll text stays intact. Foundry checks the Bane definition and resolved binding again before increasing a Flaw. An old event that lacks this information cannot prove a match. Use **Declare a Flaw Event** after checking the original trigger.

In **Effects**, choose the intended Skill or Tag for an ambiguous legacy Fortune or Misfortune. Until then the effect grants no roll mode and spends no use. A binding to the Universal Function covers both Health and Stamina.

### Universal Skills · Companion 204 and Foundry 0.15.230

In Build, right-align the BP steppers for standard Health and Stamina and omit **Base Total** on those rows. Keep **Base Total** beside Independent Health because the Skill's costs affect its base. Leave the header breakdown and all calculations unchanged.

### Paid Skills and Reactions · Companion 205 and Foundry 0.15.231

- **Reaction Skills and Trigger Tags.** Match [On X] against the underlying Bane or Boon in [Cumulative X] and [Delayed N X] at Skill resolution. Keep one event per Skill. Applying a scheduled effect later or entering or leaving an Environmental Zone does not generate another trigger.
- **Banes and Boons.** Companion saves the Cumulative output IDs with the payment. Both apps add the incoming Magnitude to the effective group without altering Static sources. New Fortune and Misfortune effects keep the specified Function, Universal Skill or Tag binding even when a recipient has a Skill of the same name. Legacy ambiguous effects still require a choice.
- **Delay and Delayed N.** In tracked Companion combat a mandatory delayed Skill waits for its caster's turn in the due round. The same check covers delayed Remove selections. Outside tracked combat players continue to manage timing.
- **Standalone Skill resolution.** Companion records the paid Support, Defend or Oppose output so it can be resolved on the selected recipient. When an older paid roll has a pending recipient and no recoverable outputs, players resolve it manually and record success or failure once. This keeps the original payment, roll and recipients intact.
- **Movement.** Foundry allows repositioning within the current Zone during a paid Move. Resolve the Move before dragging into another Zone or onto unassigned ground. Normal free placement on unassigned ground resumes immediately afterward.
- Companion distinguishes the Universal Skill improvement checks in Build from the synchronized header checks by their accessible names.

### Nested Tags and turn timing · Companion 206 and Foundry 0.15.232

- **Tag Variables and Trigger Tags.** Both apps recognize the underlying Bane or Boon through combinations of Cumulative X and Delayed N X. One roll still creates one event. [On Use N Boost] accepts [Use 5 Boost], while [On Use 3 Boost] does not. The declared X, Y and Z remain specific. The same rule determines which effect succeeded or failed.
- **TXT sheets and Fortune.** Importers recognize official Tags with variables inside other Tags. Fortune and Misfortune retain a specified Tag and its variables even when the recipient has only a namesake Skill. Preserve manual Tags and unbound historical effects for review.
- **Banes and Boons.** Companion records timing and Cumulative status together. Resolve the effect once, then add the saved Magnitude to the group active at the time of application. A scheduled application does not charge AP or trigger another Reaction.
- **Delayed N and Delayed N X.** In local and hosted Companion encounters count the caster’s granted turn starts after use or effect resolution, including a later turn in the current round. Count Surprise only for a participant who receives that turn. Older receipts without a remaining count retain their saved round timing. Future mandatory delays remain in Pending Uses and do not require End of Turn review.
- **Former combatants.** During an ongoing encounter preserve a removed caster’s mandatory delays in the turn review. Use their former Initiative, Stamina and tie order. When due, the GM confirms a scheduled effect or records the original paid Skill’s resolution after resolving it with the table. Follow the approved removal ruling in [Rules review](RULES_REVIEW.md). Freeform Delay remains manual.
- **Reaction Skills.** In Companion show the Support or Opposition adjustment alongside other effects in the same confirmation and receipt. An effect-specific modifier to a Boon does not change that adjustment.

### Effect results and pending uses · Companion 207 and Foundry 0.15.233

- Both apps retain the names of a Bane or Boon and its modifiers with that effect. On X with If Success or If Failure checks the matching outcome for each recipient. A successful Damage result cannot make a failed Delayed Bane succeed.
- A referenced Tag can leave N open inside Cumulative. TXT import, Reaction checks, Fortune and Misfortune respect that choice. Explicit values still have to match. Repeating the same modifier on one effect requires cost review under the [approved ruling](RULES_REVIEW.md).
- Companion waits for the GM to finish due former combatants’ effects before refreshing the next combatant or recording their start-of-turn effects. The GM sees outstanding targets and selections separately from completed history.
- Resolve in the turn prompt opens the only due use directly or lists just the uses due there. The sheet keeps all pending uses and shows which numbered delays are ready or how many turns remain.

### Former Initiative positions and Tag bindings · Companion 208 and Foundry 0.15.234

- **Tag Variables.** Compare bound nested Tags using the selected definition and completed child variables. A reference can leave N open through Cumulative and Delayed. The effect being scheduled still requires its own number. On older rolls, If Success and If Failure use the matching condition result per recipient when unique. Leave ambiguous results to the GM.
- **Delayed N and Delayed N X.** Resolve crossed former positions in round order, then Initiative and tie order. Foundry keeps the current chat reference on Combat until the preceding application and its immediate follow-up finish. Start of Turn then records the incoming effects once. Numbered Pending Uses show readiness or turns left. Freeform delays keep their declared timing.
- **Companion GM review.** Show the original Damage Tag, stored total, die adjustments, critical choice and degrees. Keep unavailable recipients separate from outstanding targets and completed history. Recheck the recipient IDs on confirmation without charging or applying the Skill again.

### SRD Edition 43 · Companion 209 and Foundry 0.15.235

- A Skill with [Delay] offers **Immediately** or **Delay**. A delayed use records **On Use** or **On Resolution** for targets and selections. Pay and roll once, resolve Critical effects immediately and allow Reactions at release. **Release Skill** is free even outside the user's turn. Existing voluntary delays lose their deadlines. [Delayed N] still waits for the caster's turn count.
- Choose one compulsion for [Compel] at the declared selection time. All recipients share it, including substitutes through [Interpose]. [Compel X] keeps its specified compulsion.
- Keep the declared recipient and selections through a delay. At resolution or application, fail only the effects for recipients still absent. Count a removed caster's turns at their former Initiative position.
- Companion tracks temporary [N Free] uses by combatant and Skill. Spending the allowance survives a new stunt or round until that combatant starts another turn.

### Delayed Skill resolution · Companion 210 and Foundry 0.15.236

- Both apps apply Blind on deferred rolls only when the effective range allows another target. A sole [Self] or a binding [Self Only] excludes that penalty.
- Companion keeps a removed caster's paid [Delay] in the Combat Tracker under **Delayed**. The GM can release it without spending AP or advancing the turn. [Delayed N] keeps its former Initiative slot. The GM sees the original roll and compulsion or chooses deferred targets, conditions and compulsion before Reactions. Record each recipient's outcome with the GM after Reactions.
- Rejoining with the same Character in the same encounter restores its targeting identity. Hosted play requires the original seat. Each departure syncs separately. Numbered Enemy copies stay distinct.
- The effective Tags at payment determine target limits and Environmental Zone eligibility. Each paid roll keeps its own Reaction window, including earlier uses resolved out of order. Only the linked [Unreducible] Tag grants immunity to reduction.

### Combat and editor corrections · Companion 211 and Foundry 0.15.237

- During tracked combat, a deferred Skill with no eligible targets offers **Record Failure**. Recheck eligibility before accepting. A valid target still requires the normal declaration. Foundry distinguishes an empty scene from a list filtered by eligibility.
- Companion retains paid delays and scheduled effects at the former Initiative position when a combatant fails Recovery critically or a Summon leaves. The GM sees adjusted Final Degrees of Success for each remaining recipient. Missing recipients count as failures for Reactions.
- Shared Combat keeps the next Deployment confirmation disabled until the previous command finishes. Live browser verification waits for the deployed Worker version to serve two consecutive requests.
- The private editor restores **Saved** when a change is undone before autosave and the draft matches the saved revision.

### Delayed Skills and draft safeguards · Companion 212 and Foundry 0.15.238

- Former caster resolution shows separate GM outcomes for each effect. The server rechecks the original Remove selections, locks failures for missing groups, and uses per-effect results for Reactions.
- Record Failure on a targetless release allows eligible After Resolution responses and counts for failure-based Flaws. No recipient is added.
- Foundry refreshes open delayed declarations on scene recipient changes. Buttons prevent repeat submissions while allowing validation to keep an action disabled.
- The private SRD editor writes queued edits in revision order, warns before leaving with a save in progress, and refreshes the status when a chapter rename is undone.

### Delayed Reactions and draft recovery · Companion 213 and Foundry 0.15.239

- Foundry lets the GM finish a delayed Skill after its unlinked caster token is deleted. The card retains available targeting information and can trigger Reactions without making the former caster selectable.
- Companion carries confirmed Defense and Support adjustments into the unresolved parent Skill. A failed Compel retains its own outcome even when another effect succeeds.
- Both apps keep failed effects for absent recipients separate from resolved effects. Companion uses those failures when checking Flaws.
- The private editor reconciles an interrupted save before retrying an undo. Structured Definition and ordinary Tag fields share the same draft.

### Deferred Interpose and missing targets · Companion 214 and Foundry 0.15.240

- A delayed Reaction that chooses targets on release offers Interpose when it has an Opposition Tag and can still replace a pending recipient. Successfully opposing the initiator redirects all pending targets. Preserve earlier selections and completed effects.
- In local and hosted Companion combat, removing the combatant holding another responder's completed record transfers it to a surviving combatant. The adjustment stays with the pending Skill without reopening the Reaction.
- In Foundry, use **Edit Targets → GM Correction → Fail Remaining Selections** when an Environmental Zone disappears, even before the first Remove selection resolves.
- The private editor saves a correction queued while the server was rejecting an earlier invalid draft. A conflict with another revision still requires review.

### Effect resolution · Companion 215 and Foundry 0.15.242

- Interpose preserves the original recipients until Opposition resolves. Successful Opposition redirects the affected pending targets, including all pending targets when opposing the initiator. Keep the original selections. A successful Resuscitate at zero can clear Defeated below the threshold without healing Damage.
- In Companion, each Remove selection uses its own adjustments. Hidden affects Opposition and Support. Compel retains its original Tag for modifiers. Failed Move shows the signed result and offers no destinations.
- Resolve Recurring Damage and Regenerate Recovery separately on application and at the start of a turn. Companion keeps pending applications through a reload and waits for Reactions before confirmation. Failed effects leave Damage unchanged. A successful zero Damage event can still trigger a Flaw.
- Wait for the final Stamina or Health outcome before offering success or failure Flaws.

### Condition and targeting review · Companion v.217 and Foundry 0.15.244

Approved against SRD 44, Banes & Boons, Restriction Tags, Negative Final Degrees of Success, Reaction Skills, Range Tags and Environmental Effects.

- Recheck the acting entity's applicable restrictions and Disable before a new use, including manual use and automatic Reactions. Keep paid resolutions accessible. Suppress Passive benefits while disabled. Preserve inactivated Boon Magnitudes and omit them from use and cost calculations. Environmental Boons are exempt from Inactivate.
- Only successful opposition contributes to the trigger. An unsuccessful result against the initiator must leave a recipient's successful result available. A successful zero still qualifies for Interpose.
- For a numeric Range Tag in tracked combat, an unknown distance to another participant cannot prove eligibility. Maintain free movement outside mapped Zones.
- Track Compel by application and turn. Keep same-turn actions across dismissal and recall, then clear them at turn end. Track fulfillment of Environmental Compel separately from reducing personal sources. An earlier action never reduces a later application.

### Combat conditions · Companion v.218 and Foundry 0.15.245

Approved against SRD 44, Reaction Skills, Restriction Tags, Ignore, Environmental Zones, Independent Skills and Banes & Boons.

- Check Disable before every Reaction offer and launch, including Automatic Skills without conditional Tags. Offer an optional Reaction with printed Ignore when omitting a responder restriction is legal. Require the explicit declaration and show its credited penalty before rolling.
- In Foundry, an inactivated Boon leaves its Magnitude unchanged. Complete the paid effect or due application once, with no incoming application or follow-up task. Protect Current Magnitude in Edit Source and recheck it on Save so a new blocker cannot be bypassed.
- In Companion, recompute suppression and conditional Passives from the occupied Zones for each participant and Independent before checking targets, costs or Reactions. Save personal effects separately so moving or changing coverage cannot leave the previous Zone in force.
- Spend 1 AP to reduce Disable from an eligible parent or Independent pool. Offer a choice when both can pay. At End of Turn, reduce eligible sources even when a stronger permanent or environmental source masks the change to the combined Magnitude.

### Reaction declarations · Companion v.219 and Foundry 0.15.246

Approved against SRD 44, Reaction Skills, Ignore, Restriction Tags, Flaw Tags and Banes & Boons.

- Offer a Reaction with [Ignore] when an explicit omission makes the trigger, targets and payment legal. Keep applicable restrictions whenever possible. Show the credited penalties, require the player to declare the omissions and validate the declared Skill again at payment. Preserve Trigger Tags, range, Disable and the prohibition on combining [Automatic] with [Ignore].
- After previewing a waiver of depleted Charges, still require available AP or an eligible free use. In Companion, an unfunded option must not pause Guided combat.
- In Foundry, Inactivate prevents application and its follow-up tasks. Preserve successful resolution events for [N On Boon] and matching [N On X] Flaws at 0 or more Final Degrees of Success. A scheduled application does not repeat that event.
- In Foundry, offer the AP reduction for Disable only when an active personal source can be reduced. A stronger permanent or environmental source can mask the reduction without preventing it.

### Reaction eligibility and costs · Companion v.220 and Foundry 0.15.247

Approved against SRD 44, Damage & Defeat, Reaction Skills, Skill Stunting, Restriction Tags and Boon Rules.

- Recheck Defeated before a Reaction roll, including manual sheet use. Only a Reaction with both [Automatic] and [Innate] can be used while Defeated. Existing paid rolls remain resolvable.
- A Reaction on Cooldown or out of Charges can prompt only when a legal [Ignore] declaration and payment are available. [No Stunt] prevents adding [Ignore] but still allows a printed [Ignore]. [Automatic] allows neither.
- For [Use N X], reduce every eligible source at payment. Recalculate the effective Magnitude for previews and receipts after excluding depleted sources. Keep Static baselines intact.
- Foundry shows an available [N Free] use as Free Use · 0 AP. When the last use is spent, show the payable AP cost or stop offering the Reaction if it cannot be funded.

### Manual Resolution · Foundry 0.15.248

The chat card and resolution prompt show the available outcomes in one row of equal-width buttons with 6px gaps and a minimum height of 32px. When Mixed is unavailable, Failure and Success each take half the available space. This keeps both views consistent in standard Foundry and Carolingian UI.

### Defeated rolls and cost previews · Companion v.221 and Foundry 0.15.249

Approved against SRD 44, Damage & Defeat, Independent Skills, Reaction Skills, Skill Stunting and Boon Rules.

- Defeat prevents new voluntary rolls, including Actions, Expertise, Untrained rolls and Stamina. A Free Use changes the cost only. A non-Autonomous Independent cannot act while its parent is Defeated. Preserve Defeated Health, [Automatic] [Innate] Reactions, [Autonomous N] acting independently and resolution of previously paid Skills.
- Foundry rechecks eligibility before rolling, including after a payment choice. Stamina cannot grant AP while Defeated. A recovery expires unclaimed manual Stamina awards from older builds that lack an eligibility check. Keep applied receipts, verified rolls and the separate turn checks.
- [Use N X] previews and receipts show the effective Magnitude before and after payment, including [X Activation]. Exclude depleted sources from the calculation and preserve Static baselines.
- Both Reaction dialogs distinguish **Requires Stunt Ignore** from **Requires Ignore**. Declare the omission and review its penalty before rolling.

### Edition 45 · Reaction targeting and Restriction names

- Check each event-wide requirement independently. A selected recipient must personally satisfy every applicable recipient restriction. The same entity can qualify as the initiator and a recipient, but still occupies one target slot.
- For [Defend], [Oppose], [Support] and [Interpose], choose a role when both are legal and the scope differs. Initiator covers the pending recipients. Recipient covers only the selected recipient. With both [Initiator Only] and [Recipient Only], require both qualifications and allow either role. [Automatic] uses Initiator when both qualify and always declares a legal Interpose without prompting. Only successful Opposition redirects the affected targets. An initiator interposing for an individual recipient does not broaden that Opposition.
- Keep the role with the declaration through nested Reactions, delayed releases, reloads and hosted play. GM corrections in Foundry rebuild the pending links. Successful Opposition is still required to redirect effects.
- Keep the portable IDs of [Initiator Only] and [If Initiator X]. Refresh official links, restriction bindings and legacy text imports while preserving custom Tags, Skill names and variable values. For pending rolls, verify the linked Restriction on the declaring Skill or the stored roll card before translating an old name.

### Edition 46 · Interpose and Reaction results

- When one [Interpose] replaces multiple recipients, apply that Skill's Opposition once at its highest successful Final Degrees of Success among the merged recipients. Resolution order has no effect. Separate Skills contribute independently.
- Keep each adjustment on its original target until a replacement succeeds. If a delayed guard has already received the effect, keep successful Opposition on the pending recipient and leave the guard's receipt intact.
- When [Interpose] changes the target of another Reaction in Foundry, update that Reaction's links to the original trigger with the replacement. Preserve its role, selections and unaffected recipients.
- Match [On X] and [When X] independently for custom Source and official Initiator Restrictions on the same Skill. Translate legacy names on roll cards only with the matching official Tag key from before Edition 45.

### Edition 46 · Reaction eligibility, combined effects and Autonomous AP

Owner-approved corrections in Companion v.225 and Foundry 0.15.257 follow Reaction Skills, Trigger Tags, Restriction Tags and Independent Tags.

- For [If Success] and [If Failure], consider only Trigger Tags that matched the event. A nonmatching broad Trigger Tag cannot make an unrelated effect qualify an individual recipient.
- [If Recipient X] and [If Initiator X] require a present participant. Retain failure outcomes for missing participants. Keep private conditions reviewable and include nonselectable participants when checking conditions.
- Preserve [Recipient Only] scope when [Interpose] redirects [Support] to the original initiator. This prevents a recipient adjustment from spreading to the entire event.
- Resolve Opposition and [Support] separately when combined on one Reaction. In Foundry each uses its own successful receipt. Companion applies both from the same adjusted roll. One roll still has one cost.
- When an older Foundry roll proves that a custom and an official Restriction shared the old Source spelling, keep both matches for [On X] and [When X].
- Clear a departing Summon's own AP immediately, including on redeployment. Leave the owner's pool and the record of this turn's grant intact. Under Edition 54, keep up to N AP at the end of the owner's turn. Allow retained AP to fund Reactions. Add N once on the first eligible turn start, deployment or recovery during that turn. Keep this record in the encounter or Foundry Item flags so recall, repeated recovery and reloads cannot refill AP. Deployment Round grants none.

### Edition 46 · Independent placement, Summon and movement

Companion v.226 and Foundry 0.15.258 follow Deployment, Independent Tags, Movement, Flaw Tags and Start of Turn.

- During Deployment, [Summon] is optional and [X Summon] starts removed. A [Detached] Independent may choose any Combat Zone. Other Independents deploy in their owner's Zone.
- In Foundry, the pin beside Health on the owner's Independent row and on the Independent sheet shows Place Token, Summon or Unsummon. Keep the Token HUD Zone indicator read-only on mapped scenes and clickable for authorized users on unmapped scenes. Resolve clear drops from the map and ask for a Zone on ambiguity. Respect the saved deployment and find space when restoring a missing token. Scene setup and token restoration leave costs, Flaws, [Revive] and AP untouched.
- On the owner's turn, check the owner's [X Summon] requirements and show the cost and applicable [When Summon] Flaws. Apply them once on a successful Summon. Unsummon is free. Suspend targeting, actions and effects while removed, including already-open effect prompts. Preserve timed applications, [Revive] and the once-per-turn [Autonomous N] grant.
- Manual movement of a [Detached] [Summon] can redeploy it to a different Zone. Keep the original deployment until confirmation succeeds. Do not trigger Move or charge its AP for Redeploy. An ordinary legal adjacent Move still costs 1 AP and allows Reactions. [Stationary] permits only Redeploy. Keep forced movement and Skill movement separate. In Foundry, allow free movement on unassigned ground and remember the previous Zone for [Stationary] when reentering.
- Keep Foundry chat receipts compact and payment details expandable. Apply spans the turn review at first display and after dragging. Closing the review preserves outstanding requirements. Completed prompts close automatically.
- Companion precaches the application, shared rules and vendor scripts together for offline play and updates.

### Edition 47 · Summon Flaws and event receipts

- Award [N Per Summon] at N × 10 FP and [N While Summon X] at N × 5 FP. Keep [N When Summon] at N × 50 FP and [N When Summon X] at N × 10 FP. All four allow purchased Static Magnitude 0. To earn BP, purchased Magnitude or N must reach 5. The general versions require two qualifying Skills on the sheet. An X version requires its selected Skill.
- Restrict X to [Independent] [Summon] Skills. Bind a unique legacy name to its Skill ID. Preserve IDs through renames and remap them with copies. Flag missing or ambiguous selections. Changing N does not allow another copy. Exclude both inheritance Tags in either selection order and flag existing conflicts without removing them.
- Derive temporary increases from the current deployment. Count each qualifying Skill once, preserve reductions across Unsummon and apply the delta even to a Permanent Bane. In the Summon preview show the net Static Magnitude change once per Flaw, including temporary increases. A redeployment counts again for both applicable When Summon Tags. Restoring a token and configuring a scene cause no event.
- Apply verified N On and N When occurrences once. Check [N When X] at use. Preserve the Skill and its Tags, checking whether outcome-based Flaws are active when the outcome is known after Reactions. Check incoming effects and Summons at application. Include successful effects with zero Final Degrees of Success. Show the Flaw, trigger and Magnitude change in a collapsible receipt. In Companion, keep history together under Flaw Events on Flaws. Keep Declare a Flaw Event for unverified occurrences, including ambiguous mixed results. Neither temporary Tag creates an event.
- Label a When Summon receipt with the accumulated increase alone, for example, “Accumulated +7”. On the Companion tracker, announce new committed Flaw receipts once for the GM or the player controlling the affected combatant. Opening a sheet or reloading the encounter must not replay history.
- Warn before a full JSON import about inheritance and Summon conflicts, naming the affected Flaw and Independent where applicable. Allow import for repair.
- Check an Independent's own Flaw bindings against its local Skills and the owner's [Shared] and [Shared Only] Skills in the editor, import preview, automatic events and deferred outcomes. Use the owner's choices for inherited Flaws. Require an explicit choice for ambiguous names before applying an event. Keep those shared investments on the owner's Build tab. A missing or private parent Skill still needs review.
- Copy related entries together. Redirect When X and Summon bindings to the copied Skill ID and name, including references inside an Independent to its parent's shared Skills. Preserve bindings outside the selection even when importing part of a full backup. Isolate separate source sheets with identical IDs. When the destination already contains a selected Skill, preview its explicit binding against the incoming copy.
- Offer accessible library Skills in standalone Flaw editors. Use these Skills for suggestions and current names without adding them to the edited build. Keep missing or ambiguous choices visible for review.
- For standalone library copies, change only the copied root IDs and their references. Keep local child IDs and whole-sheet internal IDs intact.
- After a rename in either app, show the current bound name on the owner and Independents in the same save, including [N When X Success] and [N When X Failure]. In Foundry, look up pending Improvement names by Skill ID on both Build tabs. Fall back to the recorded name if the Skill is gone. Check prompted shared Reactions against the owner's current Improvement status, including on Criticals. Use the responding Independent's other play state. Refresh its own Health and Build marks when the owner marks, clears or resolves its Improvement.
- Record the triggering rule with committed Companion Flaw receipts so later Tag changes preserve the original explanation. Read existing receipts using their saved binding or the available Tag and trigger details. Keep pending rolls compatible.
- Apply shared Skill Improvement marks on the owner, even when toggled on an Independent. Refresh open Independent play sheets when the owner changes shared Skills, marks or inherited Flaws. Preserve each recipient's own state and any unsaved drafts. Allow inherited When X Flaws to bind [Shared Only] Skills by ID.
- For Group and Assisting rolls use the designated roller's Skill when the invitation becomes a result. Respect Critical choices. Wait for all applicable results, including every declared Remove selection. An unavailable selection recorded as failed is a failure. Environmental Zones only need the effects they can receive.
- Keep [Shared Only] Skills and [Inherited Only] Flaws on the owner's Build tab and the Independents' play lists. Show ordinary [Shared] and [Inherited] entries to both. Keep a single parent entry, Skill Advancement record and investment. Use each recipient's own Magnitude. Require at least two Independent Skills for inheritance BP. Block inheritance Tags on subordinate Flaws and flag existing violations.
- Withhold BP for known invalid Flaw Point allocations. Keep manual rulings on unknown costs. Flag duplicate Summon bindings and suspend conflicting copies until corrected. A uniquely matched name and the corresponding Skill ID identify the same selection.
- Expanded Skills and Flaws show points and total after the description. Include Current Magnitude only when it differs from Static Magnitude. Only when modifiers apply, show a divider followed by Base, each signed contribution with its source, and Adjusted. Allow the row to wrap on narrow screens.

## Combat and Flaw corrections in Companion v.232 and Foundry 0.15.265

- **Recovering from Defeated and Independent Tags.** Exclude removed Independents from Reactions. Clear the removed Summon's placement and recalculate [N Per Summon] and [N While Summon X]. Keep accumulated [N When Summon] and [N When Summon X] increases. A legal [Revive] deployment clears the recovery lock, Damage and Defeated together.
- **Transferable.** In local and Shared Combat, check each participant's actual Combat Zone, including a Detached Independent's separate placement. Exclude unsummoned participants in the picker and recheck both placements before charging AP.
- **Flaw Tags.** Keep saved Universal selections distinct from custom Skills named Health or Stamina. Treat Independent Health as Universal Health for [N When X] and its Success and Failure variants while preserving the Independent's Improvement identity.
- **Group and Assisting Skill Rolls.** Recheck expended Rewards and lost attachments when collecting contributions, finalizing and rolling. These rolls happen outside combat, so an Independent's deployment does not limit contributions.

## Edition 48 · Expertise, Group rolls and Independent transfers

- Non-combat tasks use relevant [Expertise] Skills or the Untrained fallback, including during combat. Other capabilities can make a roll unnecessary. Preserve separate uses such as Health during Rest.
- Group and Assisting rolls take place outside combat. Foundry checks the same eligible [Expertise] Skills on the client and GM, including Independent contributions. A Character contributes once. Number duplicate eligible names within the same owner. Keep the bound IDs and show the same numbering in Flaw choices.
- Group rolls use the lowest adjusted contributed total, including Untrained and ties. With 80 and 25 the total is 25 + 16 = 41. Assisting rolls still use the initiator. If a contribution becomes unavailable, show the Character and Skill, clear the stale result and require a replacement or withdrawal.
- Removal blocks direct Reaction use and combat transfers as well as queued responses. A Defeated Independent still in combat can use [Automatic] [Innate]. Show the recovery lock before asking where to Summon unless [Revive] allows redeployment.
- A transferred Independent keeps its placement or removal, including recovery locks. Update temporary Summon bonuses for both owners without adding a Summon event. Preserve accumulated bonuses.

## Exchange previews and Foundry combat participation

Owner-approved behavior for Companion v.234 and Foundry 0.15.268 keeps scene setup separate from combat actions.

- Sort Skills and Flaws naturally by name in both apps' import and export choices and previews, including nested entries. Keep folders, categories, identifiers, bindings and serialized order intact so a display change cannot change an import.
- Apply turn, AP, movement, Zone distance and Reaction checks to participants in the running encounter on the viewed scene. Keep ordinary permission checks. Outside combat, allow free positioning, rolls, explicit recipients and sheet management. Moving a token alone cannot trigger Summon costs, Flaws or recovery.
- Use the same roster for target selection, automatic expansion, Reaction offers, corrections and GM application. Use the tracked token for linked sheets. Recheck participation and selections before rolling. Retain the existing Manual Reaction setting for optional prompts.
- Placing an Independent token does not grant combat participation or Autonomous AP. Offer Deployment to late arrivals and keep it accessible in the tracker. Reuse an existing deployment on rejoining the same encounter.
- Allow transfers between eligible recipients outside combat, or within the same assigned Zone of the same encounter. Check again when the transfer completes so a move or roster change cannot invalidate a paid transfer.

## Late arrivals and combat participation

The owner approved the following behavior for Companion v.235 and Foundry 0.15.269.

- Action Points are available only during combat. At the table in Companion, players track combat themselves. Keep AP adjustments and Stamina for AP available. Charge [Action] and [Reaction] as usual, including Tag exceptions. [Universal] costs no AP. Only manual [Expertise] rolls offer **In Combat** beside Roll Mode, initially unchecked. Preview and spend AP only when checked. Apply other costs either way. Companion Local and Shared Combat and Foundry determine participation automatically. Outside tracked combat omit AP costs, awards and refunds.
- Fresh and returning participants start at zero AP, including their Independents. Clear AP on departure and at combat end. Keep identity, placement and resources when reconnecting to an ongoing turn. A token change alone does not end participation.
- In Companion, a late arrival and their Independents must complete Initiative and Deployment before participating. Exclude them from targets and Reaction offers, including [Automatic], and check again before charging for a Skill.
- In Foundry, an [Interpose] replacement stays bound to the triggering encounter. If the interposer leaves before Opposition is recorded, check for their return at resolution. A missing recipient fails the outstanding effects.
- Outside combat, Place Token can reuse a token hidden by Unsummon at the selected location without Summon costs, Flaws or recovery. Respect ownership and GM visibility. Close expired turn prompts when a participant leaves.
- On mapped scenes, calculate available Deployment Zones and the occupied Zone exception from the mapped Zones. [Detached] can choose any mapped Zone. Unmapped scenes retain five Zones.
- Group and Assisting rolls are available to nonparticipants. Revalidate at contribution, finalization and rolling. Disambiguate colliding names after combining the Character, Independent and Untrained choices.

## Combat transitions in Companion v.236 and Foundry 0.15.270

- Bind a successful [Interpose] to the interposer's original token even if it is deleted before Opposition is recorded. Never redirect the hit back to the original recipient or to another token for the same Actor.
- During Foundry's Deployment Round, reset a fresh arrival's AP and Independent pools to 0. Return to any missed placement before reviewing free uses or advancing the round, including when the new Initiative slot has already passed.
- In Companion, when the current combatant leaves and a late arrival is next, defer start-of-turn effects and [Autonomous N] until the arrival deploys. Grant the AP once.
- In offline and Shared Combat, keep treating additions as late arrivals while everyone remaining is waiting for Initiative.
- On rejoining the same Foundry encounter, restore an Unsummoned Independent's hidden state even if Place Token made it visible outside combat. Preserve GM visibility choices and avoid repeat costs.
- Refresh Group and Assisting roll controls on open cards and prompts as combat membership changes.
- Disable Untrained Skill Rolls during Foundry's Deployment Round, including rolls opened before combat. Restore availability once Deployment ends or the Character leaves combat.

## Turn order and open combat controls in Companion v.237 and Foundry 0.15.271

- A departed caster's delays belong to the encounter. Transfer the entire queue if its temporary holder leaves, including while nobody has the turn. After Initiative resumes and arrivals deploy, handle any crossed former positions once, before the first turn starts. Preserve declared recipients and selections.
- Keep Round 1 open when a participant leaves while another still needs Initiative. Review free Deployment uses before any granted Surprise turns.
- If an unlinked interposer's synthetic Actor and payment receipt disappear, the original author can ask the GM to review the existing Reaction. Verify the parent selection and ownership of the surviving base Actor. Never apply automatically from the base Actor's receipts.
- Reset AP for fresh Foundry arrivals, including Independents, before the late Deployment prompt. Preserve same-encounter placements and earned AP. Refresh resource locks and Untrained controls on open sheets, and close expired placement prompts. An Unsummoned Independent needs to deploy before making an Untrained roll in combat.
- Keep eligible Group and Assisting contributions selected. Require a new choice if the selected Character leaves the eligible list. Refresh participation requests while open, including disconnects, and disable sending an empty selection.
- After returning to a missed placement, Next Turn goes through the GM's end-of-Deployment review again. Check for any further missing placements, hidden participants and free uses before advancing.

## Returning to combat and keeping roll choices current

- **Combat Rules · Initiative and Stamina.** A combatant gets one turn per round. Rejoining the same encounter at a lower Initiative preserves earned AP and skips a turn already granted in that round. In Foundry, identify the placed token within its scene and encounter so a second token for the same Actor can still act. In Companion, use the returning Character's encounter identity.
- **Deployment.** Companion remembers both spent and passed free uses by participant, Independent and Skill through repeated departures. A new encounter starts with fresh choices.
- **Targeting and Selections.** Resolve outstanding ordinary rolls before removing their initiator in Companion. Keep payments, targets, selections and completed recipients intact. Delays that can transfer to the GM continue through removal. In Shared Combat the room retains the pending queue while empty. Resume at the former Initiative positions when combatants return. End Combat clears the queue.
- **Group and Assisting Skill Rolls.** In Foundry refresh open dialogs and card actions when ownership, Characters, Skills or applicable effects change. Keep a valid choice. Leave an invalid Skill choice blank until a replacement is selected. Newly eligible Players remain unchecked in an open invitation.

## Expertise and Untrained Skill Rolls · Edition 50

- In both apps, Expertise has no targets, range, Roll Context or deferred target choice. Use ordinary adjustments and Difficulty. Ignore selected tokens and targeting penalties, including for Independents and delays. Reject explicit targets in Shared Combat.
- In tracked combat use the roller's turn and ordinary 1 AP cost. A delay retains its die, immediate Critical choice and payment. Start Reactions on release. For Reactions alone, use the roller as the recipient. Check the Reaction's range and restrictions, apply successful Support and Opposition once, and use the final outcome for Flaws.
- Foundry uses those rules for Untrained rolls with base 25. Include general effects and exclude Skill and Tag bindings, stunts and Improvement. Group and Assisting use the same totals on initial selection, edits and refresh. Only the actual roller triggers outcome Flaws. Companion leaves Untrained, Group and Assisting rolls at the table.

### Expertise costs, results and Reaction ownership

- Outside combat, [Expertise] costs no AP, including with [Exhausting N]. Apply Charges, Uses, Boon costs and Draining once when the Skill is used, whether immediate or delayed. Show adjusted Final DoS for completed tasks, including [Weak] and [Minimal]. Keep the initial roll available.
- Preserve paid uses while staging and when undoing a staged addition. At combat start or first late entry, expire the participant's earlier unresolved Skills, effects, applications, Critical choices, Reactions and dependent Flaw checks. Include Independents, imported sheets, [Expertise] and older records. Keep applied conditions, current Magnitudes and all paid costs including spent Charges. Entry does not end the scene.
- A participant leaving a running encounter keeps their identity and costs. The encounter retains paid delays, related Flaw checks and scheduled applications once, counting former turns in Initiative Order. Show the original roll and adjusted Final DoS before recording a former caster's targetless outcome. Apply the matching Flaw once.
- At combat or scene end, include former participants in cleanup unless already cleaned up or now in another encounter. Warn in the existing confirmation when unresolved work will be lost. An expired use cannot be released or applied. Keep Foundry chat history readable and allow expired or orphaned cards to be deleted.
- For Foundry Group and Assisting rolls, show the roller's non-AP costs privately. Only the designated roller's Skill sets timing. Roll and pay once, resolve Critical effects immediately and check outcome Flaws on release. [Delayed N] has no turn clock outside combat.
- Foundry Pass and Pass All apply only to the optional offers controlled by the user at submission. Keep separately controlled Independent offers available, including through GM handoff.
- Foundry checks eligibility for Group and Assisting contributions on selection, refresh and confirmation. Apply the actual roller's non-AP costs in the same transaction as the result. Contributors who only supply a total and the built-in Untrained fallback spend no Skill costs.
- If a Player reconnects during an optional Reaction, recheck the GM's fallback when the Player can see the prompt and before the GM acts. Keep GM control for genuinely hidden offers and [Automatic] Reactions.

### Edition 54 · Reference links and responsive prompts

- Show each [Autonomous N] Independent's AP and its own threshold N on sheets, in combat and on applicable Foundry token bars. A turn can start above the threshold. Leave other Independents' AP sharing unchanged.
- In both readers and Reference descriptions, respect explicit links and exact names first. Link printed examples using the importer's variable matching, including nested names and singular forms. Keep their original text. Narrow by context or offer the applicable definitions. Return to the original passage.
- In Companion, read the local roster and Zones together. In Foundry, share gameplay calculations within a synchronous operation, render prompts from the Chat Card controls and combine repeated redraws. Check current state and permissions on submission. Retain full backup validation at the import and export boundaries.

### Editions 55–56 · Independent deployment

- Preserve the Independent's AP and the owner's record of this turn's grant separately. In Local and Shared Combat, transferring a removed Independent moves the pool and cancels any grant owed by the former owner. Recheck entitlement when the recipient deploys it. Block AP edits while removed.
- Show retained AP and new grants separately. Include excess AP from removed Independents in End of Turn without applying their other turn effects.
- During Deployment, keep each [Detached] Zone in sync until the player chooses a separate Zone. In Foundry, place deployed tokens with the deployment receipt. Reuse existing tokens and have the active GM handle creation for players without permission.
