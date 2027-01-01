# MUTTS for Foundry VTT

## Guided rolls and Independent deployment in 0.15.288

The active GM can finish a Guided Expertise or Untrained roll while viewing another Scene. The roll still waits for Reactions in its original combat. If the GM needs to answer a Reaction, return to the combat Scene.

Finish an Independent's Critical Choice before Unsummon or Redeploy. Unsummon reopens the choice, and Redeploy links to it. If a Summon was already absent when you updated, return its original AP payer to the same combat to claim No Effort.

When nearby positions leave too little space, deployment tries the corners of the Zone. If it reaches the search limit, try another starting position or place the tokens manually.

## Summon, turn recovery and Critical choices in 0.15.287

The active GM processes paid Summons and Redeploys automatically, including reused tokens. When two people confirm for the same owner at once, let the first placement finish and reopen the other to review its current cost. The GM can handle a reused token on the active combat Scene while viewing another Scene. Creating a missing token on the Player's behalf still requires the GM to view that Scene.

Start of Turn saves the clock, Autonomous grants and Free refreshes together. If the GM disconnects, the active GM resumes the unfinished prompt and due effects. A delay due during that update shows Starting Turn until release is available. New delays count from the turn already starting.

Critical choices use the roll's encounter for AP payments and refunds. A crowded deployment retries positions that block the requested spaces and skips unrelated tokens.

## Turn timing and placement in 0.15.286

A late deployment resumes the correct encounter while the GM is viewing another Scene. A new [Delayed N] counts from the caster's actual turn even while the GM is recording its start. An Independent can lose AP to Overextended Effort from either eligible pool. Choose the pool when both have AP after payment.

Summon shows progress during confirmation. On a crowded map, deployment tries alternative positions for the deploying tokens before asking you to clear space. Unrelated tokens stay in place.

## Deployment and Critical choices in 0.15.285

Confirm Deployment to place the owner's Independents. Foundry reuses linked tokens and creates missing ones with the Independent's portrait. Keep the combat Scene open when confirming your deployment. An active GM can handle the request while viewing another map. A removed or relocating token frees its old space for the rest of the deployment. Other hidden tokens still occupy space. A Detached Independent follows your Zone choice until you pick a separate Zone. Summons marked as removed stay off the map.

Group, Assisting and other out-of-combat rolls omit No Effort and Overextended Effort. Overextended Effort requires 1 AP left after payment. No Effort can still save a Free use.

Unsummoning preserves an Autonomous Independent's unspent AP within this combat. The Summon preview separates retained AP from a new grant. The owner's End of Turn applies the threshold even when the Independent is absent.

Under **Configure Settings → MUTTS**, the GM can review Reaction modes or open **MUTTS Zone Setup** for the current Scene. Zone Setup is also directly below **Select Regions** in Region Controls.

## Returning tokens and Group and Assisting rolls in 0.15.272

Removing and re-adding the same token after it has taken its turn preserves its AP. Its next turn comes in the next round, even if its Initiative changes. Separate tokens for one Actor have separate turns.

If a Skill becomes unavailable while you are choosing it, select a replacement. Your Character and Roll Context stay selected while eligible. **Request Participation** updates when ownership changes. Check any newly eligible Players you want to invite.

## Combat controls and GM review in 0.15.271

If an unlinked interposer's token disappears before you record Opposition, use **Ask GM to Review** on the Reaction. The GM can record the original Opposition without a second roll or payment. The protected recipient stays protected on a successful [Interpose].

Fresh arrivals start with 0 AP in every round. Open sheets and Deployment prompts follow changes to the tracker. After returning to a missed placement, Next Turn checks for any remaining placements and free uses. Unsummoned Independents regain access to Untrained rolls when deployed.

Group and Assisting rolls keep eligible choices when someone else enters combat. Request Participation updates as players join, disconnect or become ineligible.

## Combat entry and re-entry in 0.15.270

Joining during the Deployment Round clears starting AP for the Character and their Independents. If Initiative puts a new combatant ahead of the current turn, the tracker returns to them for Deployment before the next round. Untrained Skill Rolls become available after Deployment.

Group and Assisting roll controls update on open cards when Characters enter or leave combat. Returning to the same encounter hides an Unsummoned Independent again, even if you placed its token outside combat.

If an interposer's token is deleted before you record Opposition, a successful [Interpose] still protects the original recipient. The effects fail against the missing token.

## Combat participation in 0.15.269

On partially mapped scenes, Deployment and Summon offer the Combat Zones assigned to Regions. [Detached] can choose any of those Zones. Outside combat, Place Token also restores a token hidden by Unsummon at your chosen location.

Group and Assisting rolls are for Characters outside combat. If a contributor joins combat before the roll, review the unavailable contribution. The picker distinguishes same-named Independent Skills and the Untrained fallback.

When a combatant leaves, expired turn prompts close. If an interposer leaves before Opposition is recorded and is still absent at resolution, the redirected effects fail against them.

## Combat participation in 0.15.268

Outside a running encounter, place or drag tokens freely, including [Stationary] Independents. This leaves AP, Flaws, Damage and Summon state alone. You can still roll and choose recipients outside combat. Combat Zone distance only applies in combat.

Once combat starts, the tracker determines who can target or react to whom. If you join late, complete Deployment from the prompt or the Combat Tracker. A pre-placed Independent joins when you deploy it. During combat, transfers require both participants to be in the same Combat Zone.

Import and export lists now sort Skills and Flaws by name, including entries inside Independents. Your saved order and references stay intact.

## Resolving effects on other sheets in 0.15.267

When you roll a Skill against a visible token you don't own, confirm the pending effects on the card or in the prompt. The active GM's client checks the roll, applies the effects and records the result automatically. You don't need permission to edit the target's sheet.

## Expertise and transfers in 0.15.266

Edition 48 limits contributions to relevant [Expertise] Skills or Untrained. A Character may use an Independent's relevant [Expertise] Skill as their contribution. Unavailable contributions require a new selection. Removed combatants cannot transfer Rewards. When a [Transferable] Independent changes owners, it keeps its deployment, Zone and recovery state.

## Player combat and Skill Rolls in 0.15.265

During Deployment, the GM resets AP before the Player receives the prompt. At Start of Turn, apply the Stamina award in the open review or use the roll card in chat. Both controls share one receipt.

Players without token creation permission can use **Place Token** or **Summon** while the active GM is viewing the same active scene. The GM client verifies ownership, placement and any Summon costs before creating the token. The Player chooses the Zone for a Detached Summon.

A Critical Failure on recovery withdraws the Summon and ends its temporary Flaw increases. A Defeated Independent still in combat can use eligible [Automatic] [Innate] Reactions. Once removed it cannot respond.

