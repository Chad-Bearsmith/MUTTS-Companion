# Instructions for coding agents

## Project purpose and authority

This repository houses the standalone, genre-agnostic MUTTS Companion PWA and is the planned home of a separately distributable FoundryVTT game system. Follow the approved migration milestones in docs/ROADMAP.md. Keep the common rules and data models independent of React, FoundryVTT, storage, and platform APIs. Both apps use the same versioned official Tag Library. Each app owns its adapter, build, version and distribution.

Automate calculations and bookkeeping. Players and GMs determine target legality, reactions, Skill eligibility, combat resolution and subsequent actions. Follow applicable subordinate AGENTS.md files when working in an application workspace.

Read docs/RULES.md, docs/SPECIFICATION.md, docs/ROADMAP.md, docs/RULES_REVIEW.md, docs/TAG_LIBRARY.md and packages/data/README.md before substantial changes. docs/RULES.md is the supplied system's rules authority; the other documents describe proposed software behavior, not replacement mechanics. If a source is contradictory, incomplete, or ambiguous, document the precise section and question in docs/RULES_REVIEW.md and ask the owner before implementing the disputed mechanic. Do not silently fix rule text, invent a missing rule, or reinterpret a rule for convenience. Preserve XXX placeholders. The owner can approve changes explicitly; record them with rationale and update tests and documentation. Continue unrelated work where feasible.

## Design principles

- Everything is a Skill. Avoid hardcoded classes, levels, attributes, equipment slots, spells or setting-specific assumptions. Health and Stamina are the Universal Skills. Flaws are distinct negative Skills; support their own point rules.
- Build Points, Skill Totals, Static Magnitudes, current Magnitudes, and Flaw Points are not interchangeable. Do not cap Skill Totals at 100. Do not silently treat negative Tag costs as zero individually.
- Data-driven where practical: separate Tag definitions from concrete parameterized Tag instances and from rules execution. Use stable IDs, not names, for references. Distinguish similarly named Tags in different contexts. Keep custom names and variables intact.
- Follow docs/TAG_LIBRARY.md for library architecture. Official definitions must be repository-controlled, versioned, and bundled for offline use; Companion custom entries belong to individual sheets. Shared pack support is separate from Companion. Do not silently migrate characters, replace official definitions, or execute imported code/formulas. Preserve exact pack/version references and dependencies. Distinguish description, cost, validation, tracker and execution support.
- The number of Skills, Tags, Flaws and active effects is variable. Independent Skills own subordinate Skills, Flaws, damage and effects; do not treat them as ordinary equipment or blindly grant separate Action Points.
- Separate permanent character build data from mutable session state. Preserve distinct Static and non-Static effects and their source identities. Track Defeated explicitly rather than inferring it solely from Damage Value.

## Engineering workflow

- When committing for the owner, verify the connected GitHub account is `Chad-Bearsmith` (ID `46057286`). Run `node tools/git-identity.cjs --owner` from this repository's root before committing or pushing, including after a fresh checkout or reset. This sets the owner's GitHub no-reply identity for this checkout. Keep hooks enabled, check author and committer before pushing, and omit Codex credit trailers. Preserve other contributors' and GitHub Actions' own identities.
- Build UI mock-ups for Companion and Foundry in an isolated preview using the current app's actual components or templates, styles and icons. Before sharing, compare each flow with the running version on desktop and, where supported, phone layouts. Check entry points, conditional controls, permissions, follow-up steps and sample calculations. Show the current version alongside proposed changes and identify any simulated or unverified behavior. Keep mock-ups separate from implementation until approved.
- Implement one approved migration milestone at a time. The current package boundaries and baseline are recorded in docs/ROADMAP.md. Companion development continues independently.
- Prefer TypeScript strict mode, small pure functions for mechanics, and a UI separated from persistence and rule logic. Exact libraries are proposals until approved. Never evaluate arbitrary user-provided formula strings as code.
- Store derived values as calculations when appropriate; avoid duplicate sources of truth. Allow an explicit manual entry/override when a rule is not automated, with clear indication of that fact. Do not claim validation is complete until it is.
- For each automated mechanic, cite the rule section in tests or implementation notes; test source examples, boundary cases, and known exceptions. Add regression tests for every confirmed bug. Do not encode speculative behavior as a test of the official rules.
- Validate imported data before replacing existing data. Avoid destructive migrations; test version changes and provide backup/export. No secrets in the repository.
- Before reporting completion, run available lint, typecheck, tests and build commands; state what was actually run and what failed or was not tested. Check mobile layout and offline behavior when relevant; distinguish simulated checks from real-device checks.
- Summarize changes, affected files, test results, unresolved decisions and next suggested task. Land approved work directly on main in reviewable commits. GitHub Pages is the approved public test deployment and builds the app from main. Obtain owner approval for any other deployment or publication.
