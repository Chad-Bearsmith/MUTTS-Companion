# MUTTS for Foundry VTT

Version 0.1.0 was tested on Foundry VTT v14 Stable 12 (Build 370). The first build includes character and enemy Actor sheets, editable Skill and Flaw Items, shared BP and Skill Total calculations, and single-character exchange with the Companion.

## Install in Foundry

In Foundry Setup, open **Game Systems → Install System**, paste the URL below into **Manifest URL**, and click **Install**. Then create a world using **MUTTS**.

<https://raw.githubusercontent.com/Chad-Bearsmith/MUTTS-Companion/main/apps/foundry/public/system.json>

To build locally, use Node 24 and the `zip` command. Run `npm ci` at the repository root, followed by `npm run build:foundry`. The unpacked system is in `apps/foundry/dist/` and the ZIP and manifest are in `apps/foundry/artifacts/`.

For a new public version, update the package and manifest versions and the manifest’s versioned download URL. Build the system and commit its ZIP under `apps/foundry/releases/` with the updated manifest. Keep previously published ZIPs available at their original URLs.

## Characters and Items

Create a Character or Enemy from the Actors directory. Enter Health and Stamina BP and optionally choose a creation package or enemy profile. Add a Skill or Flaw, open its Item sheet and save its values. The sheet displays shared cost calculations and base Skill Totals or Static Magnitudes. Choose an official Tag to add it to the draft. Edit its bindings or remove it before saving. Advanced fields accept the portable JSON shape for custom Tags, a Flaw’s Bane and an Independent’s subordinate build.

## Check character exchange on Build 370

1. Export one character from the Companion, or use the [complex migration fixture](../companion/tests/fixtures/backups/v18-ally.json).
2. As GM, select **Import Companion character** in the Actors directory or on an Actor sheet. Review pack versions and warnings. **Create new Actor** creates a separate Actor on each import. Existing Actors are preserved.
3. Open the imported Actor and its embedded Items. **Export Companion character** downloads a single-character backup. Restore it into a fresh Companion profile. Compare the character, custom fields, embedded packs, exact references, Independent build and live state with the original. The envelope export time changes.
4. Repeat after editing a Skill and adding a Flaw in Foundry. Verify that those edits appear in the Companion, then reopen the Foundry world to check persistence. Record the Foundry build used.

On Build 370, Field Team from the complex fixture was exported from Companion v.41, imported into a fresh MUTTS world and restored into a fresh Companion profile. The re-export matched the input except for the export timestamp. Changing Field Partner from 75 to 120 BP raised its displayed Skill Total from 25 to 70. That edit and a new 15-point Flaw survived a second Companion restore and a Foundry server restart. Both comparisons included the embedded pack, custom layout, Independent build and play state.

The first milestone preserves Bane and Boon state in character exchange. Interactive chat cards and Active Effects are later milestones. See the [roadmap](../../docs/ROADMAP.md).
