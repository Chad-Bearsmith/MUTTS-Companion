# MUTTS Companion PWA

The root [development instructions](../../AGENTS.md) also apply.

- Make only the checkbox itself clickable. Give each checkbox an accessible name and use separate, non-interactive captions.
- Prioritize quick, legible use on phones at a real table. Core state remains visible; collapse secondary detail, show only relevant trackers. Physical dice and manual tracking must remain usable. Never require players to automate every effect.
- For the Companion, use a local-first design. No accounts, external APIs, analytics, paid services or required connection during play in the MVP. Do not imply browser storage is a guaranteed backup. Support versioned, validated import/export.
- Use `[v.X]` for Companion public build labels, where `X` is the iteration number.
- The root README supplies the public build label. Run `npm ci` at the root and use the workspace scripts for lint, typecheck, unit tests, production build and browser tests.
- GitHub Pages publishes this workspace’s `dist/` at `/MUTTS-Companion/`. Keep the relative manifest identity, launch URL, service-worker scope and bookmarked sheet URLs compatible with installed copies.
- Exercise IndexedDB and versioned backup compatibility when changing persistence. Use the fixed backup fixtures and check that an offline update protects a draft in another tab.
