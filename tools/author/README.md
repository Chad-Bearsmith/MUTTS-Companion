# MUTTS Editor

Open the editor on the existing author Worker and sign in with the authorized GitHub account. Contents switches between the rulebook, the Tag Library, and Banes & Boons. Chapter Settings controls names, nesting and order. Separate paragraphs with a blank line. Use `#`, `##` or `###` followed by a space for headings, and `**text**` for bold. Start list items with `• ` or a number and a period such as `1. `. A single fully bold bullet followed by a paragraph keeps the description aligned beneath the entry. Use `---` on its own line for a divider. Start a paragraph with `::formula ` for a highlighted formula or `::example ` for an inset example. Remove the marker to return to ordinary text.

Edits autosave to the private Durable Object. Other devices load the saved revision when opened or refocused. A conflicting write preserves local edits for export. Review & Publish shows changes against the repository release and asks for confirmation before committing. Draft Backup exports and imports JSON files. Recovery reloads the saved draft or restores the published version.

The Worker reads and publishes `packages/data/releases/srd.json` on main. Each reviewed commit includes the chapters and edited catalog definitions together. The Companion bundles the release for offline use on its next Pages build. Existing Charges drafts are carried into the private editor on first use.

Install the workspace dependencies with `npm ci` at the repository root. From this directory, use Node 24 and `npm ci`, then `npm exec -- wrangler deploy --dry-run` to build. Deploy to the existing mutts-author Worker with its DRAFTS binding and ChargesDraft class to retain drafts, owner sessions and GitHub App registration. GitHub credentials stay in the Worker. The manifest supports Add to Home Screen on mobile.

Before publishing, confirm that changes to programmed behavior (such as turn timing or roll resolution) have matching gameplay code. Supported catalog edits use the shared data directly. The published revision records this review against the exact draft digest. Foundry tests and publishes the corresponding system update from main.

Chapter Preview builds the Companion reader and its styles from this checkout. Its private frame receives the current draft in memory. Contents, Search Rules, and reference links all use the draft chapters and catalog overrides.
