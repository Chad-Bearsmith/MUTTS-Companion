# MUTTS Foundry sheet design review

**Phase 6 · Awaiting layout approval · Foundry v14 Stable 12, Build 370**

![Mara Vale’s proposed Combat tab, with both Universal Skill Totals, resource controls and effective conditions](combat.png)

Mara Vale is a field surveyor built with the Flexible Basic Package. Her sample sheet includes four combat Functions, two Expertise Skills, a charge-limited Skill, an Independent with a subordinate Skill, two Fatigue sources and a Static Boon. The portrait was generated for this design. The prototype reads the shipped catalog and calls shared Core for costs, budgets, modified totals, thresholds and source bookkeeping. Edits last for the current preview session. Reload to reset it.

Open the supplied standalone HTML file offline, or run `npm ci` followed by `npx vite docs/foundry-sheet-review` from the repository root and open the printed local address. To regenerate the single-file handout, run `node docs/foundry-sheet-review/export.mjs /tmp/MUTTS-Actor-sheet.html`. The demo sits outside the Foundry and Companion builds.

### Try the design

1. Compare Health 56 to its base of 60. Open **Effects** to see how Long march (3) and Heavy pack (2, Static baseline 4) produce effective Fatigue 4. Disable Long march and check Health, Stamina, thresholds and Skill Totals again.
2. Expand **First aid**, spend a charge and change AP separately. Roll **Stamina**, switch the context to Initiative, and inspect the sources. **Preview roll card** uses a fixed d100 result of 33 so reviewers can reproduce the Critical. Choose a recipient and a signed change to try manual application.
3. Search Expertise for “map”. Open the Independent’s subordinate sheet from Combat. Edit a Skill’s BP and review its cost and updated total. Type a session note, switch tabs, and return to the draft.
4. Toggle the theme or narrow the window. On a narrow sheet the resource summary opens on demand. The character identity and navigation remain visible while the selected tab scrolls.

Chromium checks exercised the standalone HTML over localhost at 1200 × 910 and 420 × 720. The charge counter, source toggles, Static restoration, resource adjustment, contextual roll preview, explicit recipient application, BP draft, tab switching, retained notes and subordinate editor passed. The baseline passed lint, typecheck, both builds, 69 unit tests including character exchange, and 34 Companion browser tests. [Dark Effects view](effects-dark.png) · [Narrow Combat view](combat-narrow.png)

The approval covers the layout, information hierarchy and interaction model. This prototype samples the Skill editor, resource chat card and Independent scope. Full Tag authoring, Foundry dice and chat, import/export, multi-client updates and the Enemy variant belong to the implementation stages below.

## Findings from the 0.2.0 sheets

| Source | Current behavior | Design consequence |
|---|---|---|
| [system.js](../../apps/foundry/src/system.js) | Both V2 sheets create their DOM in `_renderHTML` and replace every child in `_replaceHTML`. Actor construction fields precede play. Item bindings share a JSON textarea with the Tag controls. Independent construction uses another textarea. | Use a stable application frame, templated parts, and typed editor drafts with an explicit Save action. Retain create/delete permission checks and the current import preview. |
| [play.js](../../apps/foundry/src/play.js) | One `appendPlay` disclosure mixes inspection, resource changes, source management, conversion and card posting. A WeakSet remembers its open state. The roll context selector computes adjusted totals. Existing chat flags handle signed AP and Damage changes and a recipient receipt. | Route the existing resource and effect operations from their corresponding components. Contextual dice rolls and per-effect chat proposals are new presentation flows with new tests. Keep existing chat messages actionable. |
| [controls.js](../../apps/foundry/src/controls.js) and [mutts.css](../../apps/foundry/public/mutts.css) | Per-node listeners supply validation, async button locking and notifications. Eight CSS rules style all sheet sections, fieldsets and textareas. | Retain error and pending feedback through named sheet actions. Scope tokens and component styles to MUTTS sheets and cards. |
| [Exchange adapter](../../apps/foundry/src/exchange.ts) | Actor and Item portable payloads hold separate build and session scopes. Native Active Effects carry condition snapshots and ordering. The exporter reconstructs the portable record. | Look up by document and portable IDs, preserve independent sessions and unknown or unrelated effects, and use the existing exchange path. |

The Companion’s [Play sheet](../../apps/companion/src/app/PlaySheet.tsx) groups by Function, exposes base and modified values, and places trackers alongside their Skill. Its [Tag picker](../../apps/companion/src/app/CatalogTagPicker.tsx) searches the core catalog and selected pack versions, previews a definition and copies a linked instance into a draft. These are the behavioral references for desktop cards and builders. The Companion’s [theme](../../apps/companion/src/styles.css) supplies the warm paper, burgundy accent and serif character name.

