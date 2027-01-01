# Rules review and test targets

This is an initial, non-exhaustive review of RULES.md. It records questions for the owner, not corrections or additional rules. Keep each entry open until explicitly resolved. Add source section, decision, date and tests as implementation proceeds.

## Questions and source references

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

### Additional Phase 0 questions

See the decision log below for current status. Players can use the manual sheet and trackers while the table adjudicates open cases.

| ID | Question for the designer | Exact rule sections |
|---|---|---|
| R09 | AP Threshold calls out Stamina penalties. Do general Stamina bonuses such as Boost Stamina also change AP retention, or is the threshold adjusted only by penalties? At end of turn, which roll-specific adjustments, if any, still count? | [Combat Rules → Action Point Threshold](RULES.md#action-point-threshold) · [Banes & Boons → Boons, Boost X and Boost Initiative](RULES.md#boons) · [Basics & Dice Rules → Difficulty Modifiers](RULES.md#difficulty-modifiers) |
| R10 | Ignore says the Skill Total Penalty equals the ignored Tag's cost. For a restriction with a cost of −10 BP, is the intended adjustment −10? If a redundant restriction earned zero BP, should Ignore use the printed cost or the cost credited to the build? | [Skill Tags → Unique Tags, Ignore](RULES.md#unique-tags) · [Skill Tags → Restriction Tags, opening rule and If X](RULES.md#restriction-tags) |
| R11 | Automatic says to react immediately every time one of its Trigger Tag conditions is met. Reaction Skills can be used once per trigger event, and the Automatic Vampiric Drain example requires a resolved success. Should an Automatic reaction with a result-dependent restriction wait for the corresponding initial or final result? If several conditions of one Automatic Skill match the same event, at which point is its single reaction spent? | [Skill Rules → Reaction Skills](RULES.md#reaction-skills) · [Skill Tags → Restriction Tags, Automatic, If Initial Success and If Success](RULES.md#restriction-tags) · [Example Skills → Reaction Skills, Vampiric Drain](RULES.md#reaction-skills-1) |
| R12 | When one trigger event has both success and failure across targets or effects, does If Success or If Failure test the specific recipient/effect, any result, or the event as a whole? How does that work when the reaction targets the initiator rather than one recipient? | [Skill Rules → Multiple Targets (or Selections)](RULES.md#multiple-targets-or-selections) · [Adjustments to Final Degrees of Success](RULES.md#adjustments-to-final-degrees-of-success) · [Reaction Skills](RULES.md#reaction-skills) · [Skill Tags → Restriction Tags, If Success and If Failure](RULES.md#restriction-tags) |
| R13 | What are the legal N values for Charges and Uses? The printed formulas give a zero cost at N=11 and a positive cost for higher N. Are those counts permitted, and may N be zero? | [Skill Tags → Restriction Tags, N Charges](RULES.md#restriction-tags) · [Wealth & Rewards → Restriction Tags, N Uses](RULES.md#restriction-tags-1) |
| R14 | If penalties reduce effective Health to zero or below, is there a floor on effective Health or on Defeat Threshold? A negative threshold would conflict with the minimum Damage Value of zero. | [Basics & Dice Rules → Skill Total Modifiers/Penalties](RULES.md#skill-total-modifierspenalties) · [Damage & Defeat → Damage Value](RULES.md#damage-value) · [Defeat Threshold](RULES.md#defeat-threshold) |
| R15 | The Enchanted Sword example uses Cumulative Boost Attack on a Passive. Cumulative describes adding a new application to the current Magnitude, while Stackable describes combining Static sources. In the sword example, which Static sources can combine, and does the sword need Stackable as well? | [Skill Tags → Boon Tags, Cumulative X](RULES.md#boon-tags) · [Unique Tags, Stackable](RULES.md#unique-tags) · [Skill Rules → Passive Skills](RULES.md#passive-skills) · [Wealth & Rewards → Example Skill Rewards, Enchanted Sword](RULES.md#example-skill-rewards) |
| R16 | Zero Final DoS is successful with a zero result, while Move To changes position without a numeric distance from DoS. Does a successful 0 Final DoS move the user and create its movement trigger? If a Critical Failure is adjusted to 0, does the primary effect still fail and leave only the chosen or specified critical consequence? | [Skill Rules → 0 Final Degrees of Success](RULES.md#0-final-degrees-of-success) · [Criticals & Final Degrees of Success](RULES.md#criticals--final-degrees-of-success) · [Skill Tags → Unique Tags, Move To](RULES.md#unique-tags) |
| R17 | If Initial Failure refers to “at least −1 initial Degrees of Failure.” Does it match every initial result of −1 or lower, mirroring the success restriction's test at 0 or higher? | [Basics & Dice Rules → Degrees of Success/Failure](RULES.md#degrees-of-successfailure) · [Skill Tags → Restriction Tags, If Initial Failure and If Initial Success](RULES.md#restriction-tags) |
| R18 | An Under-wounded Flaw that applies Hinder Health can lower its own qualifying threshold and make itself ineligible, restoring the threshold. Is eligibility checked against the threshold excluding the effect being gated, against a prior snapshot, or in another order? | [Flaw Tags → Flaw Tags, Under (N×10)% Wounded](RULES.md#flaw-tags-1) · [Flaw Tags → Bane Tags, Hinder X](RULES.md#bane-tags-1) · [Damage & Defeat → Defeat Threshold](RULES.md#defeat-threshold) |
| R19 | Extended Downtime allows Training as an activity, while Training a Skill says to mark at session end and improve once per session. If a Skill is trained during Extended Downtime, when is its Improvement rolled, and which session's limit applies if the downtime occurs between sessions? | [Skill Rules → Training a Skill](RULES.md#training-a-skill) · [Training Skills & Extended Downtime](RULES.md#training-skills--extended-downtime) · [Skill Improvement](RULES.md#skill-improvement) · [Scenes & Downtime → Extended Downtime Activities](RULES.md#extended-downtime-activities) |
| R20 | The Healing Flask's printed Tags sum to −75 BP, consistent with its 25 BP creation cost and Skill Total 100. Do Reward examples with negative net Tag costs assume individual GM approval, or does being a Reward supply an exception to that approval requirement? | [Skill Tags, net Tag cost rule](RULES.md#skill-tags) · [Wealth & Rewards → Restriction Tags, N Uses and No Improvement](RULES.md#restriction-tags-1) · [Example Skill Rewards, Healing Flask](RULES.md#example-skill-rewards) |
| R21 | Reset explicitly zeros an Independent Skill's Damage Value at the end of combat or a scene, even while Defeated. During combat, damage reaching zero can end Defeated, but a critical recovery failure locks both damage reduction and clearing Defeated until combat ends. When Reset coincides with combat end, does it also clear Defeated, including after that critical failure? | [Skill Tags → Independent Tags, Reset](RULES.md#independent-tags) · [Damage & Defeat → Recovering from Defeated](RULES.md#recovering-from-defeated) |
| R22 | Flaw Permanent names Blind as an example of a Bane whose results do not depend on Magnitude and uses a special cost-based required Magnitude for such Banes. The Blind condition, however, imposes a Skill Total Penalty equal to Magnitude. Does the special requirement apply to Blind? | [Flaw Tags → Flaw Tags, Permanent](RULES.md#flaw-tags-1) · [Banes & Boons → Banes, Blind](RULES.md#banes) · [Example Flaws → 145 Flaw Point Flaws, Blind](RULES.md#145-flaw-point-flaws) |
| R23 | On Stamina and On Health grant full BP for Self-Active with Self Only, and for Reactive with Recipient Only and Source Only, despite redundancy. With other triggers, how should the table decide which Tag keeps its credit if the combination is redundant, especially when Self Only is a Range Tag? | [Skill Tags → Trigger Tags, On Stamina and On Health](RULES.md#trigger-tags) · [Restriction Tags, meaningful impact and named Restrictions](RULES.md#restriction-tags) · [Range Tags, Self Only](RULES.md#range-tags) |
| R24 | Compel X and Controlled by X give priority to the highest Magnitude. If two different compulsions or controllers tie for highest, who decides which one has priority, and when is the tie revisited? | [Banes & Boons → Banes, Compel X and Controlled by X](RULES.md#banes) |
| R25 | Amplify Fatigue and Reduce Fatigue refer to all Fatigue applied to an entity. Do they change each incoming application once, or do they continuously adjust every current Fatigue Magnitude when either effect changes or expires? How should this interact with distinct Static and non-Static Magnitudes? | [Banes & Boons → Banes, Amplify Fatigue and Fatigue](RULES.md#banes) · [Banes & Boons → Boons, Reduce Fatigue](RULES.md#boons) · [Flaw Rules, distinct Static and non-Static Banes](RULES.md#flaw-rules) |
| R26 | For Permanent Flaws with Control, Disable X, Inactivate X, a custom Z Bane, or the generic Compel Tag, which Banes should use a Static Magnitude equal to the Bane's cost? Some use Magnitude only for duration or priority. Compel X and Misfortune have established examples or explicit wording. | [Flaw Tags → Flaw Tags, Permanent](RULES.md#flaw-tags-1) · [Skill Tags → Bane Tags](RULES.md#bane-tags) · [Banes & Boons → Banes](RULES.md#banes) |
| R27 | Which points are spent first when a Skill qualifies for a dedicated Expertise or Defend budget and the general or earned Flaw BP pool? The same question applies to the general and earned Flaw BP pools on Flexible Basic Characters and Basic Enemies. The designer resolved the priority below. | [Well-Rounded Basic Package](RULES.md#well-rounded-basic-package) · [Flexible Basic Package](RULES.md#flexible-basic-package) · [Basic Enemy Build Points](RULES.md#basic-enemy-build-points) · [Flaw Points](RULES.md#flaw-points) |
| R28 | Which official Tag definitions may be selected more than once on one Skill or Flaw, and what makes two bindings distinct? The catalog describes parameters and category limits but has no repeatability field. | [Tag Variables](RULES.md#tag-variables) · [Expertise Tags](RULES.md#expertise-tags) · [Flaw Tags](RULES.md#flaw-tags) |
| R29 | Does Rest clear only the Fatigue from missed Intervals, or all Fatigue before the Health roll? | [Resting](RULES.md#resting) · [Going Without Rest](RULES.md#going-without-rest) |

## Designer decision log

**SRD edition 42 · Criticals and [Automatic].** The owner confirmed that GM discretion includes choosing one Critical Success outcome on an [Automatic] Skill. All four choices remain available. Foundry routes the choice to the GM before costs and effects. Companion leaves the choice at the table. The table still determines [If Success] and [If Failure] eligibility against the relevant effects for each target.

Initial rulings were recorded November 28, 2026. R25 and R26 were recorded November 29, 2026. The question IDs above provide the source references. These decisions guide later implementation and source-based tests.

| ID | Status | Designer decision |
|---|---|---|
| R01 | Open | The placeholder values are still being designed. |
| R02 | Confirmed | Always round toward positive infinity. A negative fraction rounds toward zero. |
| R03 | Confirmed | Damage Value cannot exceed Defeat Threshold. Reaching the threshold makes the entity Defeated. If the threshold drops below current Damage Value, reduce Damage Value to the new threshold and mark Defeated. Raising the threshold changes the maximum. An already Defeated entity remains Defeated until it recovers under the rules. |
| R04–R08 | Open | To be determined. |
| R09 | Confirmed | Skill Total Modifiers and Penalties that apply to Stamina also apply to AP Threshold. The designer updated the original document. Any later automation still needs to identify which modifiers apply when evaluating retention. |
| R10 | Confirmed | Ignore applies a roll penalty equal to the cost reduction actually credited to the build. A credited cost of −10 BP gives a −10 penalty. A restriction credited zero gives no penalty. |
| R11 | Confirmed | An Automatic Skill fires as soon as all mandatory conditions have been met, at the earliest eligible alternative trigger. A required final result must be available before it fires. The once-per-trigger-event rule still applies. |
| R12 | Confirmed | A mixed triggering event qualifies for both If Success and If Failure, subject to other restrictions. Recipient Only checks the outcome for the recipient or recipients the Reaction targets. Source Only checks whether at least one of the initiator's targets had the required outcome. |
| R13 | Confirmed | Charges and Uses each allow integer N from 1 through 10, inclusive. |
| R14 | Confirmed | Effective Health and Stamina have a floor of zero. |
| R15 | Confirmed | For a Passive, Stackable covers all its applied Boons. Cumulative X makes just the specified Boon stackable. Cumulative X is cheaper for one Boon and Stackable is cheaper for three or more. |
| R16 | Confirmed | A successful Move To at 0 Final DoS moves the user and creates a movement trigger. A Critical Failure adjusted to 0 still fails to resolve its primary effect. Its chosen or specified critical consequence applies. |
| R17 | Confirmed | If Initial Failure matches initial Degrees of Failure of −1 or lower. |
| R18 | Confirmed | A Flaw whose own effect creates the circular wound-threshold eligibility conflict described above is incompatible. |
| R19 | Retired by SRD edition 34 | Former rule. Extended Downtime occurs outside sessions and has no session limit. Improvement rolls from Training during Extended Downtime are made during that same Extended Downtime. |
| R20 | Confirmed | Only GMs build Rewards, so those builds have explicit GM approval. |
| R04, R08, R20 | Owner decision for import and transfer | Start eligible Skill cost approvals checked to avoid repeating the same review when moving a build. Keep the controls editable and leave new builds and transfer permissions unchanged. |
| R21 | Confirmed | An Independent Skill's Reset at combat end also clears Defeated, including after a critical recovery failure. |
| R22 | Confirmed | Blind no longer qualifies for the special Permanent Flaw requirement. The designer replaced Blind with Compel X in the example in the original document. |
| R23 | Open | Credit for overlapping restrictions outside the explicit On Stamina and On Health exceptions. |
| R24 | Confirmed | SRD 29, Banes & Boons. The affected entity chooses priority among tied highest Compel X or Controlled by X sources. Review the current Magnitudes when confirming an action. |
| R25 | Confirmed | Amplify Fatigue and Reduce Fatigue adjust each incoming Fatigue application once, as it is applied. Subsequent changes to these effects apply to future Fatigue applications. |
| R26 | Confirmed | For a Permanent Flaw, set Static Magnitude equal to the Bane Tag's Flaw Point cost if Magnitude has no numerical impact under Permanent. Ignore duration and priority alone when assessing that impact. |
| R27 | Confirmed | The more specific or restricted eligible pool pays first. If general BP and earned Flaw BP have the same eligibility, general BP pays first. |
| R28 | Confirmed | In the Companion and Foundry pickers, fixed Tags and N-only Tags are selected once. An official Tag with X or Z may repeat for different bindings. Changing only the outer N does not distinguish a copy. [Attached To X] is limited to one copy regardless of binding. A Flaw still has one Bane slot and a Skill can have only one Expertise Tag. Existing entries retain their source data. |
| R29 | Confirmed | Rest clears all Fatigue on each resting entity before any Health rolls, including Static and temporary Fatigue from other sources. This also applies at zero Damage Value. Amplify Fatigue and Reduce Fatigue retain their own Magnitudes. A missed Interval applies 10 cumulative Static Fatigue separately to the character and each Independent that normally Rests with them. Apply each participant’s own modifiers on receipt under R25. Independents with [Reset] skip this application. |

The original-document edits reported for R09 and R22 are recorded here for traceability. Reconcile the repository copy of the rules with the owner's updated source before shipping a revised rules reference or catalog.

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
- Combat: base Health 60 gives Defeat Threshold 300; base Stamina 40 gives AP Threshold 4. AP above that threshold is allowed during the turn. Stamina success with Final DoS 26 grants 4 AP; failure grants 2. Validate modifiers and exception paths separately.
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

**Foundry round numbering.** The owner approved skipping the empty Surprise Round when starting combat without surprise. In that case Round 2 is the first Normal round. When surprise is declared, use the printed schedule and grant turns to the combatants selected by the GM. [Combat Rounds](RULES.md#rounds)

**Fortune and Misfortune on the same roll.** When applicable Fortune and Misfortune cancel each other, the roll is Ordinary and both spend one Magnitude. This owner ruling also applies to matching bound variants. A different source of Advantage or Disadvantage alone does not spend a canceled condition. [Banes and Boons](RULES.md#banes--boons)

**Delayed Skills after removal.** For Delayed N and already scheduled Delayed N X, the owner approved counting the caster’s former initiative position to preserve the remaining wait. Count granted Surprise turns and Normal turns once per round. Leave freeform Delay and the actual application to the table. [Skill Rules](RULES.md#skill-rules)

**Group and Assisting Skill Rolls.** The owner confirmed these are outside combat. One Critical outcome applies to the entire Group, including Untrained contributors. For Assisting, the GM chooses which Characters are affected. This preserves the roller’s choice on success and the GM’s on failure. [Group Skill Rolls](RULES.md#group-skill-rolls) and [Assisting Skill Rolls](RULES.md#assisting-skill-rolls)

**Environmental Zones, edition 32.** The owner approved two Flaw-only Banes and two Passive-only Boons at 10 points each. They adjust each Environmental source for its occupant before the usual multiple-source calculation. Apply Amplify Fatigue and Reduce Fatigue as well to Environmental Fatigue. A source suppressed to zero contributes nothing until positive again. These personal modifiers cannot be placed on a Zone. Both Flaw Tags allow Permanent. This leaves the Zone’s own Magnitudes available for ordinary Interactable removal.

**SRD edition 35 · Skill Advancement.** Either Universal mark on an older sheet grants one choice. A resolved mark on either member means that opportunity was spent. Use both investments for the Training price and the chosen Skill’s own unmodified total for its roll. Existing pending Passive marks still resolve. Independent Health remains part of its own Independent Skill.

### SRD 40–41 · Selections and Multiremoval

The owner confirmed that Automatic selects every eligible condition even though it cannot be combined with Multiremoval. Players still declare the eligible targets. Ordinary Remove, Remove Bane and Remove Boon allow zero or one condition per target. Multiremoval uses one roll, with a separate result for each distinct selection. Delay and Delayed N lock the timing before use. Late selections cannot change the original roll. To match Companion, the owner approved player selection for visible Foundry targets without Observer access, replacing the pre-roll GM confirmation. Only eligible condition names and current Magnitudes are shown. The GM still applies reductions to unowned targets. Targets declared only at the table still require a table declaration. Existing paid uses and chat cards without a declaration retain their previous controls. See the published Skill Rules, Selections and Multiple Targets (or Selections), and the Companion removal-selections tests.

## Skill availability and source adjustments · Companion v.166 and Foundry 0.15.194

- **Skill Tags → Ignore, Cooldown 1/2, N Charges and Skill Stunting**. Declare any bypass before payment or rolling. R10 applies to each omitted Restriction. A temporary [Ignore] incurs its Tag cost and the normal stunt overhead once. Ignoring a Restriction leaves its counter or prior cooldown intact. [N Uses] is a Reward and cannot be bypassed.
- **Boon Rules and Bane Rules → multiple Magnitudes**. The group reduction applies to each active, eligible source. Static sources remain at zero until restored. Temporary sources at zero disappear. A source-specific adjustment corrects only that source.
- **Banes and Boons → Hinder Initiative and Boost Initiative**. Apply the extra modifiers to the Initiative total only. Standard Stamina still determines the Action Point Threshold.

## Approved follow-up · Companion v.193 and Foundry 0.15.220

- **Combat Rules, Deployment Round and Start of Turn.** The owner approved locking AP at zero throughout tracked Deployment, including manual controls and Independent pools. Placement and end-of-round [Deployment] choices remain available. Ordinary one-Zone movement waits for required opening tasks. This preserves the order of Stamina, recurring effects and subsequent actions.
- **Criticals, Paying Skill Costs and [Automatic].** Preserve the payment available when the roll is committed. Hold resources and the entire triggering chain during GM review. No Effort can use an available [N Free] entitlement to establish affordability without spending it. It does not waive unrelated costs. A decision cannot pay twice.
- **Trigger Tags, [Remove], [If Success] and [If Failure].** Evaluate each confirmed selection separately so unlike outcomes on the same recipient remain distinguishable. A zero Final DoS is successful unless the Critical outcome fixes failure. Applying or removing an Environmental projection still has no trigger.
- **Recurring X and Regenerate.** A Reaction opportunity is distinct from the receipt that closes the effect. Negative Final DoS records a failure at unchanged Damage. For example, Magnitude 1 with Reduce Piercing 25 gives −24 Final DoS.

## Edition 42 Reaction review

Reviewed the published chapters in `packages/data/releases/srd.json` with the current Tag definitions and the R12 mixed-outcome ruling. The earlier text in `docs/RULES.md` includes retired material such as [Move To]. The published definitions take precedence for this review. No published rules were changed.

### Approved implementation details for Companion 192 and Foundry 0.15.219

Under Skill Rules (Reaction Skills, Criticals and Skill costs), the owner confirmed that the roll commits the use. Collect payment choices before rolling. Settle the cost including No Effort or extra Effort before opening the response window. A committed event survives closing a prompt so a response cannot be undone by closing its parent. A delayed use pays when rolled and exposes its trigger when released. Under Combat Rules (Movement), a regular step pays once when confirmed. A mapped Scene's unassigned space is available for staging and repositioning, with no Zone inferred from a previous placement. These are owner decisions for the automation. The published SRD is unchanged.

**Owner ruling for [Interpose] and Selections.** Under Skill Rules → Targeting, Reaction Skills, [Interpose] and [Remove], keep the original selection when a guard takes the hit. If the guard lacks the selected Bane or Boon, that selection fails. The attacker cannot substitute a different condition after rolling. Resolve each [Multiremoval] selection independently.

### Suggested clarifications for the author

1. **Skill Rules → Reaction Skills and Targeting.** The rules say when a Reaction may be declared, but never explicitly say when an ordinary Skill creates its trigger event. The word “declared” also appears in the LIFO rule. Suggested addition following the owner's ruling — “A Skill creates its trigger event when it is rolled. Declaring targets or selections does not create a trigger event. If the Skill is delayed, it creates its trigger event when the delay resolves.” Keep the distinct timing of [Delayed N X] on an individual Bane or Boon.
2. **Combat Rules → Deployment Round and [Deployment].** The general prohibition on acting is easy to read as excluding the end-of-round [Deployment] exception. Skipping the Stamina roll also leaves the treatment of pre-existing AP implicit. Suggested addition — “Set each combatant's Action Points to 0 when they deploy. At the end of the Deployment Round, resolve eligible [Deployment] Skills. Combatants still can't react.” The AP reset is an owner ruling.
3. **Example Skills → Defend, Counterstrike and Reflect.** The examples describe reacting to [Attack] Skills. [On Attack] also covers Damage or a Bane being applied. The examples are valid but narrower than the Tag. For Defend, add “You can also Defend against Damage or a Bane applied by another source, such as Recurring Fire at the beginning of your turn.” Keep [Reactive], targeting and specific exclusions in force. An effect that initiates Damage does not thereby become a creature that Counterstrike can hit.
4. **Skill Rules → Reaction Skills and [If Success]/[If Failure].** Spell out the after-resolution boundary for composite Skills. The prohibition on retroactive adjustments is clear. Can a Skill with both [Defend] and [Attack] be used immediately afterward solely for its Attack? For example, can Reflect still deal Damage after the original hit has resolved? The automatic list currently offers opposition and support only before resolution. This question concerns secondary effects only.
5. **[Automatic] and [Delayed N].** [Automatic] lists [Delay] as incompatible and omits [Delayed N]. Immediate use and delayed resolution can coexist. Keep this distinction if intentional. A note would prevent treating both delay Tags as interchangeable.

### Checks that did not require a rule change

| Rule | Expected result |
| --- | --- |
| Environmental Effects → Environmental Zones | Entering and leaving apply or remove the projection without an event or an application/removal effect. Crossing between two Zones covered by the same source never reapplies it. The actual move can trigger [On Move]. Recurring Fire can trigger a response when its turn Damage occurs. |
| [Draining N], [Activated], [Summon] | Cost Damage, toggling applied Boons, and deploying or withdrawing the Summon do not generate their own trigger events. A specific Flaw such as [N When Summon X] still follows its own rule. |
| Initiative, Deployment and Surprise | No Reactions during Initiative or Deployment. Having no Surprise turn still permits Reactions. |
| Targeting and Multiple Targets | Check range at declaration. Moving afterward does not invalidate a declared target. One Skill generates one event across all effects and targets. One Reaction Skill can respond once per event, even with several matches. |
| Opposition and Support | [Defend] covers Damage, Banes and [Attack]. [Oppose] covers the other cases. [Support] needs another Skill. Targeting the initiator affects all recipients. Targeting one recipient affects only them. Never subtract a failed negative opposition. |
| Reaction Skills → Innate Trigger Loops | A → B → C → B is legal. Repeating B → C on that branch stops. The mirrored A → C → B → C branch is also legal. |
| Degrees of Success, Criticals and R12 | Initial results precede opposition. Zero is a success except for a Critical Failure bounded at zero. A failed Piercing effect cannot fuel Vampiric Drain merely because an unrelated Bane on the same target succeeded. |
| [Automatic] and [Innate] | Automatic alone pays the usual costs. Innate alone does not grant permission while Defeated. Together they can trigger while Defeated. The GM chooses any required decisions. |
| Order of Operations & Resolutions | Resolve the newest linked event first. Completed effects cannot be retroactively adjusted. A rolled Skill survives its initiator's Defeat. Clear unresolved effects at the end of the scene or combat. |

### Approved targeting and Reaction follow-up · Companion 195 and Foundry 0.15.222

- **Reaction Skills and Interpose.** Opposition against the initiator follows the attack through further redirects. Count each linked Skill once. Opposition against an individual recipient remains local to the recipient covered by that Reaction. With 45 DoS and two Interposes worth 21 then 11, the final recipient takes 13 Damage if the first guard opposed the initiator, or 34 if the first guard covered only the replaced recipient.
- **Automatic and Delay.** Passing on an optional response never waives a later mandatory response. Keep the trigger’s relevant success and failure outcomes for deferred targeting. Commit every deferred Remove selection with the release, before offering Reactions, so Interpose can only transfer the original selections.
- **Controller visibility and GM Correction.** A GM can respond when the owner cannot see the event, without disclosing hidden participants. A missing token leaves an unresolved slot for explicit GM correction. Completed recipients remain locked.

### Companion 196 and Foundry 0.15.223

- **Advantage & Disadvantage, Fortune and Misfortune.** The roll summary separates the effective result from the situational choice. The pencil preserves automatic sources and their existing spend rules. Tests cover a roll of 63 against 82, cancellation and repeated Advantage.
- **Reaction Skills, Restriction Tags, Targeting, Explosive and Multitarget.** Evaluate the responder separately from the trigger's initiator and recipients. A combatant outside the numbered Zones cannot occupy one of the selected Zones. The owner approved preserving free movement through unassigned ground.
- **Delay, Selections, Remove and Environmental Zones.** A declared Skill can trigger Reactions when targeting an interactible Zone. Environmental applications and removals themselves remain excluded. The remaining effects of a mixed Skill still resolve for combatants. GM corrections must update the linked opposition or support for unresolved recipients.

### Environmental Zone review · Companion 197 and Foundry 0.15.224

- **Interacting with Environmental Zones, Explosive N and Multitarget N.** The published SRD treats an interactable Environmental Zone as occupying every affected Combat Zone. Count selected Combat Zones and include a matching environmental source once. Only in-range coverage qualifies. When a source could anchor different Explosive recipient lists, the player chooses the Combat Zone. Movement and untracked play retain their existing rules.
- **Reaction Skills, Targeting and Interpose.** The owner approved checking active interactable Zones in Remove Reaction offers and preserving the Skill’s effective recipients across all its effects. Successful reductions and failed secondary hits are separate outcomes of one event. Automatic environmental applications and removals still create no events. Existing Foundry chat records remain unchanged.

### Environmental Zone follow-up · Companion 199 and Foundry 0.15.225

- **SRD 42 · Reaction Skills, Targeting and Interacting with Environmental Zones.** The owner approved using observable Zone conditions consistently across offers, targeting and payment. A linked token identifies the selected recipient without multiplying its effects. Automatic environmental entry and exit remain outside the trigger flow.
- **SRD 42 · If Success, If Failure and Remove X.** For effect-specific checks, match the relevant recorded outcome. A missing selection supplies neither success nor failure. A named reduction retains its bound name when matching the outcome.
- **SRD 42 · Interpose, Selections and Multiremoval.** A guard replacing a Zone can receive the other effects of the Skill. A missing condition fails only its own reduction. The owner approved explicit GM recovery for a missing, partially resolved Zone to avoid repeating a completed reduction or selecting new conditions after the roll.

**Repeating a modifier within one Bane or Boon · Companion 207 and Foundry 0.15.233.** The owner approved flagging repeated Delayed N X or Cumulative X for review. The [Tag Variables](RULES.md#tag-variables) and individual Tag descriptions do not specify a combined wait or a second stacking benefit. Preserve the printed bindings, leave their cost pending review and warn that only one application is automated. This does not affect separate effects or a single Delayed and Cumulative in either order. See the paid outputs regression tests.

### SRD Edition 43 · Companion 209 and Foundry 0.15.235

The owner approved 77 entries in the focused Edition 42 checklist, including the author's C015 and C098 wording, plus two general rules. The published chapters and catalog overrides live in `packages/data/releases/srd.json`. The original reference files remain pinned for existing sheets.

- **Order of Operations & Resolutions and Targeting** cover former Initiative positions and absent recipients, including pending applications. Keep both [Delayed N X] entries unchanged. A returning recipient keeps the original selection until it is due. Other recipients resolve independently.
- **Selections, [Delay], [Delayed N] and [Compel]** establish when the user commits to a compulsion. Choose once before rolling, or at release if selections were deferred. [Interpose] keeps that choice. Deferring choices cannot avoid penalties or Disadvantage. A voluntary delay has no deadline and creates no turn task. The first trigger occurs on release.
- **[N Free] and Skill Stunting** share a temporary allowance across repeated stunts on the same Skill until the owner's next turn. A new round alone does not reset it.
- **Tag Variables and [Unreducible]** retain the existing official IDs and correct the printed spelling on read and import. Unlinked custom labels stay intact.

Regression coverage includes both apps' `edition43` tests, Companion's removal selection and mobile Skill Use tests, and Foundry's former turn and recipient resolution tests.

### Edition 43 follow-up · Companion 210 and Foundry 0.15.236

The owner approved nine implementation corrections. The SRD text stays unchanged.

- **Order of Operations & Resolutions, Targeting, Delay, Delayed N and Compel.** Preserve the paid receipt after departure and let a returning Character satisfy the original target declaration. A deferred compulsion is required before the Reaction window opens. See Companion's delay-regression, delayed-turn, combat-characters and shared-combat tests.
- **Reaction Skills, Skill Stunting and Interacting with Environmental Zones.** Use the individual roll ID for response windows. Preserve effective target limits and Remove selections, including earlier saved Remove declarations.
- **Selections, Blind and Unreducible.** Apply only possible targeting penalties and identify official mechanics by the linked Tag. Both apps' edition43 tests cover these cases.
- **Private author editor.** Match the mobile Theme breakpoint and align desktop status and appearance with Search Rules. Check the private reader suite alongside Companion's search navigation tests.

**SRD 43 · Targeting and Selections, Delay, Delayed N, Delayed N X, Recovery and Summon · Companion 211 and Foundry 0.15.237.** The owner approved recording failure when a tracked deferred declaration has no eligible recipient at release. Preserve the original payment, roll and Critical effects. An unavailable preselected target still fails individually. Companion retains those identities for If Failure, including when both parties have left. Removal after a Critical Recovery Failure and removal of a Summon use the same former Initiative clock as explicit removal. Returning does not restart that clock. Former caster review applies the original roll bounds, recipient modifiers and Reaction adjustments before the GM records the outcome. See delay-regression, combat-order and Foundry edition43 tests. No SRD text change.

**SRD 43 · If Success, If Failure, Remove, Interpose and When X Failure · Companion 212 and Foundry 0.15.238.** Owner-approved corrections preserve each effect's outcome separately when the GM resolves a former caster's Skill. A missing selected condition fails even after Interpose. A delayed Skill released with no eligible target creates an After Resolution failure event with an empty recipient list. The source remains the initiator. Recipient restrictions still require a real recipient. This failure also counts for applicable Flaws. See the Companion delay-regression and Foundry edition43 suites. No published rule text changed.

**SRD 43 · Delay, Opposition, Support, Compel, If Failure and When X Failure · Companion 213 and Foundry 0.15.239.** Owner-approved corrections preserve delayed Reaction adjustments and trigger events when the caster leaves. Check named effects separately and count failures for absent recipients when evaluating Reaction restrictions and Flaws. The original selections remain binding.

**SRD 43 · Delay, Targeting and Selections, Interpose, Opposition, Support and Remove · Companion 214 and Foundry 0.15.240.** The owner approved offering Interpose with deferred target selection and preserving linked Reaction adjustments when the turn holder leaves. An unavailable Environmental Zone may fail all its outstanding Remove picks, including the first. Retain resolved effects and the original roll, costs and selections.

**SRD 44 · Final Degrees of Success, Interpose and Resuscitate · Companion 215 and Foundry 0.15.242.** Judge each effect separately. An Opposition that fails cannot redirect a trigger, even when the same Reaction has another successful effect. An ordinary zero succeeds. A Critical Failure adjusted to zero remains a failure. Resuscitate can therefore remove Defeated at zero without changing Damage when recovery is allowed and Damage is below the Defeat Threshold.

**SRD 44 · Remove, Hidden, Compel, Move, Recurring X, Regenerate and Flaw Tags.** Apply recipient adjustments before the final critical limits. Use the original Tag identity for Compel and exclude the selected condition's own penalty for Remove. Recurring Damage and Regenerate Recovery use incoming Magnitude on application and active group Magnitude at the start of the turn. Environmental projection itself creates neither event. Use the adjusted outcome for Reaction eligibility and Flaws, even at zero. Both apps cover these boundaries in their final-outcomes tests.

**SRD 44 · Banes, Compel X · Companion 216 and Foundry 0.15.243.** The affected combatant chooses among tied highest Magnitudes. Only one compulsion is required per turn. Each distinct action spending at least 1 AP to fulfill a compulsion reduces each eligible active source by 1, including voluntary actions. A lower-priority action alone does not fulfill the highest priority. Recording the action spends no additional AP. When Guard the Gate starts at 5 and Mark Prey arrives at 3, two fulfillments before Mark Prey and one afterward leave both at 2. Sheet confirmations count toward these totals.

**SRD 47 · Flaw Tags · Companion 227 and Foundry 0.15.259.** The owner retained both When Summon Tags because they accumulate on each deployment. Per Summon and While Summon X follow current deployment instead. The owner excluded Inherited and Inherited Only from all four to avoid attributing an owner's deployment history to another combatant. An automatic occurrence has no discretionary choice once its prerequisites are verified. Keep manual declarations for table rulings. Sort incompatibility text alphabetically by Tag name across categories, treating hyphens as spaces for sorting only. The nine corrections preserve all existing restrictions.

**SRD 47 · Independent Skills, Flaw Tags, Flaw Points and Skill Resolution · 2026-12-29.** Check use-based growth at use and outcome-based growth at final resolution after Reactions. A completed mixed result still needs a table ruling. Include every applicable Remove choice. Resolve duplicate Summon bindings by Skill identity and suspend conflicting copies until corrected. Require two built Independents for inheritance BP. Inherit from the owner's Build entry and calculate each recipient's Magnitude separately. See both apps' flaw-parity tests and Companion's offline shared-skills tests.

**SRD 50 · Expertise Skills in Combat, Untrained Skill Rolls and Reaction Skills · 2026-12-31.** The owner confirmed that Expertise never targets or uses range. Untrained follows the same rules and can only replace Expertise. Accept On Other and On All, use the roller as the Reaction recipient and wait for final success or failure before triggering the general outcome Flaws. A custom Skill named Untrained remains a separate Skill. Regression coverage includes signed outcomes crossing zero, delayed release, payment, condition bindings and both contribution paths.

**SRD 52–53 · Order of Operations & Resolutions, Action Points and Skill timing · 2026-12-31.** The owner approved expiring unresolved pre-combat uses at actual entry while preserving applied conditions and spent costs. Staging, removal and reconnecting do not end a scene. Loss of participation clears AP immediately, including a Summon's own AP. Rejoining does not restore AP or repeat an Autonomous grant. A former turn can still count toward a pending effect. The designated Group or Assisting roller's timing applies to their own Skill.

**SRD 54 · Using an Independent Skill, [Autonomous N] and Action Point Threshold · 2026-12-31.** The owner selected N to limit stockpiling while allowing Reactions and saving toward [Exhausting N]. Keep N × 50 BP. At the owner's turn end trim the Independent's own pool to N. At its next eligible grant add N to the remainder. Test carryover, spending, separate pools, defeat and duplicate grants in Companion combat-order and Foundry independent-token. Manual Companion sheets leave combat timing to the table, with an explicit per-roll opt-in for [Expertise] AP. See the offline Skill Roll checks.

**SRD 55–56 · [Autonomous N] and Example Skills · 2026-12-31.** Unsummoning cannot erase the Independent's remaining AP or renew its once-per-turn grant. End of Turn caps the pool at N even while removed, preventing stockpiling across skipped turns. Defeat, departure of the owner and combat cleanup clear the balance. Robo-Tentacle, Sentry Turret and Wolf Companion use the updated threshold. Sentry Turret also describes retention on redeployment. See Companion combat-order and zone-skills tests and Foundry independent-token tests.

**SRD 56 · Criticals, Action Points and [Autonomous N] · 2027-01-01.** The approved corrections preserve the once-per-turn grant across transfers. Transferring a deployed Independent grants no AP by itself. A later deployment or recovery during the new owner's turn can grant AP once. Overextended Effort needs 1 AP left to lose after paying for the Skill. Offer No Effort when it can waive payment, including a Free use. Group and Assisting Rolls take place outside combat. See Companion combat-order, final-outcomes and skill-use tests, Foundry combat-payment, group and GM resolution tests, and the Shared Combat storage rollback tests.

**SRD 56 · Using an Independent Skill, Criticals and Delayed N.** The approved implementation counts the current turn once even if the GM is still recording its start. See Foundry former-turn tests. Overextended Effort can use either legal pool remaining after the Skill payment, including a split. [Self-Directed] excludes the owner. Check Companion critical-pools and Foundry independent-token tests.

**SRD 56 · Damage & Defeat, Criticals, Summon and turn timing.** The owner approved projecting paid costs, including Draining, before offering Overextended Effort. An Independent defeated by the cost loses all AP. A permitted owner pool can still pay the additional loss. Companion's critical-pools and combat-order tests cover the threshold and the GM's Automatic decision. Foundry resolves reserved AP on the original encounter, serializes paid Summons per owner, and records the turn refresh with its clock. See independent-token and former-turn tests for reconnects, delayed availability and placement. No SRD text changed.
