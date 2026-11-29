# MUTTS curated data

The bundled core pack starts with Function, Range, Expertise, Effect, and Flaw Function Tags. The first parameterized entries are Remove X, N Charges, and the Reward Tag N Uses. It carries a pack version, the source rulebook revision, signed reference costs, and independently written summaries. The remaining categories, conditions, and packages are curated in later batches. See [TAG_LIBRARY.md](../docs/TAG_LIBRARY.md) and [RULES.md](../docs/RULES.md).

Do not treat missing files as missing game mechanics. Do not create empty production catalogs merely to satisfy the proposed tree. Keep player-created data outside the bundled core; user data belongs in local persistence and exports.

Core pack layout and planned additions

- `manifest.json` — core pack identity, version, schema version, rules revision, file index and dependencies.
- `tags/` — category JSON files, including a separate Flaw Function file. Other Flaw and Reward definitions follow later.
- `conditions/` — Bane and Boon definitions.
- `packages/` — explicitly specified character creation packages.

Changes to official data should be reviewed against [the rulebook](../docs/RULES.md), validated, tested, versioned and committed together with any necessary migration notes.

The System reference uses this batch as read-only data. Existing character sheets continue to use manual Tag instances. Tests compare each published category’s coverage and costs against its rulebook section.

Pack schema 2 adds integer and Tag-reference parameters and formula text. The Charges and Uses bounds come from [designer ruling R13](../docs/RULES_REVIEW.md#designer-decision-log). Formula text is displayed for reference.