Group and Assisting Skill Rolls exclude expended Rewards and lost attachments. Before Edition 48, an Independent could also contribute Health outside combat. Its Health roll triggers Flaws bound to Universal Health and keeps Improvement on the Independent. When a custom Skill shares a name with Health or Stamina, the Flaw picker distinguishes **Universal** and **Skill**.

## Conditions and targeting in 0.15.244

Disable blocks new uses of the affected Skill and suppresses its Passive effects. If Wounded requires Damage above zero. A numeric Range Tag requires a known legal distance to another target in tracked combat. Tokens can still move freely on unassigned ground.

Use **Mark Fulfilled** after spending at least 1 AP toward a compulsion. At End of Turn, enter any additional actions in the interval where they occurred. Each ordinary application has a separate Magnitude even if the same Skill applied it again. Fulfilling Environmental Compel counts for the turn and leaves the Zone unchanged.

## Deferred targeting in 0.15.236

A delayed Skill with only [Self] or with [Self Only] keeps its Skill Total under Blind. If the Skill can target someone else, deferred selections still apply the penalty at roll time.

## SRD Edition 43 in 0.15.235

Choose **Delay Indefinitely** to hold a paid roll until you use **Release Skill**, even on another combatant's turn. Reactions open on release. Numbered delays still count the caster's turns. Select one compulsion for [Compel] when you declare selections. It stays the same for every recipient.

Missing recipients fail individually when an effect or application comes due. The system also corrects the official [Unreducible] spelling when opening older Items.

## Delayed effects and nested Tags in 0.15.234

Pending Uses shows Ready or the remaining turns for numbered delays. After a caster leaves combat, resolve their due chat cards in order. The next combatant's Start of Turn waits for those cards and their immediate effects. A GM who reconnects can continue from the saved card.

Nested Tags in the editor match their TXT equivalents. Leave N blank when referencing any number, or enter a number to require an exact match. For older rolls, a Reaction can use a unique matching condition result. If the saved results are ambiguous, the GM decides at the table.

## Effect results in 0.15.233

Reactions with [If Success] or [If Failure] check the named effect even when it is Delayed or Cumulative. An unrelated successful hit no longer makes a failed Bane count as successful.

TXT import, Reactions, Fortune and Misfortune support references such as [Cumulative Delayed N Regenerate]. Repeating Delayed or Cumulative on the same effect flags its cost for review.

## Nested Tags and Reactions in 0.15.232

[On X] follows the underlying Bane or Boon through combined Cumulative and Delayed Tags. Leave N unspecified in [On Use N Boost] to react to any amount of Boost. Specify the number to require that exact amount.

TXT imports recognize these bindings. Fortune and Misfortune can select Tags such as [Boost Attack] without affecting a Skill that happens to share that name.

## Reactions, effects and movement in 0.15.231

[On X] recognizes the Bane or Boon inside [Cumulative X] and [Delayed N X]. Fortune and Misfortune retain their specified target even if a Skill shares the Tag name. Finish a paid Move before dragging the token out of its current Zone. Repositioning within that Zone remains available.

## Universal Skills in 0.15.230

In Build, Health and Stamina end with their BP controls. Independent Health keeps **Base Total** because its Skill costs affect the result. The sheet header still shows adjusted totals and the Base breakdown.

## Universal Skills and Flaw events in 0.15.229

The Build tab shows centered BP controls and **Base Total** for Health and Stamina, including editable Independent Health. The header keeps the adjusted total.

**Automatic** table rolls offer **Mixed**. **When X** follows renamed Skills. A pending Flaw event cannot increase a changed Bane. Older events without a verifiable Bane binding require manual review through **Declare a Flaw Event**.

Fortune and Misfortune bound to **Universal** work for both Health and Stamina. If an older effect could refer to either a Skill or a Tag, select its target once in **Effects** before using it.

## Manual resolution in 0.15.228

For a Skill rolled **At the Table** outside tracked combat, reopen its paid card and choose **Success**, **Failure** or, for multiple effects or possible targets, **Mixed**. The ruling completes the card without applying effects to a token or charging again. Tracked combat still requires targets.

**When X** distinguishes a Skill from a same-named Tag and supports an unspecified N. Fortune and Misfortune respect the declared Damage. Confirmed Summons check the owner's Flaws at deployment and redeployment.

## Damage and Flaw choices in 0.15.227

The roll header keeps every available Tag in sheet order. **Choose Damage** shows the selection. Only the chosen Damage type appears on the resulting card. Stunted Tags keep their styling. The three **When X** Flaw bindings accept a Skill or a Damage, Bane, Boon, Unique or Restriction Tag.

## End Session in 0.15.207

**Train Skills** opens a searchable list with prices, Independent headings and a Wealth preview. Confirm returns the selection to End Session. Cancel keeps the previous selection. Only **End Session** pays for Training and rolls for Improvement. A warning appears for unresolved Skill uses or delayed effects. **End Scene/Combat** keeps its cleanup preview and uses **Confirm**.

Tested the packaged system in a disposable Foundry v14 Build 371 world, including cancelling Training edits and paying once on confirmation.

## Sheet controls in 0.15.202

In **Build**, filter Skills by Function or search the current list. **Clear filters** restores the list when nothing matches. Improvement marks stay centered when resolved. Narrow Skill and Flaw editors keep Cancel and Save together, and **Declare a Flaw Event** uses a single disclosure arrow.

The Damage Value panel shows **Defeated** below the threshold. When the table confirms recovery, use **Recover** there. A combat lock or Damage Value at the threshold replaces the button with a short explanation. AP remains locked at zero while Defeated.

## Independent Skills in 0.15.201

Skill and Flaw editors open at up to 660 × 640. Independent sheets and their Build views open at up to 1100 × 850. Each view remembers its own size while you switch between them.

For an Independent on an Actor, use its **Build** tab to manage Skills, Flaws and Creation Flaw BP. **Edit Independent** opens the owning Skill. In the Skill editor, **Edit Independent** saves the Skill and opens its Build view. It sits to the left of the pencil at the right edge of the header, moving down to the Function Tag row in narrow windows. This works for standalone Skills and Skills on Actors. Click the portrait to add or remove an image. Use **Choose Image** for a portable upload. **Browse Files** points to a file on this Foundry server. Only **[Autonomous N]** provides a separate AP pool. **[Self-Directed]** prevents spending parent AP. Older manual AP settings remain in exported data and have no effect in play.

## Sheet controls in 0.15.192

Search Skills and Flaws by name or Tag. Expand a card to find Edit and, when eligible, Transfer Skill at the right of the description. In either editor the books icon saves a copy to the library. Selected Tags remain visible when Tag Selection opens, and both lists start collapsed. Search ranks exact names ahead of mentions in rules.

