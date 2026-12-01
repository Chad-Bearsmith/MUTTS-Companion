# MUTTS for Foundry VTT

Version 0.4.0 adds the approved Build interface to Character, Enemy and Independent sheets on Foundry VTT v14 Stable 12 (Build 370). Characters and enemies can move between Foundry and the Companion using single-character backups.

## Install in Foundry

In Foundry Setup, open **Game Systems → Install System**, paste the URL below into **Manifest URL**, and click **Install**. Then create a world using **MUTTS**.

<https://raw.githubusercontent.com/Chad-Bearsmith/MUTTS-Companion/main/apps/foundry/public/system.json>

To build locally, use Node 24 and the `zip` command. Run `npm ci` at the repository root, followed by `npm run build:foundry`. The unpacked system is in `apps/foundry/dist/` and the ZIP and manifest are in `apps/foundry/artifacts/`.

For a new public version, update the package and manifest versions and the manifest’s versioned download URL. Build the system and commit its ZIP under `apps/foundry/releases/` with the updated manifest. Keep previously published ZIPs available at their original URLs.

## Characters and Items

Create a Character or Enemy from the Actors directory. Enter Health and Stamina BP and optionally choose a creation package or enemy profile. Add a Skill or Flaw, open its Item sheet and save its values. The sheet displays shared cost calculations and base Skill Totals or Static Magnitudes. Choose an official Tag to add it to the draft. Edit its bindings or remove it before saving. Use the Tag controls to edit custom Tags and Flaw Banes. Open an Independent’s Build tab to manage its subordinate Skills and Flaws.

## Assisted play in the development build

Open a Skill on **Combat** or **Expertise** to inspect its modifiers and roll. Open **Effects** to see which Static and temporary sources contribute to each Bane or Boon. Players and GMs determine eligibility, legal targets, reactions and outcomes.

- To apply a Bane or Boon, choose its condition, enter a source and select Temporary or Static. Enter the Magnitude directly or choose **Final Degrees of Success** to divide by five and round up. Choose a binding for targeted Boost or Hinder. A repeat temporary application from the same source updates that source. A different source keeps its own entry.
- **Reduce** applies the entered reduction to every active matching source on that recipient that allows ordinary reduction. Permanent Tag sources are protected. Temporary sources expire at zero. Static sources retain their baseline. **Restore baseline** is available for eligible Static sources. An Independent tracks its own effects and Damage on its Item sheet.
- Type a balance in **Damage Value**, **Action Points** or **Wealth** and press Enter or leave the field to save. The minus and plus buttons make one-point adjustments. A Stamina roll includes an **Apply Action Points** button and an editable Final Degrees of Success on success. A receipt records application on the Actor. Existing resource cards can still be applied from chat.
- Choose **End Scene/Combat** on Effects to reset AP and counters, clear eligible temporary sources and restore Static baselines, including missing build-granted sources. Review the affected character and its Independents before confirming.
- Choose **End Session** on Build after Training. It performs scene and session cleanup, rolls each eligible marked Skill against its unmodified target, applies BP, clears marks and posts the results. Tag upgrades remain a player choice.
- For an Actor or Independent created in 0.1.0, export a Companion backup before upgrading. Open its sheet and choose **Convert Saved Conditions to Active Effects** when it appears. Conversion preserves each condition’s portable identity, source, current Magnitude and Static baseline. New imports create Active Effects directly.

## Check character exchange on Build 370

1. Export one character from the Companion, or use the [complex migration fixture](../companion/tests/fixtures/backups/v18-ally.json).
2. As GM, select **Import Companion Character** in the Actors directory or on an Actor sheet. Review pack versions and warnings. **Create New Actor** creates a separate Actor on each import. Existing Actors are preserved.
3. Open the imported Actor and its embedded Items. **Export Character** downloads a single-character backup. Restore it into a fresh Companion profile. Compare the character, custom fields, embedded packs, exact references, Independent build and live state with the original. The envelope export time changes.
4. Repeat after editing a Skill and adding a Flaw in Foundry. Verify that those edits appear in the Companion, then reopen the Foundry world to check persistence. Record the Foundry build used.

On Build 370, Field Team from the complex fixture was exported from Companion v.41, imported into a fresh MUTTS world and restored into a fresh Companion profile. The re-export matched the input except for the export timestamp. Changing Field Partner from 75 to 120 BP raised its displayed Skill Total from 25 to 70. That edit and a new 15-point Flaw survived a second Companion restore and a Foundry server restart. Both comparisons included the embedded pack, custom layout, Independent build and play state.

