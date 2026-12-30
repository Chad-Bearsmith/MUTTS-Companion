# MUTTS development roadmap

The Companion remains an independently usable, offline-first PWA. The planned FoundryVTT game system shares the MUTTS rules code and official catalog with the Companion. The owner approved the package boundaries and the Phase 1 baseline at Companion build `[v.39]` (commit `4c7122c`). Each subsequent milestone is reviewed separately. Companion fixes, playtests and feature releases can continue between migration changes.

Build `[v.43]` removes Companion content packs and sheet-layout authoring. The baseline below records the earlier release.

## Companion [v.194] and Foundry 0.15.221

Tracked Actions and Reactions require legal targets at declaration or deferred release. Guided and Assisted encounters open grouped Reaction decisions automatically. Passes apply per combatant and timing window. The decision closes when no eligible responses remain. Both apps show linked results and reserve manual opposition and support fields for Manual mode and untracked play.

Interpose previews the replacement on the opposing Reaction, preserves completed recipients and keeps the original [Remove] selections. Only unavailable picks fail. Foundry separates GM corrections from Interpose, centers the settings gear and schedules fully specified delayed conditions directly when the clock is unambiguous.

## Companion [v.193] and Foundry 0.15.220

During tracked Deployment, AP stays at zero and only authorized Deployment choices are available. Regular movement waits for Start of Turn. Companion keeps a pending GM Critical tied to its payment and original participants, preserves valid Free funding for No Effort and records the result of each Remove selection. Foundry checks Automatic Self Only against the acting token, settles reserved Critical costs once and updates paid Move controls after a position change.

Recurring and Regenerate events have their own message IDs. End Turn returns to the original effect controls. A failed effect records the Final DoS without changing Damage. Pending events from 0.15.219 remain resolvable.

## Companion [v.192] and Foundry 0.15.219

Combat Settings groups the three Reaction modes by the turn controls in Companion and in the Foundry tracker. Hosted encounters store the host's selection in Shared Combat. Paid Moves and Skill rolls can be resumed while nested Reactions resolve. Foundry keeps the Move window available beside the response, handles unassigned ground on mapped Scenes and positions Zone indicators above Initiative controls in the Carolingian carousel.

## Companion [v.188] and Foundry 0.15.215

The combat review covers Reaction Skills, Trigger Tags, Restriction Tags, Range Tags and Interacting with Environmental Zones. Both apps match recorded movement and Skill declarations to the effective Trigger Tags, check the initiator and recipient restrictions, and prevent a Skill reacting to itself or twice to the same recorded event. Each declaration has one event identity across its targets and effects. For an unrecorded event, players can explicitly choose participants or resolve at the table. [Automatic] expands a known event to its eligible participants. Range for [Remove] can match any occupied Combat Zone of an Environmental Zone.

Companion offers five full-width destination choices for [Move]. Cancelling the movement prompt leaves the paid use pending. In Foundry, [Move] follows the selected token through resolution, including linked copies. Edit Targets preserves the paid declaration, with separate Interpose and GM Correction controls. MUTTS Zone Setup marks unassigned ground and overlapping Combat Zones on the Scene and lists the affected Regions. The preview samples the map at elevation 0. Actual movement uses the token location and elevation.

## Companion [v.186] and Foundry 0.15.212

The owner approved one adjacent Combat Zone per regular movement declaration so that players can react between steps (Combat Rules, Movement). Each attempt costs 1 AP, including a step prevented by Immobile. Moving within a Zone is free. A [Move] effect lets the user choose up to Final DoS divided by 25, rounded up, in a single resolution. Preview the resulting Zone and any Immobile reduction before confirming. Environmental Zone membership follows the position and active coverage automatically. The owner retired manual occupancy overrides to avoid stale effects after movement.

Companion shows five Zones above Initiative Order in local and hosted combat. Use the overview or the combatant’s Zone button to move. Edit sides for allies and opponents. Tracked AP and Defeat Recovery rolls share the Start of Turn tasks, including after reopening. A Character can participate in one tracked encounter at a time. Returning Characters retain compatible library edits. Conflicts that cannot be merged safely keep a separate Combat Recovery copy.

In Foundry, use Scene Region controls → MUTTS Zone Setup to preview columns or rows or assign existing Regions. Setup samples existing coverage at elevation 0. Ambiguous drops ask for a Zone. The Combat Tracker, Token HUD and Carolingian UI carousel show positional Zones on mapped Scenes. Drag the token to move. On unmapped Scenes, use those same controls as pickers. GM corrections bypass movement costs and triggers. End of Deployment waits for the last free Skill to resolve or be deferred.