## Visual and interaction design

Use a serif name and section titles, a neutral sans-serif for controls, and tabular numerals for resources. Light surfaces use Companion paper and ink, with burgundy for roll actions. Dark surfaces substitute warm charcoal, pale ink and a lighter accent. Bane and Boon summaries carry text and distinct icons alongside color. The production shell uses Foundry’s window chrome, inherited font scaling and theme setting. The preview theme switch represents that setting.

Use a 4 px spacing unit, 6–8 px corner radii, quiet borders and one primary action on each rollable row. Make the entire Skill name a disclosure target. Each icon-only control needs a programmatic name, tooltip and visible focus. Keep input labels visible, support keyboard operation and announce committed changes. Wrap long names and bound Tags. Let users open long Tag lists and condition sources without extending every row.

Dock the portrait, identity and Universal totals above the tab strip. Keep the resource and effect summary beside the selected tab. At narrow sheet widths, collapse that panel to an expandable resource and condition summary. Implement responsiveness against the Foundry **window content width** with container queries. Only the active pane and an overflowing resource panel need independent scrolling. Thresholds have explicit labels. The AP Threshold serves as a reference even when AP exceeds it.

| Surface | Primary actions and detail |
|---|---|
| Persistent header | Portrait and name, Health and Stamina with base and signed adjustments, Damage Value and Defeat Threshold, AP and AP Threshold, explicit Defeated/recovery, Wealth where present, and effective Bane/Boon summaries. Universal totals open roll context. Resource changes use labelled steppers. |
| Combat | Action, Reaction, Passive and Independent groups. Each row shows name, formatted Tags, adjusted total or Static Magnitude, Improvement status and a direct action. Expand for sources, trackers, relevant activation, edit and mark controls. An Independent opens its own sheet. |
| Expertise | Search by name and description, with direct roll, expandable text, base, individual modifiers and source names. Preserve the query as players move between tabs. |
| Effects | Separate Banes and Boons. Group equivalent conditions with their bindings and exact pack versions. Show effective Magnitude, then each source’s current Magnitude, Static baseline, activation, and table-confirmed eligibility. Offer application, increase, reduction, removal and eligible restoration. An ordinary reduction previews all affected sources and protects Permanent sources. Label a manual change to one instance separately. Preserve legacy conversion and explicit Static refresh. |
| Build | Creation Package and BP pool balances, Universal BP, Skill and Flaw lists, add/edit/remove and Improvements. Use shared cost and budget results including overspend, unresolved costs, and supported manual overrides. |
| Details | Description, session notes, portrait and supported typed custom fields from the pinned sheet layout. Preserve per-entry values and visibility. Use the existing import preview and separate-Actor creation, and offer compatible export to an owner. |

**Enemy and Independent scopes.** Enemy Build shows tier, threat and supported budget pools. Honor the recovery lock in every entry point. The Independent sheet uses its Item identity and session, its own Health, Damage, effects, counters and subordinate Skills/Flaws. Show separate AP only when its state provides a pool. Keep parent and subordinate resource changes explicit. Retain a usable editor for unowned/world Items.

## Proposed v14 implementation

| Layer | Responsibility and boundary |
|---|---|
| Sheet classes | Apply Foundry’s `HandlebarsApplicationMixin` to `ActorSheetV2` and `ItemSheetV2`. Define named `PARTS` for identity, tab navigation, resources and active pane. Use `_prepareContext` / part contexts and delegated `DEFAULT_OPTIONS.actions`. Keep registration, model setup and directory actions at the existing system entry point. |
| Presentation | Handlebars partials for a total with breakdown, resource stepper, Skill card, Tag chip, source row, budget line and draft field. Reuse them in both sheet types. Templates receive formatted and escaped values, unit labels, capability flags and stable action identifiers. Use the document’s current permissions at dispatch. |
| Read models | Read the Actor snapshot, Item and effect identities once for the render. Build only the contexts needed for visible parts. Combine the existing exchange readers, cost functions, effective thresholds, condition activity and source lines. Distinguish display overrides, rules values, explicit manual totals, zero and missing values. For a condition with no Skill Total modifier, expose its own effective Magnitude from shared condition logic. |
| Document commands | Extract the working play operations from their DOM closures. Have small commands resolve current native documents, validate inputs, check ownership, and await the existing update or embedded-document calls. Patch only intended portable fields atop the latest payload. Keep explicit save, error and pending states. On destructive removal show the item and subordinate scope affected. |
| Sheet-local state | Keep tab, search, expanded stable IDs, scroll positions per part, focus/caret, and field drafts on the application instance. Structural changes select affected parts for rendering. Lightweight resource refreshes preserve mounted editor fields. Use delegated handlers or abort displaced listeners. Coalesce related native notifications and invalidate derived data on Item or Active Effect changes. |
| Draft reconciliation | Record original values for edited paths. On an incoming update, refresh untouched fields and retain dirty inputs. Rebase disjoint edits against current data. If the same path changed or an entry was deleted, preserve the draft and show the incoming value before an explicit reload or reapply. A user losing ownership can still read/copy the draft. Test two-client writes to the single portable payload and serialize conflicting commands at the owning authority where necessary. |