## Reproduce the assisted-play checks

1. Import the complex fixture into a disposable world. Open **Effects** on Field Team and reduce Fatigue by 6 final Degrees of Success. The Static source should reach 0 with its baseline of 4 intact. The temporary source should fall to 1.
2. Roll Stamina on Field Team. Check the AP award against its Final Degrees of Success. Open the card as an observer and check ownership of the application control. Apply the award once as GM and reload. Confirm that the Actor gained the displayed AP exactly once and that the applied receipt persists.
3. On Field Partner’s Item sheet, apply a temporary Boost of 1 twice from one named source and once from a second source. Export Field Team and restore it in a fresh Companion profile. On Field Partner, the sources should have Magnitudes 2 and 1. The Actor’s own effects should retain their values.

See the [development roadmap](../../docs/ROADMAP.md) for the milestone scope and open rules questions.

## Phase 6 player interface

The approved redesign is available in the development build for Foundry v14 Build 370.

- Open **Combat** or **Expertise** to roll a Skill, inspect modifiers or make an Untrained Skill Roll. Choose the context, difficulty and die mode. **Resolve Effects** on the resulting chat card opens a recipient and amount picker.
- The header shows Health and Stamina. Damage Value, Action Points and applicable Wealth each have a resource card with an editable balance and one-point decrease and increase buttons. At narrow widths, choose the Damage and AP summary above the tab content to expand the cards and active effects.
- Use **Effects** to inspect active sources, apply Banes and Boons, reduce matching sources, increase or remove an instance, or restore an eligible Static baseline.
- **Independent** opens an embedded Skill’s own Combat, Expertise, Flaws, Effects, Build and Details. Drag its card to a scene or use **Place as Token** at the center of the current view. Opening the token returns to the same Independent. Its own Damage and conditions persist across placements.
- **Build** shows the character package or Enemy profile, BP pools, Universal Skills, and searchable Skill and Flaw lists. Universal BP changes save immediately. Use the checkbox beside a Skill to mark it for Improvement, then choose **End Session** under Improvements. An Independent shows its own Health and subordinate build. Add or edit an entry in the list, or choose **Open Full Editor** for Tags and bindings. The Item builder previews Tag costs as you edit. Search by name or category, choose bindings, or enter a custom Tag. Independent builds have subordinate Skill and Flaw editors. Choose **Save Build** to commit a draft.
- Find description, portrait, session notes, custom fields and character exchange under **Details**. Changes to Actor fields use **Save Changes**. **Choose Image** embeds a portrait up to 1 MiB in the character backup. **Browse Files** selects a Foundry asset path for use in the world.

[Architecture, approved prototype and live review](../../docs/foundry-sheet-review/README.md)

### Roll cards in chat

New rolls record the Skill, Tags, Improvement status, dice and modifier sources at roll time. Expand **Modifier Breakdown** to inspect how the adjusted total was calculated. Advantage and Disadvantage show both digit orders. Ordinary Expertise rolls end with the result.

On combat rolls, expand **Resolve Effects**, enter opposing Final DoS and open an effect to adjust its degrees. Critical choices are entered before opposition. Damage and Recovery use Final DoS, while condition Magnitudes use Final DoS divided by five, rounded up. Choose the recipient and confirm the amount in the application dialog. Applied effects are recorded per recipient. The sheet continues to handle Improvement marking. Older rolls retain their original result and manual resolution control.

### Initiative in the Combat Tracker

Use the native individual roll, **Roll All** or **Roll NPCs**. One review dialog shows the participating combatants and their Stamina modifiers. Set each combatant’s Difficulty Modifier and roll mode before confirming. Cancel closes the review without rolling. Independent Skills act on the parent’s turn.

Initiative is the signed difference between the adjusted Stamina Skill Total and the effective D100 result, doubled on a Critical. The tracker sorts descending, then compares the adjusted Stamina totals used for the rolls. A manually entered score without a saved roll uses the current initiative-context Stamina total for that comparison. If both values tie, the GM can click **Tied** and assign turn positions while keeping the scores equal. The native Initiative field remains editable. The chat card records the initial degrees and signed tracker score.

The Build 370 implementation extends Foundry’s Combat and Combatant documents. The native tracker determines which combatants are eligible for its individual and bulk controls. [Foundry v14 Combat API](https://foundryvtt.com/api/v14/classes/foundry.documents.Combat.html) · [MUTTS Initiative](../../docs/RULES.md#initiative)