Both apps check known range, side, conditions and recipient limits at declaration (Targeting, Range Tags and Multiple Targets). Show Ineligible explains exclusions without requiring private information. Unknown facts remain table decisions. Independent deployment and movement respect Summon, Detached, Anchored, Stationary and Revive. Confirmed cleanup deactivates [X Activation] Boons on owners and Independents while preserving ordinary [Activated] Passives.

## Companion [v.185] and Foundry 0.15.211

The approved combat review covers Deployment, End of Deployment, Start of Turn and End of Turn (Combat Rules, Deployment, Surprise and Action Point Threshold). Closing a required start prompt keeps the turn pending. End-of-turn AP reductions, Disable and fulfilled Compel changes wait for confirmation. Confirmed Skill and effect resolutions stand independently. Companion uses the same checks in local and hosted play. Foundry uses the native tracker and retains manual map token placement.

Companion simplifies Initiative entry, centers swapped D100 results above the number and limits play actions on library Enemy templates. Both systems use compact Activate and Manage controls. Only Companion retains manual Deploy. Tracked delayed effects support standard turn timing. Custom triggers still require table adjudication.

Coverage includes Deployment choices, occupied zones, Independent placement, turn receipts, AP retention, delayed Skills, hosted permissions, mobile layouts and offline updates. A disposable Foundry v14 Build 371 world exercised Deployment, cancellation at 8 AP, confirmation at a threshold of 5 and reopening Start of Turn.

## Companion [v.184]

The owner approved one Initiative prompt at the start of local and hosted combat, removing duplicate entry on Add and Join. New arrivals get their own prompt so existing scores, rolls and the current turn stay intact. Next Turn replaces the local round skip and applies the outgoing Action Point Threshold at turn end (Combat Rules, R03 and R09). Both trackers use the threshold displayed on the combatant.

The approved resolution fixes exclude recipients removed by a Critical Failure during Defeat recovery, retire their pending selections including [Remove], and keep other recipients pending. Completed entries report each effect’s Final DoS so that separate modifiers, Critical outcomes and [Minimal] are reflected in the history.

Regression coverage includes GM permissions, incomplete and stale orders, score preservation, Surprise, delayed arrivals, reload, AP retention, recipient availability and Final DoS. Browser checks cover the local tracker offline, shared GM and player seats, narrow phone layouts, backup fixtures and offline updates.

## Companion [v.183] and Foundry 0.15.209

The approved recipient review removes redundant Resolve Later and No Effect buttons. Closing the dialog leaves the payment pending. Companion records table declarations and unavailable selections automatically. Foundry retains resolved summaries. The packaged system was exercised in a disposable Foundry v14 Build 371 world with two targets, individual confirmations, invalid adjustments and Apply All Effects.

Companion uses the hosted Initiative and turn controls in local combat so both trackers follow the same Deployment, Surprise and regular turn order. A participating Character opens its combat sheet to prevent editing the wrong copy. Character progress returns to the library after scene cleanup, with a separate recovery copy when the source has changed. Enemy templates remain reusable. The Combat Worker holds offline returns for up to seven days. See the [current behavior](SPECIFICATION.md) and [shared combat storage notes](../tools/combat/README.md).

Regression checks covered 32 Chromium scenarios on desktop and simulated phone widths, including 320 px local turn controls, offline reloads, backup fixtures, update protection, recipient drafts, two seats and a disconnected owner returning after encounter cleanup. A physical phone was not part of this pass.

## Companion progress at the migration baseline

| Area | Implemented | Remaining work |
|---|---|---|
| Local sheets and table play | IndexedDB libraries and folders, characters, enemies, Independent subordinate sheets, separate build and play state, AP, damage, explicit Defeated, Improvement marks, effects, counters and JSON backup/restore. | Playtest simple and complex sheets on a physical phone, including installation, airplane mode, restart and restore into a fresh profile. Record the device and browser. |
| Reference and guided builds | Searchable offline library of 220 Tags, 25 Banes and 18 Boons. Exact pack pins, readable Tag snapshots, custom packs and layout editing, build budgets, advisory checks and cost breakdowns. | Review remaining cost and validation coverage with the owner. Retain manual entry and table approval for unresolved cases. |
| Selective automation | Skill Totals, thresholds, supported modifiers, static sources, Charges/Uses counters and scene/session cleanup have implementations and regression coverage. | Extend arithmetic in individually approved, source-tested increments. Optional dice entry, progression, training and learning remain separate tasks. |
| Companion enhancements | Sheet and pack authoring already have usable editors. | Prioritize accessibility refinements, printable summaries and Skill Cards, reusable Skill libraries or additional authoring features through normal Companion review. |

