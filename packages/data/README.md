# MUTTS Core data

[Current SRD and official library overrides](releases/srd.json) contain the published chapters and changes since the original reference. The original files stay pinned so older sheet references remain identifiable.

The offline core pack contains all 220 Tag definitions in the Skill Tags, Flaw Tags, and Wealth & Rewards chapters. The separate condition reference contains all 25 Banes and 18 Boons and their seven shared rules. [Original rulebook](../../docs/RULES.md) · [Tag library design](../../docs/TAG_LIBRARY.md)

- `manifest.json` records the pack and schema versions, rulebook revision, source credit and license, file index, and section rules.
- `tags/` holds the definitions by category and context. Flaw-only Banes and Reward variants have separate entries.
- `conditions/reference.json` records the version, exact source revision, stable condition IDs, and read-only descriptions. General Bane & Boon rules come exclusively from the published Rulebook chapter. The baseline catalog carries no general guidance. It versions separately from Tag pins.
- `index.ts` exports `manifest`, `tagFiles`, and `conditions` from `@mutts/data`. When adding a category file, update its static import and the manifest together.

The bundled reference uses rulebook text with formatting adapted for the app. Designer rulings are marked separately. Charges and Uses use the bounds from ruling R13. Formulas are displayed as reference text. [Designer decision log](../../docs/RULES_REVIEW.md#designer-decision-log)

Build pins library selections to an exact version and stores readable Tag snapshots in character backups. The app previews supported costs and reports advisory Build checks by stable definition ID. Custom entries and unresolved rules can be managed at the table.

The original author pilot published Charges revisions to `releases/charges.json` on explicit author confirmation. The entries are ordered and append-only. Each entry supersedes the Charges rule and Restriction Tags introduction in the baseline rulebook. Its digest covers the six authored fields (label, rule, minimum N, maximum N, BP step and introduction). The bundled catalog applies the latest entry, and Companion refreshes existing official links by stable definition ID when reading a sheet or restoring a backup. Custom Tags and entered values stay with the sheet. Companion includes publications on its next successful Pages build. Companion and Foundry resolve older official sheet links through the shared rules adapter.

The full author editor now publishes `releases/srd.json`. Its ordered chapters carry the reader text, including shared category and condition guidance. Its Tag and condition records override the baseline by stable ID or add a new definition. One GitHub commit publishes a reviewed draft. Companion reads `publishedCore` and `publishedConditions` from that release. The original Charges ledger retains historical pins. The editor source and publishing workflow are in [tools/author](../../tools/author/README.md).
