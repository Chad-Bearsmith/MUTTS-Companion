# Shared Combat

The Companion keeps its offline Combat Tracker in IndexedDB. Shared Combat uses one SQLite-backed Cloudflare Durable Object per chosen encounter code (per room ID for legacy invitations). The room stores encounter copies of joined sheets. The sheet library is local to its device. Hosts may add multiple distinct Characters and numbered Enemies. Anyone with the code or a legacy invitation can view the encounter and join with one Character. Only the host receives its own list of Character library IDs. The host and player credentials stay in their respective browsers. End Shared Encounter removes all copies. Codes are case-insensitive and reusable after closure or seven days of inactivity. Each use has a fresh instance ID so older sessions cannot resume a later combat.

Visible seats receive committed changes over hibernating WebSockets. Each tab keeps its latest seat-specific view in memory. When connecting, it reuses the view if the socket confirms the same revision. A missed revision fetches a current snapshot. Turn changes, sheets, per-combatant metadata, and each entity’s play state have separate SQLite records. The first access to an older room moves its data to those records in a single transaction and preserves its invite and seat credentials.

From the repository root, run `npm ci` and `npm ci --prefix tools/author` to install the workspace and the repository's pinned Wrangler CLI.

```sh
tools/author/node_modules/.bin/wrangler dev --local --config tools/combat/wrangler.jsonc --port 8799
VITE_COMBAT_API=http://127.0.0.1:8799 npm run dev -- --port 4195
```

With both services running, exercise the two-seat browser test:

```sh
MUTTS_SHARED_TEST_URL=http://127.0.0.1:4195 npm run test:browser -- shared-combat.spec.ts
```

Deploy from the repository root with `tools/author/node_modules/.bin/wrangler deploy --minify --config tools/combat/wrangler.jsonc`. The public Companion defaults to the mutts-combat Worker on neckbearmc.workers.dev. The shared combat workflow releases from `main` when the Worker, shared rules, official data, or build dependencies change. It tests with a local Worker, deploys to the existing production Worker, then runs the same GM and player tests against the hosted service. A manual run on `main` repeats the release. GitHub Actions needs a repository secret named `CLOUDFLARE_API_TOKEN` with Workers Scripts write access for the account that owns `mutts-combat`.