**Skill and Flaw builder.** Header fields hold name, description, Function where applicable, BP or Flaw Points, calculated Tag cost and resulting total or Static Magnitude. A category-filtered Tag drawer searches official and embedded exact-version pack definitions and previews rules, attribution and cost. Add/remove edits affect the draft. Each selected instance has editors for its typed variables, Skill/Function/Tag bindings and nested Tag choice. Expose custom Tag names, manual prices, credit confirmations and saved snapshots when a definition is missing. Give the Flaw’s Bane slot its own control. Changes of Function show the impact on existing Tags and owned data before saving. The Independent builder opens the same editors at subordinate paths, preserving IDs, local Flaw allowance and play state. Save through the existing validators and exchange adapter.

**Roll and resolution.** A Skill button opens a dialog seeded with its identity, base, current modifier lines and source names. Support ordinary, targeting-others and initiative contexts, table-entered difficulty and advantage/disadvantage. On submission use a Foundry d100 roll and freeze inputs and result in the chat message. Show original/effective die, adjusted total, Critical result, and Degrees of Success or Failure. The table chooses the Critical outcome, opposition and resolution order. Present separate rows for proposed outputs with editable final degrees or magnitude and an explicit recipient. Damage, recovery, AP and each Bane/Boon apply as separate confirmed actions. Reuse current resource flags for old cards and extend receipts per message, effect row and recipient. Recheck permissions and current state at application, serialize competing applies and show applied status after reconnect. Rolling alone changes no resources or targets.

**Compatibility.** Keep the stable system ID, manifest URL, release workflow, existing native document IDs and portable schema. Update the existing portable art and notes fields through the Details editor. Preserve a Foundry-only portrait path separately when it cannot be represented as portable art. Read saved effects and their legacy conversion path. A sheet redraw performs no conversion, resource change, import or document write.

## Stages and acceptance

| Stage | Review evidence |
|---|---|
| 1. Actor shell and Skills | Real Build 370 screenshots of simple and crowded Actors, both themes and window sizes. Inspect header, card density, keyboard focus, direct rolls, selected tab and scrolling. |
| 2. Conditions, play and chat | Effect-heavy Actor with matching temporary and Static sources. Inspect effective values, per-source activation/restoration, protected reductions, legacy conversion, resource buttons, roll context and manual recipient selection. Exercise existing cards, multiple effect rows and two owners applying concurrently. |
| 3. Builders, variants and exchange | Edit root and subordinate Skills and Flaws, Tags, bindings, custom packs, custom fields, portrait and notes. Inspect Enemy budget and recovery behavior. Exercise unsaved edits while another user updates resources, modifies the same field, or removes the edited Item. |
| 4. Visual and release review | Capture each representative Actor at narrow (about 520 px) and wide (about 1000 px) sheet widths in light and dark. Inspect at increased text size and with keyboard only. Reopen documents and restart the world. Run mechanical, exchange, lint, typecheck, build and browser suites. Compare the fixed complex Companion → Foundry → Companion export, including pack pins, Independent play, source IDs, baseline/current values and custom layout values. Present actual sheets and cards for owner review before release. |

Use the simple migration fixture, a many-Skill character with long custom names, a many-condition character with duplicate and inactive sources, the complex Field Team Independent fixture, and a Basic Enemy with damage recovery locked. Record the actual Foundry build, window dimensions, theme, user role, observed visual defects, fixes and repeat captures. This review’s screenshots are browser renders of the isolated design.

MUTTS rules and official catalog text by Chad Bearsmith, adapted for digital use under CC BY-NC-SA 4.0. [Rules](../RULES.md) · [License](https://creativecommons.org/licenses/by-nc-sa/4.0/)