At narrow widths, Resources and Active Effects stay visible above the current tab’s contents. Selecting an effect scrolls to the corresponding group without opening it.

## Transfer Skill

Expand an owned [Transferable] Skill and choose **Transfer Skill**. Review attached Skills, counters and recipient. During combat, check the Combat Zone at the table and choose who pays 1 AP. You can transfer directly between entities you own. For another player's token, the active GM routes a request to an online owner or reviews it personally when no owner is connected. The request can be withdrawn or declined. Requests expire after two minutes and do not survive a GM reconnect.

On confirmation, a single Foundry batch moves the bundle, applies payment and posts a chat receipt. Native Item effects and flags can move between Actors. If an Independent’s subordinate build cannot store them, the transfer stops before spending AP.

## Skill and Flaw Exchange

Use **Import Skills & Flaws** on **Build** beside **Add Skill** or **Add Flaw**. Select both kinds together from a Character, Enemy, full library, definition export or TXT list. Expand a source to inspect individual builds. Click a Skill or Flaw name or its Tags to open the editor. The down arrow in its header exports a portable JSON file. The trash button beside the points in Build asks for confirmation before removal. Single imports open as drafts. Save to add the copy or cancel to discard it. For multiple entries, review the selected list before importing. An Independent can only contain subordinate Skills and Flaws.

