# MUTTS for Foundry VTT

Version 0.2.0 adds assisted play to the character, enemy and Independent sheets on Foundry VTT v14 Stable 12 (Build 370). Characters and enemies can move between Foundry and the Companion using single-character backups.

## Install in Foundry

In Foundry Setup, open **Game Systems → Install System**, paste the URL below into **Manifest URL**, and click **Install**. Then create a world using **MUTTS**.

<https://raw.githubusercontent.com/Chad-Bearsmith/MUTTS-Companion/main/apps/foundry/public/system.json>

To build locally, use Node 24 and the `zip` command. Run `npm ci` at the repository root, followed by `npm run build:foundry`. The unpacked system is in `apps/foundry/dist/` and the ZIP and manifest are in `apps/foundry/artifacts/`.

For a new public version, update the package and manifest versions and the manifest’s versioned download URL. Build the system and commit its ZIP under `apps/foundry/releases/` with the updated manifest. Keep previously published ZIPs available at their original URLs.

## Characters and Items

Create a Character or Enemy from the Actors directory. Enter Health and Stamina BP and optionally choose a creation package or enemy profile. Add a Skill or Flaw, open its Item sheet and save its values. The sheet displays shared cost calculations and base Skill Totals or Static Magnitudes. Choose an official Tag to add it to the draft. Edit its bindings or remove it before saving. Advanced fields accept the portable JSON shape for custom Tags, a Flaw’s Bane and an Independent’s subordinate build.

## Use assisted play

Open **Assisted play** on an Actor or an embedded Independent Skill. Choose a Skill and roll context to see its base total, adjusted total and the sources of supported modifiers. Use **Refresh Static Tag sources** after editing Tags to update the effects granted by that build. The table determines eligibility, legal targets, reactions and combat outcomes.

- To apply a Bane or Boon, choose its condition, enter a source and select Temporary or Static. Enter the Magnitude directly or choose **Final Degrees of Success** to divide by five and round up. Choose a binding for targeted Boost or Hinder. A repeat temporary application from the same source updates that source. A different source keeps its own entry.
- **Reduce** applies the entered reduction to every active matching source on that recipient that allows ordinary reduction. Permanent Tag sources are protected. Temporary sources expire at zero. Static sources retain their baseline. **Restore baseline** is available for eligible Static sources. An Independent tracks its own effects and Damage on its Item sheet.
- Use **Damage** and **Action Points** buttons for one-point adjustments. To request a change through chat, select the recipient, resource and signed amount on an Actor sheet, then click **Post resource card**. A recipient owner or GM can apply it. The recipient records the applied card so a second click or page reload cannot apply it again.
- For an Actor or Independent created in 0.1.0, export a Companion backup before upgrading. Open its sheet and choose **Convert saved conditions to Active Effects** when it appears. Conversion preserves each condition’s portable identity, source, current Magnitude and Static baseline. New imports create Active Effects directly.

## Check character exchange on Build 370

1. Export one character from the Companion, or use the [complex migration fixture](../companion/tests/fixtures/backups/v18-ally.json).
2. As GM, select **Import Companion character** in the Actors directory or on an Actor sheet. Review pack versions and warnings. **Create new Actor** creates a separate Actor on each import. Existing Actors are preserved.
3. Open the imported Actor and its embedded Items. **Export Companion character** downloads a single-character backup. Restore it into a fresh Companion profile. Compare the character, custom fields, embedded packs, exact references, Independent build and live state with the original. The envelope export time changes.
4. Repeat after editing a Skill and adding a Flaw in Foundry. Verify that those edits appear in the Companion, then reopen the Foundry world to check persistence. Record the Foundry build used.

On Build 370, Field Team from the complex fixture was exported from Companion v.41, imported into a fresh MUTTS world and restored into a fresh Companion profile. The re-export matched the input except for the export timestamp. Changing Field Partner from 75 to 120 BP raised its displayed Skill Total from 25 to 70. That edit and a new 15-point Flaw survived a second Companion restore and a Foundry server restart. Both comparisons included the embedded pack, custom layout, Independent build and play state.

## Reproduce the assisted-play checks

1. Import the complex fixture into a disposable world. Open **Assisted play** on Field Team and reduce Fatigue by 6 final Degrees of Success. The Static source should reach 0 with its baseline of 4 intact. The temporary source should fall to 1.
2. Post a card granting Field Team 1 AP. Open chat as a player without ownership and check that the message is visible and has no Apply button. As the GM, click **Apply resource change** twice and reload. AP should move from 3 to 4 and the card should read **Applied**.
3. On Field Partner’s Item sheet, apply a temporary Boost of 1 twice from one named source and once from a second source. Export Field Team and restore it in a fresh Companion profile. On Field Partner, the sources should have Magnitudes 2 and 1. The Actor’s own effects should retain their values.

See the [development roadmap](../../docs/ROADMAP.md) for the milestone scope and open rules questions.

## Player interface design review

Phase 6 proposes a persistent play header, a resource panel, five Actor tabs, and structured Skill and Flaw builders for Build 370. The interactive design uses a disposable sample character and runs separately from the installed system. [Review the prototype and implementation plan](../../docs/foundry-sheet-review/README.md)