Use the [specification](SPECIFICATION.md), [architecture](ARCHITECTURE.md) and [Tag Library contract](TAG_LIBRARY.md) for details. Open designer questions include draft placeholders (R01) and overlapping restriction credit (R23). Confirmed rulings and open questions are recorded in the [decision log](RULES_REVIEW.md#designer-decision-log).

## Companion v.168 and Foundry 0.15.196

The remaining UI review covered 14 Companion items and four Foundry items. The single Skill action and both counter displays shipped in v.166 and 0.15.194. The phone resource layout and return to Pending Uses shipped in v.167 and 0.15.195.

- Companion editors show a pencil for identity fields. Tag Cost opens its breakdown next to the approval control. Flaws use the same picker for Flaw and Bane Tags, with Replace Bane. Narrow rows keep category labels intact.
- Skill Stunting and Choose Targets open separate prompts. The paid use stores a payment summary and physical Roll Mode. Effect rows can be confirmed individually. The last confirmation applies the effects together using the same pre-effect values.
- The local Combat Tracker can clean up selected combat copies without ending the encounter. Ending the whole encounter returns Character progress and discards temporary copies. End Session shows a Skill Improvement receipt. Rest and Go Without Rest use collapsible rows. Apply Bane and Apply Boon group Description and Application Details separately.
- Foundry shows plain Flaw Tag names, marks unavailable duplicates Added, and recalculates visible group counts while filtering.

## Companion v.166 and Foundry 0.15.194

The Skill action now shows pending uses, cooldown and counter availability. Companion identifies each payment separately, including across hosted encounters. Foundry reuses the original chat messages and receipts. Expanded Skills offer direct counter controls, and the open-sheet icon sits beside Independent Health. Companion also brings grouped effects, source controls and application previews closer to Foundry.

## SRD edition 32

Companion [v.136], the hosted Combat Tracker and Foundry 0.15.153 calculate Environmental Banes and Boons separately for each occupant. The Effects view shows the Zone’s Magnitude and the adjusted value together when they differ. Leaving an affected area clears the projection. Ordinary condition sources keep their own Magnitudes.

## SRD editions 29–30

Companion [v.132] and Foundry 0.15.148 cover the first three stages of the rules review.

1. Review Tag bindings and conflicts. Check available resources before a Skill Roll. Confirm costs after resolving the Critical choice and before applying effects. Double Degrees/Outcome remains one option.
2. Count linked recipients once. Keep existing Skill Rolls available through defeat until scene cleanup. Recheck zero Damage against the current Defeat Threshold and respect recovery locks.
3. Let the affected entity choose priority among tied highest Compel or Controlled sources. Keep Reaction and Interpose decisions manual. Handle Reward BP, attached Skills and transfers.

Companion [v.133], Foundry 0.15.149 and SRD edition 31 continue that review.

* **3.1 — Consistency.** Both Delayed N X records now allow only Action and Reaction Skills. Bound Tags participate in modifier matching. If a caster leaves combat, the table can release a delayed roll or apply a scheduled condition at the agreed time. Interpose can merge unresolved targets. Both editors flag contradictory conditions. Companion lets the affected participant choose between tied Compel or Controlled sources.
* **4 — Retired in SRD edition 34.** Training remains available at End Session.
* **5 — Foundry Group and Assisting Skill Rolls.** The GM starts Group rolls using the button to the left of the macro bar. Characters start Assisting rolls from Combat or Expertise. The initiator or GM can invite participants. Under Edition 48 each Character can contribute one relevant Expertise Skill, including an Independent's, or an Untrained total. The table chooses tied rollers and determines consequences. Companion stays with physical rolls.

Companion [v.151] adds **Add Characters** beside **Add Enemies** for local combat and shared encounter hosts. Each saved Character can join once per tracker and keeps its name and current resources in a temporary copy. The host sets Initiative for hosted copies. Each invited player can still join with one Character.

Companion [v.150] keeps the Install App icon on Android, iPhone and iPad, including landscape and wider tablet layouts. Desktop browsers handle installation directly. Companion skips installation checks and leaves native prompts untouched on desktop.

Companion [v.149] limits installation checks to one pending browser request. If the browser stops responding, Install App offers browser access, bookmark or desktop shortcut guidance, and a library export. Chrome users can check for a web app database error without changing their profile. Companion cannot read or repair Chrome’s internal database.

Companion [v.148] uses Web Install first where available. If installation stops, the button keeps any unused browser offer for an explicit retry. Companion shows when the browser is still deciding or installation did not finish, and prevents concurrent prompts.

Companion [v.147] rechecks the local installation when an offer arrives. Chrome 159 can send an offer even after it confirms Companion is installed. A matching installation keeps the button hidden regardless of event order.

Companion [v.146] keeps **Install App** available if the installation check stalls or returns conflicting app identifiers. A fresh native install offer takes priority over an earlier lookup. Without an offer, the button can request installation directly through the Web Install API on supported browsers. A confirmed local installation still hides the button.

Companion [v.145] hides **Install App** in regular tabs when the browser reports an existing Companion installation. The check runs on load and when returning to a tab. Desktop Chromium requires the absolute app ID in `related_applications`. The existing `./` ID resolves to the GitHub Pages origin root, while the manifest, start URL and scope stay under `/MUTTS-Companion/`. Browsers without installation detection retain the manual guide.

Companion [v.144] keeps **Install App** available in supported browsers while waiting for a native installation offer and after dismissal. It opens the browser’s prompt when available and otherwise shows steps for the current browser. Standalone launches and completed installations hide the button.

Companion [v.143] adds an **Install App** button beside Theme when the browser offers installation. Phones use a compact icon. On iPhone and iPad, the button explains how to add Companion to the Home Screen and recommends exporting the library first. The installed app hides the control.

Companion [v.142] and Foundry 0.15.162 follow edition 35. Health and Stamina share a single Improvement opportunity. Training uses their combined investment. End Session requires a choice of one Universal Skill before the roll. Passive Skills are marked through Training.

Companion [v.141] and Foundry 0.15.160 follow edition 34. Both remove Extended Downtime and flag unsupported Passive or Independent Function bindings on Boost, Hinder, Fortune and Misfortune. Companion autosaves Build changes locally. Foundry retains explicit saves in its separate editors.

Companion [v.135] and Foundry 0.15.152 add warnings for conflicting self-targeted Wounded restrictions. Foundry continues numbered delays at a removed caster’s former initiative position and records which Characters receive Group and Assisting Critical consequences. These rolls remain outside combat resolution.

## Phase 1 — capture the existing Companion

The fixed JSON files in [Companion backup fixtures](../apps/companion/tests/fixtures/backups) are migration inputs. The original schema 1 writer at `c1c1466` produced the simple export. The schema 18 writer at `4c7122c` produced a character with an embedded custom layout pack and field value, a linked official Tag on a subordinate Skill, Independent play state, and distinct Static and temporary effects with the same condition ID. These records exercise storage semantics, independent of any ruling on using the sample character in play.

Run `npm ci` on Node 24, then `npm run lint`, `npm run typecheck`, `npm test`, `npm run build` and `npm run test:browser`. The backup checks read the fixed files, and the browser suite exercises offline restore, an IndexedDB upgrade, phone-width layouts, and the Pages service-worker update with an unsaved draft. A physical-device playtest remains open. [Playtest steps](README.md#tabletop-playtest)

At the unmodified migration base, lint, typecheck and the production build passed, along with 57 unit tests and 33 browser tests on Linux using Node 24 and Chromium 156. These counts identify the original baseline. The fixture checks added in this phase extend that suite.

## Phase 2 — move the Companion to an npm workspace

Companion build `[v.40]` lives in the `apps/companion/` npm workspace. The root commands delegate to that workspace and Pages publishes its `dist/` directory. See the [Companion development instructions](../apps/companion/AGENTS.md).

The upgrade check served the pre-move `[v.39]` and workspace `[v.40]` production artifacts at the same `/MUTTS-Companion/` path in Chromium. The new worker activated offline. The manifest identity, worker scope, bookmarked sheet URL and IndexedDB version 3 were preserved. An unsaved draft in a second tab survived the update and could be saved. A library export after reopening offline preserved the complex fixture and its embedded pack. [Public Companion site](https://chad-bearsmith.github.io/MUTTS-Companion/)

## Phase 3 — extract common data and mechanics

Build `[v.41]` consumes `@mutts/data` for both official catalogs. The manifest, 18 category files and condition reference retain their original contents, version pins and attribution. Static ES module imports bundle the catalogs for offline use. The catalog suite reconciles the public export with the manifest, files and rulebook. Custom pack examples live with the Companion.

`@mutts/core` owns the platform-independent character, sheet, play and pack contracts, backup JSON codec, validators, and tested rules calculations. Its source typechecks with ECMAScript types alone. The Companion supplies the catalog and current inputs to those functions. Browser file decoding, IndexedDB, local library actions, import previews and automatic-play synchronization stay in the Companion. Shared and Companion tests run from the repository root.

## Phase 4 — Foundry installation and character exchange

Target Foundry VTT v14 Stable 12 (Build 370), the owner’s current working version. Create `apps/foundry/` with its own instructions, system manifest, Actor and Item sheets, Skill/Flaw editing, and shared BP and Skill Total displays. Map native document IDs to stable MUTTS IDs. Preview imports, preserve exact dependencies and custom data, and verify Companion → Foundry → Companion against the fixed complex backup.

Verify compatibility on Build 370 by installing the packaged system in a fresh world and completing the character round trip before listing the build as compatible. Build each app with its shared dependencies from a clean checkout. Each app owns its release version and artifact. Foundry distribution uses a stable manifest URL and a versioned installable ZIP. Settle public distribution and code licensing with the owner before publication.

Foundry 0.1.0 builds independently as an installable system ZIP. Its Actor and Item sheets use the shared rules packages, and single-character imports preview exact pack dependencies before creating a new Actor. Adapter tests exercise import, editing and export with the fixed backups. The character round trip passed in a fresh world on licensed Build 370, including a Skill edit, a new Flaw, restoration in a fresh Companion profile and a world restart. [Installation and playtest](../apps/foundry/README.md)

## Phase 5 — Foundry assisted play

Add shared Tag modifiers and penalties, Bane/Boon management through Active Effects, then supported Magnitude calculation, stacking and reduction. Preserve each source and Static baseline. Add resource buttons and interactive chat cards for a user-selected recipient and change. Test permissions and repeated clicks. Players and GMs determine target legality, reactions, Skill eligibility, combat resolution and subsequent actions. Keep these decisions at the table.

Foundry 0.2.0 uses the same Tag-source and Skill Total calculations as the Companion. Actors and Independent Skills store their Banes and Boons as native Active Effects. In a disposable Build 370 world, the complex character survived Companion → Foundry → Companion exchange, including two separately tracked Boost sources on its Independent. Converting a 0.1.0 Actor preserved both Fatigue sources and their Magnitudes. A player without ownership could read the resource card. After receiving ownership, that player could apply it. Repeated clicks changed AP once, and the applied state persisted after reload. [Assisted-play checks](../apps/foundry/README.md#reproduce-the-assisted-play-checks)

Both apps run their relevant checks when shared packages change. Each app releases on its own schedule. For an ambiguous mechanic, record the question and source, keep a manual path, and continue unrelated work.

## Phase 6 — Foundry player interface

**Released in Foundry system 0.3.0 for v14 Build 370.** The system opens on Combat, with persistent resources, separate Expertise, Independent and Flaws tabs, and contextual d100 rolls. Independent tokens reference the owning Skill by UUID. The Skill and Flaw builders use structured fields for Tags and subordinate builds. The Companion exchange adapter and public distribution manifest retain their existing contracts.

Foundry’s native Combat Tracker handles individual and bulk Stamina Initiative rolls. Equal Initiative uses the adjusted Stamina total, with a GM order control for remaining ties.

The approved HTML design and live sheet interiors share typography, icons, resource cards and responsive styles. Wealth uses the same one-point controls as Damage Value and Action Points.

The disposable review world covers a simple Actor, a crowded Skill list, multiple condition sources, an Independent and an Enemy. Browser captures cover 520 px and 980 px sheet widths in both Foundry application themes. A live export of the complex Field Team fixture matched the original character, content packs, Independent play data and custom fields. [Design, architecture and review evidence](foundry-sheet-review/README.md)

### Build tab refinement in 0.4.0

Character, Enemy and Independent sheets share the approved Build tab layout. BP pools, Universal Skills, searchable Skills and Flaws, and pending Improvements appear together. Universal BP edits save immediately. Enemy tiers and threats use the existing Enemy budget rules. Independents use their own Health and subordinate entries.


### Approved play sheet follow-up for Build 370

Foundry 0.5.0 brings the Effects and Details mock-up to Character, Enemy and Independent sheets. The resource rail accepts direct entry, portraits open an image chooser, and ordinary Stamina rolls offer manual AP application. End Scene/Combat and End Session restore missing build-granted Static sources. End Session also rolls eligible marked Skills and records BP awards in chat. [Live comparison and checks](foundry-sheet-review/README.md#packaged-play-sheet-on-build-370)

### Foundry 0.6.0

Wealth uses the approved single-row layout. The Foundry adapter follows Companion’s built-in Character and Enemy exchange format, using the official libraries and inline custom Tags.

### Foundry 0.7.0

The Effects tab supports one-point changes per condition or per source, with an enable checkbox for each source. Resource, charge and Magnitude counters place the value between minus and plus. The character header provides access to **End Scene/Combat** across play tabs.

### Foundry 0.8.0

GM library exchange in the Actors directory uses Companion’s existing backup format. Imports preview folder and Actor creation and explicit updates. Exports support individual selection and preserve the separate Character and Enemy folder trees, including empty folders and sibling order.

### Foundry 0.9.0

Roll cards carry named Z Banes and Boons and offer separate, one-use controls for Boon, Damage, AP and counter costs. Passive and Flaw sources follow the recipient’s current conditions, wound percentage and Defeated state. The Combat Tracker supports GM-selected round phases, owner-directed Stamina rolls at turn start, and confirmation of excess AP removal at turn end. [Play instructions](../apps/foundry/README.md#turn-prompts)

### Foundry 0.10.0

Chat resolution selects a current-scene token before calculating recipient-specific Final DoS. Hidden, applicable Amplify and Reduce conditions, and Unreducible appear in each effect’s review.

### Foundry 0.15.23

Start of Turn shares its Action Point award with the Stamina card and closes after outstanding tasks resolve. Combat Ended supports resolving the displayed participants together. Damage Tags follow sheet order on chat cards, and Effects navigation preserves expanded groups.

### Foundry 0.15.22

Rolls with several Damage Tags use **Choose Damage** before rolling. The declared type follows the roll through every recipient and its application receipt. The Apply Bane and Apply Boon pickers, manual resolution, turn reviews, cleanup, library import and Tag editing share the approved prompt updates. [Foundry play instructions](../apps/foundry/README.md)

### Foundry 0.15.21

Actor and Independent builds open directly in the full Skill and Flaw editor. Selected Tags, binding details, the searchable library and live cost breakdown share one draft.

### Foundry 0.15.20

Roll All and Roll NPCs open with every combatant collapsed. Individual Initiative reviews open expanded. End Scene/Combat includes defeated participants removed from the tracker and groups Independent Skills with their parent Actor.

### Foundry 0.15.19

MUTTS prompts share a compact layout for rolls, applications, batch reviews and confirmations. Defined Boost and Hinder Tags identify their targets on the roll. Enemy scene cleanup resets Damage and clears the native Defeated marker.

### Foundry 0.15.1

Enemies and their Independent Skills skip Improvement throughout play. Companion exchange controls sit in the Actors directory footer.

### Foundry 0.15.0

The Effects tab and active-effects sidebar sort Banes and Boons by name. Owners can correct or remove individual manual sources, including Static sources at zero Magnitude.

### Foundry 0.14.0

Ending a started encounter prompts participants’ owners to review scene cleanup. Skill lists sort by name, and Tag chips use the Companion category order and printed Range labels.

### Foundry 0.13.0

Roll cards identify Actors and Independents by name and portrait. Shared Function Tag styling connects the roll to its Skill on sheets and in editors.

### Foundry 0.12.1

Companion character and library imports use embedded portraits for native Actor and prototype token art. Library updates preserve local artwork overrides.

### Foundry 0.12.0

Combat setup records Deployment, optional Surprise participants and the first Normal round. Skill roll cards support player-confirmed AP payment, free uses and Independent pools.

### Foundry 0.11.0

Owner-confirmed turn reviews cover timed Banes and Boons, Defeated Health, Free Uses and Autonomous AP. Roll cards support Fortune, Misfortune, movement against Immobile, Control, Compel, cumulative applications and delayed conditions. [Play instructions](../apps/foundry/README.md#turn-effects-and-condition-applications)
