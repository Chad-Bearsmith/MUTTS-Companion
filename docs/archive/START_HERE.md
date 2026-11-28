# Start here — repository setup and first Codex task

Archived from the initial Phase 0 setup. See [current project documentation](../README.md).

1. Create a new private GitHub repository named `mutts-companion` at https://github.com/new. Add a README and Node .gitignore if desired; do not select a software license yet.
2. Extract the starter ZIP. Upload the included files and data folder directly to the repository root (not inside another nested directory), using Add file > Upload files. If you initialized a README, replace it with this package's README.md. Commit the files to main. Do not upload unrelated project files or credentials.
3. Open Codex at https://chatgpt.com/codex (or your preferred Codex client). For cloud tasks, connect/authorize GitHub and select this repository; use the default environment setup for planning. Alternatively, clone it and open the folder in a local Codex client. The exact connection screens may vary by client/account.
4. Start with the prompt below. Review the proposed plan before authorizing implementation. No npm install or Node setup is required to review these Markdown documents.

## First Codex task (copy this)

Read AGENTS.md, RULES.md, SPECIFICATION.md, ROADMAP.md, RULES_REVIEW.md, TAG_LIBRARY.md and data/README.md in this repository. I am the designer of MUTTS, and this is a new standalone, setting-agnostic companion PWA for in-person play. There is no existing application code or useful FoundryVTT implementation to reuse.

Perform Phase 0 only. Create ARCHITECTURE.md with a recommended architecture, folder structure, data model, offline and backup strategy, mobile screen flow, rules/Tag representation, a proposed library schema with representative examples and a pack versioning/migration strategy, Play/Build/System Mode boundaries, and a concrete sequence of small implementation tasks for the manual-first MVP. Identify which parts of the rules can be supported without automation and which need my decisions. Update RULES_REVIEW.md with any additional genuine ambiguities, citing exact rule sections. Distinguish rule-derived requirements from your design recommendations. Do not change RULES.md, invent mechanics, add dependencies, populate a production Tag catalog, scaffold code, or implement the full application yet. Keep the proposed stack simple. Finish by listing decisions I should approve and the first implementation task you recommend. Open a reviewable change if the client supports that workflow; do not merge or deploy it.

## After approval

Give Codex the approved plan and ask it to implement only the first milestone/task. Review the diff and test results before accepting changes. Use separate tasks for bug fixes, UI iterations and individual mechanics. Ask for tests tied to the actual rules. Do not approve broad automation before basic offline play has been tested.
