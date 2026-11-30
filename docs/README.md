# MUTTS Companion documentation

A mobile-first, offline-first companion for in-person play of MUTTS (Modular Universal Tag-based Tabletop System). It complements physical dice and tabletop interaction rather than replacing them with a virtual tabletop.

**Status:** The manual MVP candidate includes local characters, Build editing, Play trackers for characters and their Independent Skills, JSON backup and restore, and a searchable offline Tag reference.

## Run locally

Use Node.js 24 LTS. Run the following commands from the repository root. The dev, preview, build and browser test commands target the Companion. Root lint, typecheck and unit checks also cover the shared workspaces. To build it directly, use `npm run build --workspace mutts-companion`. The standalone site is written to `apps/companion/dist/`.

```sh
npm ci
npm run dev
```

To try offline access, run `npm run build` followed by `npm run preview`. Open the local preview and wait for **Latest Version** before disconnecting or reloading. Character records are stored in the current browser profile and origin.

Run `npm run lint`, `npm run typecheck`, `npm test` and `npm run build` for the project checks. To run the Chromium checks, install the test browser with `npx playwright install chromium` and run `npm run test:browser`. Set `MUTTS_CHROMIUM_PATH` to use an existing Chromium executable.

## GitHub Pages test site

The deployment workflow builds the app from `main`, runs the project checks, and publishes the built app folder. Enable **GitHub Actions** as the source under **Settings → Pages**. For the first deployment, run **Deploy MUTTS test site** from the Actions tab once Pages is enabled. GitHub Pages serves the test app publicly over HTTPS. Character records remain in the browser that created or restored them.

## Backup and restore

Use **Export character** on a character page or **Export library** under **Backups**, then keep the JSON file outside browser storage. Choose a backup file in **Backups** to preview what will be restored. Matching character IDs import as copies by default. To replace a saved character, select it explicitly and use **Export saved version** if you want a separate copy first.

Backups include character sheets, Play state, pack selections, and the available local packs those characters use. The current exporter writes backup schema 18. The reader accepts schemas 1–18. Embedded packs and their exact dependencies have been supported since schema 7. Single-character exports carry the sheet and its Play state. Library exports can also include folders and sheet placement. Restore previews any embedded packs and adds those packs and the characters together. Files over 32 MiB are rejected. For a larger library, export individual characters. Export and restore work offline.

## Tabletop playtest

On the phone you plan to use at the table, open the test build once and wait for **Latest Version**. With airplane mode on, use physical dice and record a short session with a simple character, then repeat with an Independent Skill, multiple effect sources, and a persistent Uses counter. Leave a Skill marked Pending, close and reopen the app, and confirm the mark and counters are still there. Export the library, restore it in a separate browser profile after its first load, and check both sheets. Record the phone, browser, and whether you used the Home Screen installation.

## Start here

- [AGENTS.md](../AGENTS.md): persistent instructions for Codex and other coding agents.
- [RULES.md](RULES.md): standalone MUTTS rules, converted from the supplied Word document; preserves draft placeholders and wording. The original Word document remains the reference if conversion introduces ambiguity.
- [SPECIFICATION.md](SPECIFICATION.md): proposed product scope, interface and technical requirements.
- [ARCHITECTURE.md](ARCHITECTURE.md): approved manual-first architecture and implementation sequence.
- [ROADMAP.md](ROADMAP.md): incremental implementation and acceptance criteria.
- [RULES_REVIEW.md](RULES_REVIEW.md): initial questions, examples and regression-test targets; not new rules.
- [TAG_LIBRARY.md](TAG_LIBRARY.md): proposed Tag catalog, data packs, versioning, editor and implementation requirements.
- [packages/data/README.md](../packages/data/README.md): official Tag and condition catalogs and contributor workflow.
- [Original setup and Phase 0 brief](archive/START_HERE.md)

The Companion runs independently of FoundryVTT. The [repository roadmap](ROADMAP.md) covers the planned Foundry system and shared packages.

## Licensing

MUTTS rules are provided under [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/), as stated in RULES.md. RULES.md is a format conversion of the supplied rulebook, not a mechanics revision. The owner should confirm attribution details before public distribution. Application-code licensing has not been selected. Do not apply a software license or publish the app without the owner's approval.
