# MUTTS curated data

Reserved location for the official data packs. No production JSON definitions are included yet: Phase 0 approves the schema and Phase 3 curates and tests the catalogs. See [TAG_LIBRARY.md](../docs/TAG_LIBRARY.md) and [RULES.md](../docs/RULES.md).

Do not treat missing files as missing game mechanics. Do not create empty production catalogs merely to satisfy the proposed tree. Keep player-created data outside the bundled core; user data belongs in local persistence and exports.

Proposed layout:

- `manifest.json` — core pack identity, version, schema version, rules revision, file index and dependencies.
- `tags/` — category JSON files, with contextual Flaw and Reward definitions.
- `conditions/` — Bane and Boon definitions.
- `packages/` — explicitly specified character creation packages.

Changes to official data should be reviewed against [the rulebook](../docs/RULES.md), validated, tested, versioned and committed together with any necessary migration notes.
