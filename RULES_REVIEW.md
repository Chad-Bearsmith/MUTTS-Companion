# Rules review and test targets

This is an initial, non-exhaustive review of RULES.md. It records questions for the owner, not corrections or additional rules. Keep each entry open until explicitly resolved. Add source section, decision, date and tests as implementation proceeds.

## Open questions

| ID | Source | Question / implication |
|---|---|---|
| R01 | Character Creation Packages; Enemy Rules; GM Guidelines | Many Heroic/Legendary/Mythic packages and other sections use XXX. Do not supply numbers or mechanics; support manual entry and defer validation. |
| R02 | Basics & Dice Rules, Always Round Up; Degrees of Success/Failure | Confirm mathematical ceiling for negative fractions where signed calculations occur, if relevant. Do not substitute conventional rounding. |
| R03 | Damage & Defeat; Combat Rules, Action Point Threshold | Clarify behavior if a change in Health modifiers makes existing damage exceed the new Defeat Threshold, and how the threshold and explicit Defeated state are updated. AP Threshold is an end-of-turn limit, not a per-turn cap. |
| R04 | Creating Skills; Skill Tags, Restriction Tags | A restriction only earns points if meaningfully limiting; cost floor can be overridden by GM. Decide how the UI represents these approvals and records manual cost overrides. |
| R05 | Skill Tags, Tag Variables; Bane/Boons; Flaw Tags | Confirm representation of nested references, custom names, variable binding and matching where a parameter intentionally remains unspecified. Preserve original labels. |
| R06 | Banes & Boons; Passive Skills; Flaw Rules; Independent Skills | Specify automation examples for distinct static sources, repeated non-static applications, Cumulative and Stackable interactions, Permanent, Activated/Inactivate, and shared/inherited effects. Do not combine sources destructively. |
| R07 | Skill Improvement; Training Skills & Learning New Skills | Confirm data handling for Passive remainder BP, Independent entity budgets and session progression. Existing rules are not to be replaced with conventional leveling. |
| R08 | Wealth & Rewards, Reward Tags and examples | Some reward Tags require GM approval outside rewards; confirm validation policy and transfer/attachment behavior for the companion before automated transfer. |

## Initial verified example fixtures to implement later

Source: Example Skills, 100 Build Point Skills. These are useful expected results, not an exhaustive mechanics suite.

| Skill | Tags / basis | Expected |
|---|---|---|
| Fire Bolt | [Action] [Attack] [Fire] [0] [1] [2] | BP 100, Tag cost 40, Skill Total 60 |
| Strike | [Action] [Attack] [Bludgeoning] [0] | BP 100, Tag cost 30, Skill Total 70 |
| Cure Wounds | [Action] [Recover] [0] | BP 100, Tag cost 55, Skill Total 45 |
| Fire Resistance | [Passive] [Reduce Fire] | BP 100, Tag cost 15, Static Magnitude 17 |
| Athletics | [Expertise] [Limited] | BP 100, Tag cost 25, Skill Total 75 |
| Robo-Tentacle | [Independent] [Autonomous 1] [Anchored] | BP 100, Tag cost 90, Skill Total 10; subordinate Tentacle Smack bought separately |

Additional source-based regression targets (implement only when the associated mechanic is approved):

- Basics: roll 70 against total 70 succeeds at 0 DoS; 71 fails at −1; 44 is Critical; 100 is Critical and unchanged by reversal; 41 reverses to 14. Untrained roll has total 25, no Improvement or Tags. Include roll 01 reversal and totals above 100.
- Skill Rules: Skill Total can exceed 100; Passive is not rolled normally, and excess BP is retained on Improvement. Trigger Tag total cost capped at 60; first Damage Tag costs 10, additional cost 5; stunted Damage Tags cost 10. Net Tag cost below zero requires explicit GM approval. Do not subtract failed opposing effects from DoS.
- Combat: base Health 60 gives Defeat Threshold 180; base Stamina 40 gives AP Threshold 4. AP above that threshold is allowed during the turn. Stamina success with Final DoS 26 grants 4 AP; failure grants 2. Validate modifiers and exception paths separately.
- Effects: normal reapplication to current non-static magnitude 5 with new magnitude 8 gives 8; reapplication with 3 gives 6. Magnitude reaches 0 → remove unless separate static/reset behavior applies. Different effect instances and custom variables must remain distinguishable.
- Progression: Improvement once per Skill per session; success +2 BP, Critical Success +3, failure +4, Critical Failure +5. Passive training-only marking; no Improvement for [No Improvement].
- Independent: an Independent Skill acts on parent turn, uses parent AP by default and has own damage/effects; [Autonomous N] and [Self-Directed] modify AP handling. Test parent Defeated with and without Autonomous.

Check all fixtures directly against RULES.md before turning them into executable tests. If rules change, update the fixture, source reference and rules-version tracking together.

## Library-specific review and test targets

- Review every definition against its source section, including Reward-only variants and Flaw-specific Bane Tags. Distinguish same-name Tags with different context or cost. Preserve the original formulas, descriptions, compatibility and variable binding wording; flag missing constraints rather than adding them.
- Do not assume the illustrative N Charges slider from earlier UI discussions defines a legal parameter range. Confirm any bounds not stated in RULES.md before enforcing them.
- Test nested Tag references, including [On X] with an unspecified nested N where the rules permit it, and cost calculations that depend on context (additional Damage Tags, Trigger cost cap, Skill Stunting, activation/summon variants).
- Test official and custom pack collisions, missing dependencies, malformed/cyclic nested references, unsupported formulas, duplicate IDs, and round-trip preservation of custom named Banes/Boons. These are software validation tests, not new game rules.
- Test that changing a core Tag cost in a new pack version does not change existing characters until explicit migration; migration must preview changes and preserve an exportable pre-migration state.