Choose a MUTTS JSON file or a UTF-8 TXT list. For TXT, enter one Skill or Flaw per line and indent subordinate entries beneath their Independent. Use **Edit Text** to correct the source and **Update Preview** to recalculate. Choose a definition for each ambiguous Tag on selected entries. [See examples](../../docs/SPECIFICATION.md#txt-imports).

Use **Import Sheets & Library** in either directory for a mixed JSON file or **Import TXT Sheets** for a TXT list. Right-click a world Item and choose **Export MUTTS Item** for Companion. In an embedded editor, **Save to Library** creates a separate world Item if you have Item creation permission. Drag a world Item to an editable sheet to review a copy. Foundry’s own Export Data and Import Data actions are unchanged.

## Remove Selections

In 0.15.176, choose a visible target and select eligible Banes or Boons in the roll dialog. Players can see their names and current Magnitudes without Observer access. Choose up to one condition per target for **Remove**, several with **Multiremoval**, or all eligible conditions with **Automatic**. **Roll D100** locks those choices. If conditions change before rolling, review the updated list.

The card stores your selections. Choose **Apply Removal** to reduce the selected conditions. If an Interpose changes the recipient, the original selection still applies. A missing condition fails without a replacement. If you defer selections to **On Resolution**, choose and confirm them on the card first.

## Universal Skill Improvement

Version 0.15.162 follows SRD edition 35. A Critical on Health or Stamina marks both, including during Rest and Initiative. The two checkboxes also work together. At **End Session**, choose one to roll and improve. **Train Skills** lists **Universal Skills** once at the price for their combined BP. Passive Skills can be marked only through Training.

## Group and Assisting Skill Rolls

As GM, click the group icon to the left of the macro bar to start a **Group Skill Roll**. The button stays available when Carolingian UI hides the macro bar. To start an **Assisting Skill Roll**, use the Character’s Combat or Expertise tab. An active GM coordinates the public card. Add an optional description and Difficulty Modifier. **Create Roll** opens a movable prompt. Use **Request Participation** to invite connected users, or let volunteers choose **Join Roll** from chat. The card shares the Character, contributed Skill name and adjusted total. Other players do not need access to that sheet.

Each Character has one contribution. Choose a relevant Expertise Skill, including an Independent's, or Untrained if none applies. Participants may decline, edit or withdraw. The organizer can cancel pending requests. **Finalize Contributions** checks the latest totals and prompts the designated roller. Use **Reopen** to revise before rolling. For Group rolls, the lowest adjusted total rolls, including Untrained. Choose among tied participants. For Assisting rolls, the initiator rolls. The result appears on the original card. Apply consequences for the whole group or, when assisting, as directed by the GM.

For a Critical Success, the designated roller chooses the outcome. The GM chooses on a Critical Failure. Group consequences cover all contributing Characters, including Untrained contributions. For Assisting rolls, the GM checks the affected Characters and confirms. The card lists them and applies any next-roll Advantage, Disadvantage or AP loss once per affected Character. Resolve narrative consequences at the table.

If a caster leaves the tracker, **Delayed N** and scheduled **Delayed N X** continue counting at the former initiative position. Confirm the Skill on the original card or the condition on the recipient’s prompt. A last-place delay comes due as the tracker enters the next round. Freeform **Delay** keeps its declared timing.
Version 0.15.160 follows SRD edition 34. Downtime offers **Rest** and **Go Without Rest**. Training remains under **End Session**. Boost, Hinder, Fortune and Misfortune use Action, Reaction, Expertise or Universal for Function bindings. Review warnings identify old unsupported bindings without changing saved Tags.
Version 0.15.148 checks Skill costs before rolling. Resolve the Critical option first, then confirm payment on the card to reveal effects. **Double Degrees/Outcome** doubles the outcome when Degrees do not matter. **Without Hindrance** applies to narrative consequences. Defeat or removal from the tracker leaves a roll available until the rolling Actor completes **End Scene/Combat**. Older cards without a scene revision retain their previous behavior.

On an eligible opposing Reaction, select **Interpose** and review the proposed replacement before rolling. Target a recipient to replace that recipient, or the initiator to replace all pending recipients. Only successful opposition changes the targets. The original selections stay fixed. A GM can use **GM Correction** to correct an error in a pending selection. When transferring a Reward during combat, confirm both entities share a Combat Zone and select which pays 1 AP. Outside combat the transfer is free.

Stunted **Ignore** and **Versatile** enable **Declare Tags for This Roll**. Uncheck a printed Tag to omit it. Ignore lists the credited Restriction penalty separately from Skill Stunting. Stunted **Delay** opens **Skill Timing**. Only Action Skills built with **Deployment** qualify for their once-per-Skill use at the end of the Deployment Round. A Stunted **N Free** applies to the current roll. Each confirmed free use counts against that Skill user’s allowance until their next turn.

Version 0.15.50 implements SRD edition 14 Skill Stunting. Apply a penalty of 10 plus the combined cost of temporary Tags once per roll. Existing and imported Skills keep their invested BP when the official [Stunt] Tag is retired. If another Tag used it as a binding, choose a replacement in the Skill Editor.

Version 0.15.40 resolves [Boost Universal] to the [Universal] Function Tag. Applying [Cumulative Boost Universal] from a chat card increases both Health and Stamina Skill Totals on the recipient.

Version 0.15.39 shows costs, available uses, ranges, Damage alternatives and active modifiers in expanded Skill rows. Resolve payments and effects on the roll card. A Skill with [Self Only], or [Self] as its sole Range, uses its roller as the recipient. A mixed [Self] Range keeps manual recipient selection.

Version 0.15.38 shares the Companion Reference layout and its offline **Changelog**. Open **Journal → Open MUTTS SRD → Reference → Changelog** to compare editions or jump to a changed rule. Published SRD history and reader changes ship through the Foundry release workflow. A GM or server administrator installs the new system version in Foundry Setup.

Version 0.15.36 adds one-point decrease and increase buttons to the Build Points and Flaw Points fields, including subordinate editors. Save Changes commits the draft.

Version 0.15.33 places **Open MUTTS SRD** directly below Journal search. It stays visible while you scroll or filter entries.

Version 0.15.32 adds **Open MUTTS SRD** to the Journal sidebar for every player and GM. The resizable reader includes the Companion Rulebook, Tag Library, and Banes & Boons, bundled with the installed system.

Version 0.15.30 simplifies **Details → Downtime** to two larger buttons beside the heading, **Rest** and **Go Without Rest**. Each prompt shows the values needed for that action. Name and Description save automatically on Character, Enemy, and Independent sheets.

Version 0.15.29 adds optional **Train Skills** to **End Session**. Review the total Training Cost before confirming. The character pays from Wealth, and each selected Skill improves alongside previously marked Skills. **Go Without Rest** previews separate cumulative Static Fatigue for the character and each resting Independent, using each participant’s own modifiers. Independents with [Reset] skip the missed Interval. Enemy sheets omit Downtime. Independent tokens and **Open** lead to the gameplay sheet, while **Edit Skill** opens the builder. Details omits Session Notes and still preserves existing notes through character exchange.

Version 0.15.28 adds **Rest** and **Go Without Rest** under **Details → Downtime**. Rest is also available from the Health roll context. Review the Actor and their Independent Skills together. Rest clears all Fatigue on participants before calculating separate Health rolls for those with Damage, and each roll has its own apply-once result. Independents with [Reset] skip Rest. Go Without Rest records one missed Interval on the Actor as cumulative Static Fatigue.

Version 0.15.27 keeps ordinary Health and Untrained roll cards compact. Selecting a sidebar condition positions its header about one-third of the way down the Effects pane. Open the Effects tab to manage conditions. Skill and Flaw editors close Tag Selection after an addition and keep selected fixed and N-only Tags visible with **Add** disabled. Use **Add Another** for a different X or Z binding. **Attached To X** is limited to one copy. The picker preserves the single Expertise Tag and Flaw Bane slots.

Version 0.15.26 highlights a chosen stunted Damage Tag and lists it under **Stunted Tags**. Selecting an active Bane or Boon in the sidebar scrolls its card as high as the Effects pane allows and preserves its disclosure state. Skill and Initiative roll dialogs support one-point Difficulty Modifier adjustments with **−** and **+**, alongside direct entry.

Version 0.15.24 puts **Difficulty Modifier** below the roll controls. Enter a signed whole number to update the Adjusted Skill Total. Expand **Roll Modifiers** to see how the adjustment contributes.

Version 0.15.23 places the chosen Damage Tag in its usual category position. Hover over a stunted Damage Tag to see its origin. The Effects sidebar opens the tab at its saved position. The group minus button reduces each eligible source by one. Start of Turn lets you apply the Stamina award from either the prompt or the roll card and closes when the final applicable task is complete. **Resolve All Cleanups** runs End Scene/Combat for the remaining participants listed in Combat Ended. Individual review is also available. In the Skill and Flaw editors, **Cancel Changes** discards the current build draft. Skill Totals are displayed in the result panel.

Version 0.15.22 adds **Choose Damage** to rolls with multiple Damage Tags, including stunted Tags. Choose the type before rolling. Each recipient resolves its own Damage and keeps an application receipt on the card. **Resolve Another Effect** uses the same receipt.

**Apply Bane** and **Apply Boon** let you search the condition catalog or define a custom Z condition. Review the binding, source, duration and effective Magnitude before applying.

The combat prompts keep outstanding turn tasks available, identify the combatants who will roll Initiative, group Deployment choices by Actor, and show which sources scene cleanup will change. The Skill and Flaw editor provides variable-specific controls and retains drafts through document changes. Library import shows destination folders and live Create, Replace and Skip counts for sheets. Checking a matching Actor explicitly selects it for replacement. Filtering the list preserves your selections.

Version 0.15.21 replaces the quick editor with the full Skill and Flaw editor for Characters, Enemies and Independent Skills.

Version 0.15.20 updates combat reviews. Roll All and Roll NPCs open with every combatant collapsed. Individual Initiative reviews open expanded. End Scene/Combat includes defeated participants removed from the tracker and groups Independent Skills with their parent Actor.

Version 0.15.19 gives MUTTS prompts a compact shared layout. Skill Rolls show temporary Tags and the live total. Defined Boost and Hinder effects carry their binding into resolution. Confirming End Scene/Combat on an Enemy clears its Damage Value, Defeated state and native token marker.

Version 0.15.18 adds a shared recipient selector to Skill cards. Add scene tokens before resolving their effects, or remove a recipient until its first application. Each effect keeps its own per-recipient adjustments and receipts. Resolve Another Effect starts collapsed. Action and Reaction rolls offer a separate Skill Stunting dialog for temporary Tags, bindings and a calculated penalty. Defeated Enemies leave the Combat Tracker and keep their token overlay and combat recovery lock.

Version 0.15.17 opens pending chat actions and turn prompts by default. Confirming a change folds that row into an inline receipt. Expand it to review the recipient and result. Recurring Damage and Regenerate each have their own Opposing Final DoS, signed Effect DoS Adjustment, and Damage Value preview. Private rolls retain their Foundry message mode. MUTTS delivers owner prompts and application results without automatic whispers.

Version 0.15.16 marks a Defeated Enemy in the native Combat Tracker and on its token. When the GM advances out of Deployment, owners can roll their remaining [Deployment] Skills for 0 AP or pass. The GM reviews Enemies and participants without an active owner, then continues to the scheduled round. Use **Review Deployment** in the tracker to reopen a pending review.

Foundry uses the published SRD Tag and condition catalogs. After a system update, existing Actors, Items, token overrides and Companion backups resolve official entries by stable ID. Opening a sheet reads the current rules without a world-wide rewrite. The sheet keeps player-entered bindings, current resources, and individual effect sources. Import previews identify unavailable official entries and bindings needing review.

Shared Core or catalog changes on main trigger the Foundry packaging workflow. After tests pass, it publishes a new patch version, ZIP and public manifest together and verifies both downloads. GMs install it from Game Systems in Foundry Setup. The author editor’s publication review covers changes that also need gameplay code.

Version 0.15.9 gives new token prototypes compact Damage Value and Action Point bars above the token, separated from the artwork by a small gap. The name stays in its native position. Independent tokens inherit their owner’s bar settings. Foundry controls who can see the bars. Adjust either resource on the sheet.

Version 0.15.8 adds Damage Value and Action Points to the native token resource bar selectors. The bars use the sheet thresholds, and HUD edits use the same resource adjustments as the sheet.

Version 0.15.7 exchanges Link Actor Data and Append Incrementing Number with Companion in individual sheets and libraries. Set them in Companion under Build → Settings or in Foundry on the prototype token.

Version 0.15.6 preselects Free Use on combat roll cards while the Skill has uses remaining. Players can choose another payment before confirming.

Version 0.15.5 keeps sheet and prompt controls in the MUTTS palette when UI themes are active. Header Improvement controls have a 12 px gap beside the roll buttons.

Version 0.15.4 adds Improvement checkboxes beside Health and Stamina totals in Character headers and Health in Character-owned Independent headers. Start and End of Turn reminders open at screen center and allow continued interaction with the table.

Version 0.15.3 places Import Character and Export Character beside Save Changes in Details and removes the outer Effects frame. Condition cards start collapsed. The browser remembers expanded cards separately for each world, user and sheet.

Version 0.15.2 aligns Universal Skill BP and Skill Totals at the right edge of the Build tab on Character, Enemy and Independent sheets.

Version 0.15.1 moves Companion exchange controls to the footer of the Actors directory. Enemy sheets and Enemy-owned Independents use **End Scene/Combat**. Their Skills do not mark or roll for Improvement. Characters and their Independents retain **End Session** and Skill Improvement.

Version 0.15.0 alphabetizes Banes, Boons, and their sources. In **Effects**, expand a condition and choose **Edit Source** or **Remove Source** beside a manual source. Current Magnitude and Static Baseline can be edited independently. Removing a manual Static source also removes its baseline. Manage build-granted sources through the granting Skill or Flaw.

Ending a started encounter prompts owners to review End Scene/Combat. The active GM reviews Enemies and participants without an online owner. Choose a participant to review their cleanup, including Independent Skills, or choose Later.

Skill lists use alphabetical order. Function Tags lead each Tag row, followed by Tags grouped by category and alphabetized within each category. Range Tags use their printed labels.

## Install in Foundry

In Foundry Setup, open **Game Systems → Install System**, paste the URL below into **Manifest URL**, and click **Install**. Then create a world using **MUTTS**.

<https://raw.githubusercontent.com/Chad-Bearsmith/MUTTS-Companion/main/apps/foundry/public/system.json>

To build locally, use Node 24 and the `zip` command. Run `npm ci` at the repository root, followed by `npm run build:foundry`. The unpacked system is in `apps/foundry/dist/` and the ZIP and manifest are in `apps/foundry/artifacts/`.

For a new public version, update the package and manifest versions and the manifest’s versioned download URL. Build the system and commit its ZIP under `apps/foundry/releases/` with the updated manifest. Keep previously published ZIPs available at their original URLs.

## Characters and Items

Create a Character or Enemy from the Actors directory. Enter Health and Stamina BP and optionally choose a creation package or enemy profile. Add a Skill or Flaw, open its Item sheet and save its values. The sheet displays shared cost calculations and base Skill Totals or Static Magnitudes. The Tag picker uses the same Skill prerequisites as Companion. For example, adding Attack makes Damage Tags available. Choose an official Tag to add it to the draft. Edit its bindings or remove it before saving. Use the Tag controls to edit custom Tags and Flaw Banes. Open an Independent’s Build tab to manage its subordinate Skills and Flaws. To remove a saved entry, use the trash icon beside Edit in the Build tab or choose **Remove Skill** or **Remove Flaw** at the bottom left of its editor. The confirmation names the entry and identifies when an Independent and its subordinate entries will be removed together.

In Build, **Add from Library** lists World Items you can observe, grouped by Skills and Flaws in their folders. Use **Import Skills & Flaws** to copy entries from JSON or TXT. A single folderless Character or Enemy export starts with eligible entries selected and the groups closed. You can select across tabs before importing.

## Exchange a Companion library

The Actors and Items directories offer the same controls. Search and select whole groups or individual rows. **Select All** covers every tab even during search. The checkbox named for the current tab becomes **All Results** while searching and covers only matches on that tab. Importing or exporting a partial library keeps the selected records’ folder paths. Characters, Enemies and Environmental Zones go to Actors. Standalone Skills and Flaws go to Items. Embedded Skills and Flaws stay on their Actors.

- **Export Library** lets the GM download a Companion backup. Choose an imported filename, **All World Sheets, Items and Folders**, or **Choose Individually**. Selected records include their parent folders. Select empty folders to export them too. The filename filter selects documents created or updated from that file.
- **Import Sheets & Library** accepts Companion JSON backups and individual sheets. The GM can review folders, sheets and standalone Items together. Matching portable IDs default to Skip. Use **Existing Sheets** for the default action or choose Skip, Copy or Replace per match. Copies receive new portable and Foundry IDs and editable names. Review the replacement list before confirming. Each replacement keeps its Foundry ID. Conflicting types and ambiguous matches are skipped. New records and folders are selected automatically. An individual Skill or Flaw exchange file creates new copies.
- **Import TXT Sheets** opens Companion’s TXT preview. Choose one or more UTF-8 files. Confirm the type for each ambiguous file, review the selected entries and resolve any Tag choices. You can correct sheet lines or edit the source of a Skill, Flaw or Environmental Zone before import. TXT imports create new records.

Library export and full restores require a GM. Players can import individual sheets, standalone definitions and TXT entries when their role allows creation of the corresponding documents. Each file is limited to 32 MiB.

Companion folder trees retain their portable IDs and ordering. Each folder belongs to one Companion tab. Mixed native folders export as parallel paths on the relevant tabs. Empty native folders without a Companion type default to Characters or Skills according to their directory. Foundry starts a new root branch at its native folder depth limit. Export reconnects the branch to its original parent.

The Build 370 release check round-tripped a Companion v.52 library with a Character, an Enemy and six folders. The re-export matched every field except the export timestamp. A repeat import created no duplicates. An explicit update retained the native Actor, Item and Active Effect IDs.

Companion portraits supply the Actor image and prototype token texture on both character and library imports. The original image keeps its dimensions and transparency. Updating a matching Actor through **Import Sheets & Library** refreshes each image that still matches its last import. A customized Actor image or token texture stays in place. The prototype supplies artwork for future token placements.

## Assisted play

Open a Skill on **Combat** or **Expertise** to inspect its modifiers and roll. Open **Effects** to see which Static and temporary sources contribute to each Bane or Boon. Players and GMs determine eligibility, legal targets, reactions and outcomes.

- To apply a Bane or Boon, choose its condition, enter a source and select Temporary or Static. Enter the Magnitude directly or choose **Final Degrees of Success** to divide by five and round up. Choose a binding for targeted Boost or Hinder. A repeat temporary application from the same source normally updates that source. Each ordinary Compel application keeps its own entry so earlier actions only reduce the compulsions active at the time. [Cumulative] retains its own stacking rule.
- The minus beside **Effective Magnitude** reduces each eligible matching source by one. The plus increases one source and lets you choose when several qualify. Expand the condition to adjust one source or toggle its checkbox. Checking a source that requires table confirmation confirms its eligibility. Permanent Tag sources are protected from ordinary reduction. Temporary sources expire at zero. Static sources retain their baseline. An Independent tracks its own effects on its Item sheet.
- Type a balance in **Damage Value**, **Action Points** or **Wealth** and press Enter or leave the field to save. The minus and plus buttons make one-point adjustments. A Stamina roll includes an **Apply Action Points** button and an editable Final Degrees of Success on success. A receipt records application on the Actor. Existing resource cards can still be applied from chat.
- Choose **End Scene/Combat** beneath the character name to reset AP and counters, clear eligible temporary sources and restore Static baselines, including missing build-granted sources. Review the affected character and its Independents before confirming.
- Choose **End Session** on Build after Training. It performs scene and session cleanup, rolls each eligible marked Skill against its unmodified target, applies BP, clears marks and posts the results. Tag upgrades remain a player choice.
- For an Actor or Independent created in 0.1.0, export a Companion backup before upgrading. Open its sheet and choose **Convert Saved Conditions to Active Effects** when it appears. Conversion preserves each condition’s portable identity, source, current Magnitude and Static baseline. New imports create Active Effects directly.

## Check character exchange on Build 371

1. Export one character from the Companion, or use the [Field Team fixture](tests/fixtures/field-team.json).
2. As GM, select **Import Sheets & Library** in either directory. Review the Character, Enemy or Environmental Zone and any official rules revision warnings. Confirm with **Import**.
3. Open the imported Actor and its embedded Items. **Export Character**, **Export Enemy**, and **Export Environmental Zone** download individual sheet backups. Library import and export also include zones and their folders. Active encounter membership stays in the world. Restore it into a fresh Companion profile. Compare the character, official and manual Tags, Independent build and live state with the original. The envelope export time changes.
4. Repeat after editing a Skill and adding a Flaw in Foundry. Verify that those edits appear in the Companion, then reopen the Foundry world to check persistence. Record the Foundry build used.

For 0.6.0, the current Companion exported Field Team to Foundry v14 Build 370. A fresh Companion profile restored the Foundry export and re-exported the same character and play data, including official and manual Tags, the Independent build and active effects. Only the export timestamp changed.

## Reproduce the assisted-play checks

1. Import the Field Team fixture into a disposable world. Open **Effects** on Field Team and click the minus beside Fatigue’s Effective Magnitude twice. The Static source should reach 0 with its baseline of 4 intact. The temporary source should fall to 1.
2. Roll Stamina on Field Team. Check the AP award against its Final Degrees of Success. Open the card as an observer and check ownership of the application control. Apply the award once as GM and reload. Confirm that the Actor gained the displayed AP exactly once and that the applied receipt persists.
3. On Field Partner’s Item sheet, apply a temporary Boost of 1 twice from one named source and once from a second source. Export Field Team and restore it in a fresh Companion profile. On Field Partner, the sources should have Magnitudes 2 and 1. The Actor’s own effects should retain their values.

See the [development roadmap](../../docs/ROADMAP.md) for the milestone scope and open rules questions.

## Phase 6 player interface

These sheets support Foundry v14 Build 371. On an Autonomous Independent’s sheet, the resource cards show Autonomous AP and the parent’s Action Points. Self-Directed limits access to the Independent’s own pool. Edit Independent opens its builder in a separate window.

- Open **Combat** or **Expertise** to roll a Skill, inspect modifiers or make an Untrained Skill Roll. Choose the context, difficulty and die mode. For an Action or Reaction, choose **Choose Stunt Tags…** to review temporary Tags, their bindings, the penalty and the adjusted Skill Total before rolling. When the Skill has multiple Damage Tags after Stunting, declare the one to use.
- The header shows Health and Stamina. Damage Value, Action Points and applicable Wealth each have a resource card with an editable balance and one-point decrease and increase buttons. At narrow widths, choose the Damage and AP summary above the tab content to expand the cards and active effects.
- Use **Effects** to inspect active sources, apply Banes and Boons, reduce matching sources and adjust or enable individual sources.
- **Independent** opens an embedded Skill’s own Combat, Expertise, Flaws, Effects and Build. Drag its card to a scene or select **Place Token** beside Health on the parent sheet or in the Independent's header to place it at the center of the current view. The token uses the Independent's portrait, falling back to the Foundry Item image. When the active GM loads the world, linked tokens still showing the default Item bag receive the portrait. Custom token images stay in place. Opening the token returns to the same Independent. Its own Damage and conditions persist across placements.
- **Build** shows the character package or Enemy profile, BP pools, Universal Skills, and searchable Skill and Flaw lists. Universal BP changes save immediately. On a Character or its Independent, use the checkbox beside a Skill to mark it for Improvement, then choose **End Session** under Improvements. An Independent shows its own Health and subordinate build. Choose **Add Skill**, **Add Flaw**, or an existing entry to open the editor. Expand a selected Tag to edit its bindings. **Add Tag** opens the searchable Tag Library. Choose **Tag Cost** for the breakdown, or the pencil beside the name to edit its details. **Save** commits the draft, including subordinate entries. **Cancel** discards edits. The trash icon asks for confirmation before removal.
- Select the sheet name to rename it. Enter or leaving the field saves, and Escape cancels. Select the portrait or initials to change or remove the image. **Choose Image** embeds a portrait up to 1 MiB in the character backup. **Browse Files** selects a Foundry asset path for use in the world.
- On Character, Enemy and Independent Skill sheets, expand **Description** directly below **Build Profile** to edit it. The field fits the full text as you type or resize the sheet. Changes save automatically. Character sheets have **Rest** and **Go Without Rest** below Improvements. Use **Export Character** or **Export Enemy** at the bottom of Build. Independents travel with their parent. Environmental Zones keep their own export footer.

[Architecture, approved prototype and live review](../../docs/foundry-sheet-review/README.md)

### Roll cards in chat

Roll cards show the roller’s name above the Skill and their portrait when available. A subordinate Skill roll names its Independent. The message keeps its Foundry speaker link, timestamp and visibility. Function Tags appear first in the Tag row on cards, sheets and editors.

New rolls record the Skill, Tags, Improvement status, dice and modifier sources at roll time. Expand **Modifier Breakdown** to inspect how the adjusted total was calculated. Advantage and Disadvantage show both digit orders. Ordinary Expertise rolls end with the result.

On a combat roll, review Action Point and additional costs above **Recipients**. Use **Add** to check or uncheck visible scene tokens and confirm with **Apply Selection**. Each effect has its own opposing Final DoS and manual adjustment for each recipient. The preview and receipt show the total adjustment, including applicable condition modifiers. Confirm the calculated amount directly on the card or use the **Open Resolution** icon beside the D100 result. Recipients with recorded results stay selected. Previous manual applications remain visible on older cards.


### Initiative in the Combat Tracker

Use the native individual roll, **Roll All** or **Roll NPCs**. One review dialog shows the participating combatants and their Stamina modifiers. Set each combatant’s Difficulty Modifier and roll mode before confirming. Cancel closes the review without rolling. Independent Skills act on the parent’s turn.

Initiative is the signed difference between the adjusted Stamina Skill Total and the effective D100 result, doubled on a Critical. The tracker sorts descending, then compares the adjusted Stamina totals used for the rolls. A manually entered score without a saved roll uses the current initiative-context Stamina total for that comparison. If both values tie, the GM can click **Tied** and assign turn positions while keeping the scores equal. The native Initiative field remains editable. The chat card records the initial degrees and signed tracker score.

The Build 370 implementation extends Foundry’s Combat and Combatant documents. The native tracker determines which combatants are eligible for its individual and bulk controls. [Foundry v14 Combat API](https://foundryvtt.com/api/v14/classes/foundry.documents.Combat.html) · [MUTTS Initiative](../../docs/RULES.md#initiative)

### Named conditions and Skill costs

A **Z Bane** or **Z Boon** uses the name entered in its Tag. **Resolve Effects** carries that name and the calculated Magnitude to the selected recipient. A Bane and Boon can share a name and still have separate sources and Magnitudes.

Open **Resolve Skill Costs** on the roll card. **Use N X** spends the specified Boon after the Skill resolves, including eligible Permanent sources. **Draining N** applies the printed Damage to the Skill user. **Charges** and **Uses** spend one use of the corresponding counter. Each button records its own receipt.

The Effects tab checks named conditions, Wounded, Defeated, and inclusive Over/Under percentages for Passive Skills and Flaws. Expand a source to see the condition. A circular dependency, ambiguous name, or situation requiring table judgment shows **Confirm at Table**. The source checkbox controls confirmation. A Flaw whose Health penalty would invalidate its own wound threshold is marked incompatible under R18. Reducing a Static source preserves its baseline.

### Turn prompts

Choose **Start Combat** in the tracker. Round 1 is Deployment. Answer **No** to begin Normal rounds in Round 2. Answer **Yes** and select the combatants granted a Surprise turn to begin Normal rounds in Round 3. The tracker remembers the schedule when reloading or rewinding. A combatant without a Surprise turn can still react.

When a player ends the final Deployment turn, the active GM’s client checks the entire encounter for unused [Deployment] Skills. If none remain, the turn advances immediately. Otherwise, owners can use or pass their Skills, and the GM chooses when to continue. If the GM is offline, Deployment stays open until a GM returns.

The active player owner receives **Roll Stamina for AP**. An Enemy or a character without an online owner prompts the active GM. The roll card lets the recipient review the award and apply it once. During that turn the sheet offers the same **Turn Action Points** roll, alongside ordinary Stamina checks. Independents act on their parent’s turn.

When the outgoing combatant has excess AP, the owner can review the balance, threshold and excess, then choose **Remove** or **Later**. The turn card remains available in chat after closing the prompt. A new turn for the same combatant expires the prior reminder. Rewinding the tracker preserves existing receipts.

### Paying for a Skill

In a started encounter, Action, Reaction and Expertise roll cards show **Action Point Cost**. Review the AP balance or select a free use, then choose **Confirm Payment**. A failed roll still costs AP. Choose **Already Paid** for a cost handled on the sheet. Exhausting gives the total cost. Innate Reactions are free. No Effort is available when choosing a generic Critical Success benefit. At the end of Deployment, the player can declare the once-per-Skill benefit for an eligible target. Each roll is settled once across all its effects and recipients.

Independent Skills use their parent's pool. Autonomous allows either pool and Self-Directed uses the Independent's own pool. Turn Stamina and recovery rolls keep their separate awards.

### Recipient adjustments

Linked tokens share one recipient. Unlinked tokens retain their own Damage and conditions, and a placed Independent resolves against its embedded Skill. The GM can also select hidden tokens. Add a recipient to see Hidden, Reduce and Amplify in each relevant effect. The card uses the effective Magnitude of each active condition, shows the sources and applies all Final DoS adjustments before converting to Damage or Magnitude. Enter any table adjustment and confirm the final amount. A change to the recipient or its applicable conditions requires another review before applying.

For Remove, choose the condition to reduce. The selected condition cannot reduce its own removal roll’s Final DoS. Review any roll-time penalties or Disadvantage from that condition separately. Unreducible ignores reductions from Banes and Boons. Fatigue-specific receipt adjustments still apply to Magnitude.

### Turn Effects and Condition Applications

The turn owner can resolve each entry separately and in any order. An Enemy or an offline player’s character routes to the active GM. Independents use their parent’s turn and their own Damage and conditions. Deployment skips beginning-of-turn effects. Surprise uses the granted turns. Returning to a turn preserves its receipts.

- **Recurring X** offers typed Damage and **Regenerate** offers Damage reduction. Applying either from a sheet or roll creates a private confirmation using the incoming Magnitude. The next start-of-turn review uses the active group’s effective Magnitude and applicable Damage or recovery adjustments.
- **Disable X** offers a one-point reduction at turn end and a repeatable **Spend 1 AP to Reduce** action on the Effects tab. **Compel X** shows the highest priority and lets the owner confirm a qualifying AP expenditure. **Controlled by X** offers a forced-action reduction. A linked controller’s turn, defeat or removal from the tracker offers a release. The table resolves equal priorities. Older unlinked controller names can be handled with the sheet’s source controls.
- A **Defeated Health Roll** appears for eligible characters and Independents. Confirm its result in chat. A Critical Success can restore Stamina eligibility during the same turn. A Critical Failure locks recovery until combat ends and gives the GM a removal control for a tracked combatant. Enemies follow their own defeat rules.
- **N Free** has a per-Skill counter. Use the roll card to spend a free use and the turn review to refresh it. **Autonomous N** adds N AP once on an eligible turn. The owner's turn ends with at most N AP in the Independent's pool.
- **Fortune** and **Misfortune**, including matching X variants, suggest the roll mode and show cancellation. Choose the mode, roll, and confirm a reduction for each source that actually granted the result. **Move** displays the maximum distance and accepts an attempted distance. The card calculates the zones prevented by Immobile and the remaining movement. The table moves tokens.
- **Erase X** offers to reduce the named Boon and clear Erase. **Inactivate X** freezes the matching Boon. **Control** records the Skill user, and **Compel** accepts the compulsion on use. **Cumulative X** adds the incoming Magnitude. **Delayed N X** schedules a declared condition on the selected recipient and offers it on the caster’s due turn. Choose the encounter if the caster participates in more than one.

[Condition rules](../../docs/RULES.md#banes--boons) · [Combat rules](../../docs/RULES.md#combat-rules)

### Resolving a roll with the GM

After Reactions settle, the roller can **Confirm** an effect or use **Apply All Effects** for the ordinary effects on one recipient. Use **Record Opposition** or **Record Support** for a Reaction. For **Move**, choose a destination and confirm movement. The same controls work from chat and the open prompt.

For a token you don't own, the active GM's client checks your selection, the original roll, costs, Reactions and the recipient's current effects. It applies the result once. You see the result status and any Opposition or Support needed for the next roll. The recipient's private modifiers and resource values stay on their sheet. Negative Final DoS fails. Zero Final DoS succeeds and can trigger applicable rules.

**Awaiting GM Connection** means the result remains pending. Confirm it once the GM reconnects. A GM still handles choices that require private information, such as selecting between multiple possible bindings or encounters. Older cards without a verifiable declaration and requests from a different scene also go to GM review. The GM can still correct targets.

Actionable cards also open in movable prompts. Drag the heading to move a prompt, or use **Open Resolution** beside the die result, resource change, or task heading to reopen it. The prompt stays open for outstanding costs, choices, and selected recipients, including requests awaiting the GM. It closes after the last outcome is recorded, including a failed effect. Results remain on the chat card. On rolls with the ordinary Critical options, the roller chooses a Critical Success and a GM chooses a Critical Failure. Initiative, Resting, turn Stamina and Defeated Health keep their specific result tables.

Lucky, Unlucky, matching Fortune and Misfortune, and the declared roll mode contribute to Advantage and Disadvantage. When Fortune and Misfortune cancel, both reductions are recorded together. Weak changes the degrees before opposition. Minimal caps the final positive result for each effect. Use the roll declarations for Versatile, Ignore and delayed Skills. A roll card offers **Record Flaw Event** only for a matching use or recorded resolution on the Flaw’s owner. Confirm an occurrence once to save its Static Magnitude change on the card. The sheet’s **Declare a Flaw Event** control covers events observed at the table, including a mixed result that needs a ruling.

In 0.15.72, enter **Opposing Final DoS** and **Support FDoS** once per recipient. With multiple recipients, **All Recipients** sets the common values. Individual offsets carry forward as the common values change. Applied entries retain their original numbers. **Move** asks how far the recipient moves. **Move To** asks for the mover’s current zone and the destination, accounts for the mover’s Immobile, and records movement for the table to carry out. For **Reachable**, declare destination zones before rolling and confirm reachability or record failure against that target.

In 0.15.71, each affected Actor gets a separate **Flaw Events** card for the originating roll. Later qualifying effects add rows to the same card. Each row shows its trigger, source and proposed Static Magnitude, then keeps its Applied entry. The movable prompt goes to the Actor’s online owner, or the GM for Enemies and offline owners. Older rolls keep their original controls.

Recipients opens when targets are added. It holds the shared and individual reaction values and collapses once all selected effects are resolved. Confirming an effect keeps its row or receipt in view in chat and in the resolution prompt.

Action and Reaction rolls show **Targets** above **Roll D100**. The dialog starts with your targeted canvas tokens. Use **Choose Targets** to review eligible tokens and interactable Environmental Zones. In tracked combat, confirm eligible targets when the declaration is due. Only outside tracked combat can you choose **At the Table** for an unrecorded target. A selected recipient locks **Roll Context**. A self-only selection uses **Standard Skill Roll** and any other recipient uses **Targeting Others**. Clearing the selection restores the previous manual context. **Modifier Breakdown** records the original declaration, and **Edit Targets** corrects pending recipients while retaining applied entries.

In SRD edition 19, **Delay** and **Delayed N** with targets declared on resolution include targeting-dependent penalties and ignore targeting-dependent bonuses at use. The original roll holds that total through release. **Delayed Actions** in the caster’s Start of Turn prompt links to the original cards and shows their declared timing or remaining turns. Choosing **No Effort** preselects the zero-AP payment for confirmation. New Skills and rolls no longer offer **Move To** or **Reachable**. Previously posted movement cards retain their original controls.

### Environmental Zones

The four Environmental modifiers belong on participants. Flaws can apply **Amplify Environmental Bane** or **Reduce Environmental Boon**. Passive Skills can apply **Amplify Environmental Boon** or **Reduce Environmental Bane**. In Effects, a source showing **15 → 7** has Magnitude 15 on the Zone and 7 for this occupant. Environmental Fatigue includes both Environmental and Fatigue modifiers. At zero, the source shows **Suppressed** and resumes when its adjusted Magnitude rises above zero.

Select the zone name to edit it. Press Enter or click away to save, or press Escape to cancel. Select the portrait or initials to upload, replace or remove an image. **Choose Image** embeds a PNG, JPEG, WebP or GIF up to 1 MiB in the sheet and library backups. **Browse Files** uses a Foundry asset path that stays in the world. The prototype token follows the portrait unless it has its own artwork. Existing placed tokens retain their artwork.

Create an **Environmental Zone** from the Actors directory. Set its Combat Zone coverage and add its Environmental Banes and Boons. Place copies of its linked token in each covered Combat Zone. On the zone sheet, check the affected participants as they enter and uncheck them as they leave. Coverage and token movement leave those selections under the table’s control.

Each checked participant reads the zone’s current Magnitudes. Its linked tokens share one set of sources. Enable **Interactable** to make the zone available to Remove Skills. Select its token and reduce a matching condition through the ordinary Skill chat card. A reduction to zero removes that source for every occupant.
