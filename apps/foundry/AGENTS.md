# MUTTS Foundry system

Follow the [repository instructions](../../AGENTS.md). Target Foundry VTT v14 Stable 12 (Build 370). Use v14 DocumentSheetV2 and TypeDataModel APIs. Keep Foundry globals inside this workspace.

- Keep the system ID `mutts` stable. Match the system manifest and workspace package versions. Build with `npm run build:foundry` from the repository root.
- Store character and enemy roots as Actors and their top-level Skills and Flaws as embedded Items. Keep native document IDs separate from portable IDs. Preserve Independent ownership, manual Tags, readable Tag snapshots, official library references and current play state through exchange.
- Use shared core calculations and the official data package. Require an explicit user action for changes to a document. Keep table decisions with the players and GM.
- Test the packaged system in a disposable world before claiming Foundry compatibility. Record the actual build and distinguish adapter tests from running Foundry.
- Publish every approved Foundry build when merging it into main. Update the package, lockfile and public manifest, commit the versioned ZIP in the same push, and verify the public manifest and download.
