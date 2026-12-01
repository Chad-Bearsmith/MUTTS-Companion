# MUTTS Tag Library — proposed design and implementation contract

The offline Reference catalog covers the 220 definitions in Skill Tags, Flaw Tags, and Wealth & Rewards. In Build, **Add Tag** opens the library picker. Type or choose a suggestion in **Search Library Tags**, optionally narrow the results with **Tag Category**, then review and copy the selected Tag. New selections are pinned to their exact catalog version. Inside the picker, use **Add Custom Tag** to enter a Tag manually. Flaws have separate **Add Flaw Tag** and **Add Bane Tag** pickers with matching custom entry buttons. A linked Tag’s name, category, and cost are locked. Its catalog version and reference text appear under **Linked Tag**, above the Tag actions. Its entered variables fill in name placeholders. Choose **Unlink Tag** and confirm to change these locked fields or variable names. Play shows each linked Skill Tag’s saved rule text. [Rulebook](RULES.md)

Build calculates Skill Totals from BP after Function and Tag costs, including the 60 BP Trigger cap and the additional Damage Tag price. Health and Stamina each use their BP directly. Passives show Static Magnitude and remainder BP. Every Tag has a cost field. **Cost Breakdown** lists the Function, then Tags in the same category and alphabetical order as the editor, with any Trigger cap adjustment after the Trigger Tags. Linked costs come from pinned definitions and remain locked. Custom Tags accept signed costs. Core integer formulas use reviewed arithmetic. In Activation, Summon, Cumulative, and Delayed wrappers, enter text in **Variable X** or choose a library Tag by definition and version from the same field. A chosen Tag displays its own variable fields. Text still prices an unambiguous Core binding. Complex formulas and unavailable definitions can be priced manually after unlinking. Use **Approved Cost** to confirm meaningful Restriction credits where applicable. A negative net Tag cost requires an explicit GM approval checkbox. When costs are incomplete, a prior recorded total remains visible with a note. [Creating Skills](RULES.md#creating-skills) · [Rules review](RULES_REVIEW.md)

**Build Review** flags required categories, confirmed Tag prerequisites and explicit conflicts, missing or invalid top-level variables, and GM-approval cases. Function and category checks use assigned categories. Named checks use the exact bundled definition IDs and version. Custom Tags and unavailable definitions remain usable and go to table review. Nested matches, contextual eligibility, and substantive Flaw or Restriction eligibility still require table judgment. Warnings update as the draft changes and allow saving. See [Skill Tags](RULES.md#skill-tags), [Flaw Tags](RULES.md#flaw-tags), and [Wealth & Rewards](RULES.md#wealth--rewards).

Linked Tags use guidance from their pinned definitions. Charges and Uses offer whole-number choices from 1 to 10, as confirmed in R13. A valid linked N starts a Skill counter at N and caps it there. On later edits the count is kept up to the new cap. Charges refill to N after their scene or combat. Uses stay spent across cleanup. Existing values outside those choices stay as saved until changed. Other variables use text entry with rule guidance. Build suggests applicable Skill names, Functions, Tags, and conditions for text bindings such as X. Suggestions use the sheet and offline library, including manual entries on the sheet. Custom entries can still be typed. Custom Tags and unavailable versions retain the manual editor. Nested references and matching remain open under R05. [Rules review](RULES_REVIEW.md#designer-decision-log)

**Reference → Banes & Boons** searches the 43 condition definitions by name or rule text and filters by kind. It includes the chapter’s shared Magnitude and lifecycle rules. The conditions have their own reference version and exact source revision. In Play, **Effects** groups matching Banes and Boons and shows the Magnitude, duration, and active state of each source. Multiple sources share a condition heading with their combined Magnitude. **Reduce matching sources** previews the change to each eligible source. **Add Bane** and **Add Boon** support catalog choices and manual entries. Enable **Allow adding Static Banes and Boons** in Build settings to choose a Static duration on those same forms. Play suggests Skills, Functions, Tags, and relevant condition names for X, plus source names from the sheet and previously entered sources. The Tag Library and Banes & Boons reference searches and the Build Tag picker suggest matching names. Press the same button again to cancel. Passive Boon Tags and Flaw Bane Tags create Static conditions linked to their source build. Generated sources and baselines come from Build. Adjust the current Magnitude, Keep Current Magnitude, and active state in Play. Existing manual entries remain separate. It applies the largest ordinary Skill Total modifier and penalty, plus Fatigue and eligible initiative adjustments. An X that specifies a Skill, Function, or Tag identifies all matching Skills. Linked Tags match by their exact definitions and bindings. Static conditions bind an exact, unambiguous name from the source Tag. Blind and initiative adjustments use the chosen modifier context. Each applied line identifies the condition and source. Players enter current Magnitudes after resolving applications, cumulative or inherited effects, and Magnitude adjustments at the table. A manual condition can supply its entered Magnitude as a signed Skill Total adjustment. [Banes & Boons](RULES.md#banes--boons)

Character and library backups include sheet data, linked Tag snapshots, Play state and folder placement. The official catalog ships with the app and works offline.

## 1. Repository layout and authority

Keep official data separate from application code, in GitHub. Bundle it into the PWA for offline use. The repository is the canonical distribution source, not a runtime API. Applications import the official records from `@mutts/data`.

```text
packages/data/
  index.ts                Static imports and catalog exports
  manifest.json           Ordered index of Tag category files and pack metadata
  tags/                   Official definitions in their Skill, Flaw and Reward contexts
  conditions/reference.json
packages/core/src/        Shared validators, models and calculations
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

## 4. Offline reference and sheet customization

Reference provides searchable official Tags, Banes and Boons. Build offers the same official Tag definitions and supports custom Tags with their own names, costs and variables. In Effects, a player can choose a catalog condition or enter a manual Bane or Boon. Each custom entry belongs to its sheet.

Keep each linked Tag’s exact catalog version, definition ID and readable snapshot. A player can inspect an older snapshot and unlink it to enter a manual cost. Character and library backups preserve these records and session state. Updates to the official catalog are reviewed in the repository and ship with a Companion release.
