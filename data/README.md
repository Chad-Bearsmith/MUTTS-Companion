# MUTTS Core data

The offline core pack contains all 220 Tag definitions in the Skill Tags, Flaw Tags, and Wealth & Rewards chapters. The data includes source section rules, stable definition IDs, reference costs, and parameter metadata. [Rulebook](../docs/RULES.md) · [Tag library design](../docs/TAG_LIBRARY.md)

- `manifest.json` records the pack and schema versions, rulebook revision, source credit and license, file index, and section rules.
- `tags/` holds the definitions by category and context. Flaw-only Banes and Reward variants have separate entries.
- `conditions/` and `packages/` are reserved for later curation.

The bundled reference uses rulebook text with formatting adapted for the app. Designer rulings are marked separately. Charges and Uses use the bounds from ruling R13. Formulas are displayed as reference text. [Designer decision log](../docs/RULES_REVIEW.md#designer-decision-log)

Build can copy a definition’s label, category, and variable names into an editable manual Tag. These copies stay self-contained in character backups. Pack links, automatic costs, and build validation are later steps.
