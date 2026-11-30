# MUTTS Tag Library — proposed design and implementation contract

The offline System catalog covers the 220 definitions in Skill Tags, Flaw Tags, and Wealth & Rewards. In Build, **Add Tag** opens the library picker. Type or choose a suggestion in **Search Library Tags**, optionally narrow the results with **Tag Category**, then review and copy the selected Tag. New selections are pinned to their exact pack version. Use **Add Custom Tag** to enter a Tag manually. Flaws have separate **Add Flaw Tag** and **Add Bane Tag** pickers with matching custom entry buttons. A linked Tag’s name, category, and cost are locked. Its pack version and reference text appear under **Linked Tag**, above the Tag actions. Its entered variables fill in name placeholders. Choose **Edit Tag** and confirm the unlink to change these locked fields or variable names. Play shows each linked Skill Tag’s saved rule text. [Rulebook](RULES.md)

Build calculates Skill Totals from BP after Function and Tag costs, including the 60 BP Trigger cap and the additional Damage Tag price. Health and Stamina each use their BP directly. Passives show Static Magnitude and remainder BP. Every Tag has a cost field. **Cost Breakdown** lists the Function, then Tags in the same category and alphabetical order as the editor, with any Trigger cap adjustment after the Trigger Tags. Linked costs come from pinned definitions and remain locked. Custom Tags accept signed costs. Core integer formulas use reviewed arithmetic, and installed packs supply fixed prices. In Activation, Summon, Cumulative, and Delayed wrappers, enter text in **Variable X** or choose a library Tag by definition and version from the same field. A chosen Tag displays its own variable fields. Text still prices an unambiguous Core binding. If a nested linked Tag blocks a pack migration, select **Use Current Value as Text** in **Variable X** before migrating. Choose its new definition afterward. Complex formulas and unavailable definitions can be priced manually after unlinking. Use **Approved Cost** to confirm meaningful Restriction credits where applicable. A negative net Tag cost requires an explicit GM approval checkbox. When costs are incomplete, a prior recorded total remains visible with a note. [Creating Skills](RULES.md#creating-skills) · [Rules review](RULES_REVIEW.md)

**Build Review** flags required categories, confirmed Tag prerequisites and explicit conflicts, missing or invalid top-level variables, and GM-approval cases. Function and category checks use assigned categories. Named checks use the exact bundled definition IDs and version. Custom Tags and unavailable definitions remain usable and go to table review. Nested matches, contextual eligibility, and substantive Flaw or Restriction eligibility still require table judgment. Warnings update as the draft changes and allow saving. See [Skill Tags](RULES.md#skill-tags), [Flaw Tags](RULES.md#flaw-tags), and [Wealth & Rewards](RULES.md#wealth--rewards).

Linked Tags use guidance from their pinned definitions. Charges and Uses offer whole-number choices from 1 to 10, as confirmed in R13. A valid linked N starts a Skill counter at N and caps it there. On later edits the count is kept up to the new cap. Charges refill to N after their scene or combat. Uses stay spent across cleanup. Existing values outside those choices stay as saved until changed. Other variables use text entry with rule guidance. Build suggests applicable Skill names, Functions, Tags, and conditions for text bindings such as X. Suggestions use the sheet and offline library, including selected Content Packs. Custom entries can still be typed. Custom Tags and unavailable versions retain the manual editor. Nested references and matching remain open under R05. [Rules review](RULES_REVIEW.md#designer-decision-log)

**Companion: Library & Content → Banes & Boons** searches the 43 condition definitions by name or rule text and filters by kind. It includes the chapter’s shared Magnitude and lifecycle rules. The conditions have their own reference version and exact source revision. Play lists Banes and Boons in separate sections below Skills and Flaws. Each section has Static and regular subsections. Each sheet can enable manual Static additions in Build under **Add Static Bane/Boon Buttons**. Individual entries can collapse. The Add buttons open prompts for searchable Core selections or manual entries. Play suggests Skills, Functions, Tags, and relevant condition names for X, plus source names from the sheet and previously entered sources. The Tag Library and Banes & Boons reference searches and the Build Tag picker suggest matching names. Press the same button again to cancel. Passive Boon Tags and Flaw Bane Tags create Static conditions linked to their source build. Generated sources and baselines come from Build. Adjust the current Magnitude, Keep Current Magnitude, and active state in Play. Existing manual entries remain separate. It applies the largest ordinary Skill Total modifier and penalty, plus Fatigue and eligible initiative adjustments. An X that specifies a Skill, Function, or Tag identifies all matching Skills. Linked Tags match by their exact definitions and bindings. Static conditions bind an exact, unambiguous name from the source Tag. Blind and initiative adjustments use the chosen roll context. Each applied line identifies the condition and source. Players enter current Magnitudes after resolving applications, cumulative or inherited effects, and Magnitude adjustments at the table. A manual condition can supply its entered Magnitude as a signed Skill Total adjustment. [Banes & Boons](RULES.md#banes--boons)

**Companion: Library & Content → Content Packs** validates and previews a local UTF-8 JSON file offline. **Install pack** saves the reviewed version locally. Installed packs can be reopened there after a reload. Different versions can coexist. **Uninstall** removes a version when no saved sheet, folder, or installed pack uses it. Reopening an identical file shows its installed status, and changed content under the same ID and version is blocked. [Example pack](../apps/companion/examples/sheet-layout-pack.json)

**Build → Content Packs** selects exact installed versions for the character. **Add Tag** shows the Core library and Tags from selected packs and their dependencies. Independent Skills use their character's selection. Existing linked Tags retain their version and snapshot when the picker selection changes. A character cannot save a new conflict between selected, linked, and dependency versions. Review or unlink the affected Tag before switching its version. Local pack fixed costs can be used in Build. Custom Tag formula costs and Tag rule execution stay manual.

Backup schema 18 includes the extended layout and custom condition snapshots. Schema 17 includes calculation and field-order snapshots. Schema 16 includes the Character Creation Package and snapshots of built-in field settings, as well as independent lists and per-entry layout values, plus folder placement, empty folders, and custom layout values. It includes sheet types, Enemy profiles, the combat damage lock, nested Tag bindings, per-sheet visibility for the manual Static add buttons, art for characters and Independent Skills, Autonomous AP overrides, generated condition and counter state, manual Tag costs, saved condition references, and counter reset values. It also includes the exact local pack versions used by the character and their dependencies. Restore previews embedded versions, reuses identical installed packs, and saves new packs and characters in one transaction. A conflicting installed version blocks the restore. The app supplies official packs from the bundled library. Schemas 1–17 still restore. If a local pack file is unavailable, its selection and linked Tag snapshots remain readable.

**Build → Content Packs → Preview Pack Migration** compares a version used by the current build with another installed version of that pack. It shows dependency and catalog changes, compares linked Tags by stable definition ID, and flags saved variables, printed costs, and relevant trackers for review. Manually tracked effects are flagged for table review when conditions may have changed. The preview uses snapshots when the source pack is unavailable.

Apply a migration from a saved Build. Review any blocked Tag and choose **Keep as manual Tag and unlink from the library** if its definition is missing, no longer fits its slot, or rejects the saved variables. Download the pre-migration backup and confirm **Apply Migration**. The backup includes the saved sheet, play state, and available pinned pack files. Applying updates compatible Tag links and snapshots, plus the selected version if the source was explicitly selected. It preserves Tag instance names, variable values, the BP budget, and play state. Review credit and GM approval again after migration. A Tag kept as manual needs a cost to participate in the calculation. A stale character revision or a newly introduced pack dependency conflict stops the save. Restore the pre-migration backup to recover the prior version.

Schema 2 Content Packs can supply `sheetTypes` alongside `tags` and `conditions`. Each sheet type takes a stable `id`, singular `name`, library tab label `plural`, and `base` of `character` or `enemy`. A sheet type can be the only definition in a pack. For example, `"sheetTypes": [{"id":"ally","name":"Ally","plural":"Allies","base":"character"}]` adds an Allies tab. Schema 1 packs remain readable. New sheets use the latest installed version of a type. Existing sheets keep their pinned definition until changed in **Build → Settings**. A backup includes that pack and its dependencies when available. Schema 3 can include custom layouts. Schema 4 adds fields on built-in sections, per-entry fields, and independent lists. Schema 5 adds built-in field labels, ordering, and visibility. Schema 6 adds calculated numbers, supported built-in calculation overrides, interleaved fields, and dividers. Schema 7 adds authorable condition modifiers, conditional outputs, summary placement, and section visibility and dividers. The New Pack Editor can start a new pack or edit a versioned copy of an imported pack. [Custom Sheet Layout guide](SHEET_LAYOUTS.md)

## 1. Repository layout and authority

Keep official data separate from application code, in GitHub. Bundle it into the PWA for offline use. The repository is the canonical distribution source, not a runtime API. A proposed initial layout (filenames may be refined in Phase 0):

```text
packages/data/
  README.md
  manifest.json
  tags/
    function.json
    trigger.json
    opposition.json
    effect.json
    damage.json
    bane.json
    boon.json
    unique.json
    restriction.json
    range.json
    independent.json
    expertise.json
    flaw.json
  conditions/
    reference.json
  packages/
    character-creation.json
apps/companion/src/   # Companion application and current mechanics
apps/companion/tests/ # catalog, rule and migration tests
```

Include Reward Tag variants and Flaw-specific Bane Tags with explicit contexts, whether in category files or separate source-indexed files. Keep the Bane/Boon applied by a Tag distinct from its ongoing condition definition. Do not omit the Flaw Function Tag or collapse multiple context-dependent definitions just because their display names match. Creation packages with XXX remain undefined, not invented.

## 2. Definitions, instances and runtime state

A Tag definition includes a stable namespaced ID, display name/template, category, applicable contexts and functions, source section, exact rule wording, cost specification, parameter schema, confirmed requirements/incompatibilities, and optional presentation/tracker metadata. Record support separately for description, cost, validation, tracking and rules execution. A defined Tag is not necessarily automated.

A Tag instance binds a definition ID to its pack ID/version and selected parameter values. Allow typed nested Tag/condition/Skill references and literal names where the rules require them. Preserve allowed intentionally unspecified variables. Use stable per-instance identities when state is attached. Maintain canonical order according to the Skill Rules, not alphabetical sorting. Manual entries preserve literal wording and explicit manually entered values.

Runtime state (remaining uses, active state, cooldown, pending effects, current Magnitudes) belongs to an owning character/entity/Skill/effect instance rather than to the shared catalog. A library edit must never erase current gameplay state. A character may use different configured instances of one Tag without duplicating its definition.

### Illustrative records (not an approved JSON schema)

The exact field names, representation of function/category constraints and supported expression structure must be reviewed in Phase 0. Keep source text complete when creating the real catalog.

```json
{
  "id": "effect.attack",
  "name": "Attack",
  "category": "Effect",
  "cost": 5,
  "allowedFunctions": ["Action", "Reaction"],
  "requiresAnyCategory": ["Damage", "Bane"],
  "ruleText": "This Skill is used to Attack a target. [Attack] Skills must include at least one Damage or Bane Tag.",
  "source": "Skill Tags > Effect Tags"
}
```

```json
{
  "id": "restriction.charges",
  "nameTemplate": "{N} Charges",
  "category": "Restriction",
  "cost": {"kind": "namedCalculation", "key": "charges", "sourceFormula": "-((11-N)*5)"},
  "parameters": {"N": {"type": "integer"}},
  "ruleText": "A Skill with this Tag can only be used N time(s) per combat (or scene).",
  "source": "Skill Tags > Restriction Tags",
  "tracker": {"kind": "counter", "maximumParameter": "N", "scope": "combat-or-scene"}
}
```

For example, an instance binding N = 5 displays [5 Charges] and has an individual Tag cost of -30 BP. That is not necessarily the Skill's final net Tag cost. Its remaining charges are stored separately. Do not infer a legal range for N from this example.

## 3. Calculation and execution boundaries

Use fixed signed costs, validated typed expressions or named pure calculation functions. Never use eval, arbitrary JavaScript, executable pack code or dynamically imported untrusted handlers. Formula text is reference-only unless translated into a supported safe representation. Contextual calculations (Trigger cap, first/additional Damage Tags, stunting, nested costs, activation/summon exceptions, GM approval and the net cost floor) belong to explicit tested rules-engine operations. Keep original formula text for auditability. Never apply a partial validation result as proof that a Skill is legal.

Tag metadata can drive parameter controls, tooltips, counters, toggles and visibility. New mechanics beyond the supported vocabulary require new reviewed code or manual tracking. Never promise that a Tag editor can implement arbitrary rules without programming. Track unsupported operations and retain the manual workflow.

## 4. Core and extension packs

- **Core pack:** official MUTTS data maintained in the repository, versioned and bundled for offline use. Read-only in the installed app.
- **Campaign packs:** optional setting or campaign data, maintained separately, selected explicitly for relevant characters. No campaign content is shipped in the starter.
- **Custom packs:** locally authored Tags, conditions, reusable definitions and later creation packages. Import/export JSON without accounts or network access.

Use a manifest with stable pack ID, display name, schema version, content version, applicable rules revision, dependencies with explicit compatible versions, source/attribution and file index. Namespace definitions to prevent accidental collisions. Resolve dependencies deterministically and reject ambiguous IDs, missing dependencies and unsupported versions with useful errors. Core replacement/overrides must be explicit, separately approved design decisions; no silent last-loaded-wins behavior. A house-rule pack can propose alternatives, not redefine official rules unnoticed.

### Portable pack preview format

Schema 1 is a single UTF-8 JSON file up to 5 MiB. It uses `format: "mutts-content-pack"`, `schemaVersion: 1`, a `manifest` object, and `tags` and `conditions` arrays. The manifest includes `packId`, `displayName`, `kind` (`custom` or `campaign`), `contentVersion`, `rulesRevision`, `source` with `title`, `attribution`, and `license`, and exact `dependencies` as `{packId, contentVersion}` entries. Tag and condition IDs are scoped to their pack. The bundled `mutts.*` namespace is reserved.

The preview accepts the existing reference shapes for Tags and Banes or Boons. Formula expressions render as text. Dependency checks follow exact bundled and installed versions through the full dependency chain. Installation rechecks dependencies and compares the submitted payload against saved versions in a single IndexedDB transaction. Comparison ignores JSON formatting and object key order and retains array order and text. [Schema 1 example](../apps/companion/examples/content-pack.json)

## 5. Versioning, offline storage and migration

Separate application version, storage/export schema version, rules revision and pack content version. Pin characters to the exact pack versions they use; retain old definitions locally or embed the necessary snapshots/packs in exports. New characters may select newer versions; never silently recalculate existing character builds after an app update.

An explicit migration previews changed definitions, unresolved references, cost/total impacts, affected trackers and any manual decisions. Obtain user confirmation before applying changes, preserve pre-migration backup and roll back on failure. Do not automatically settle how BP changes affect an existing build: ask the owner or GM where needed. Preserve custom names, nested references, current session state and manual overrides. No destructive replacement when importing a pack with a colliding ID/version. Test offline resolution, old version availability, app upgrades and restoration on another device.

## 6. System Mode and authoring workflow

Play Mode is quick session bookkeeping; Build Mode is character editing and construction; System Mode contains the reference/catalog and data-pack tools. Do not require a player to browse the full catalog to use a simple character.

Phase 3: read-only search and filters by category/context, full descriptions, parameters, cost display, source reference, support status, validated import/export and per-character pack selection.

Phase 5: editor for local draft or custom packs. Allow creating/cloning/editing definitions, editing supported parameters and costs, setting supported tracker metadata and compatibility, previewing concrete Tags and costs, checking references and validating the pack. Provide explicit save/export, version comparison and helpful errors. Never mutate the installed core pack directly. To publish an official change, the owner exports a draft, reviews it with Codex, updates RULES.md only when separately authorized, commits data and tests to GitHub, and releases a new core version. No GitHub credential storage or automatic publication in the app.

## 7. Catalog curation and acceptance criteria

During Phase 0, propose schemas and examples for simple, parameterized, nested, context-sensitive and manual-only definitions. Decide folder layout and version retention strategy before coding. During Phase 1, support manual entries, version references and future-compatible persistence. During Phase 3, inventory every Tag and condition in the relevant RULES.md sections (including Wealth & Rewards), transcribe in reviewed batches, and report missing or ambiguous definitions. Provide a source-to-ID coverage inventory. Add packages only when their rules are specified. During Phase 4, add verified automation in small batches. Full authoring editor is Phase 5.

Test category coverage, canonical labels, nested parameters and matching, safe costs, context restrictions, source examples, malformed imports, conflicts, dependencies, offline access, export/import, version pinning, migration previews and recovery. A catalog can be complete as a reference without being complete as an automated rules engine. Report both separately. Consult RULES_REVIEW.md for initial rule questions and fixtures.
