# Custom Sheet Layouts

The Sheet Layout Editor is in **Companion: Library & Content → Content Packs**. Layouts work offline and use either the standard Character or Enemy rules. A sheet type adds its own library tab. Custom fields can store extra information, calculate a read-only result, or provide a divider. Packs can customize selected built-in calculations.

## Try the Example Pack

1. Download the Example Pack. Choose the downloaded JSON under **Content Pack File**, review the preview, and select **Install Pack**.
2. Go to the main page and open **Allies**. Create an Ally. In Build, choose a Role, enter an alias in Known As, add Background Notes, and enter 2.5 in **Favors Owed** under **Table Notes**. **Favor Balance** shows 7.5. Change the input in Play to see the balance update.
3. In Play, Profile appears above Skills. Role and Known As are available in both modes. Background Notes appear in Build. Available appears in Play. Reference Notes appear in Build, so Source Note follows the section's visibility even though its own setting permits both modes. Draft Note is hidden in both.
4. The Ally example hides Damage Value in Play and leaves the other trackers visible. Open Build to find Damage Value and Wealth. Changes in Build apply when you save the sheet.
5. For an Enemy example, use the **Rivals** tab. Enter 50 Health BP and save a Rival. The pack’s display formula shows Defeat Threshold as 151. The Rival is Defeated at 150 Damage Value under the official calculation. The Play tracker hides Action Point Threshold.

## Edit or create a layout

1. Choose **Create Layout Pack** to start a new pack. To start from a file, import it and choose **Edit Sheet Layouts** in Pack Preview. To start from an installed pack, select its **Review** button and then **Edit Sheet Layouts**. The editor gives a copy of an existing pack the next patch version. Use **Pack Details** to set the pack name, ID, version, credits, and license.
2. Choose an existing sheet type or select **Add Sheet Type**. In **Sheet Type Details**, set the singular name, library tab name, stable ID, and Character or Enemy base. Give each type a unique ID within its pack.
3. Select **Add Section**, open the new section, and give it a title. Set its visibility for Build, Play, both modes, or neither. Use the handle to drag the section into order or use the up and down buttons. Built-in blocks can move and can be hidden in Play. Build always keeps the standard editing controls. The sheet name, Character Build Profile, and settings belong to Build. The Enemy Profile appears on Enemy-based sheets.
4. In a custom section, select **Add Field**. Set the field label, input type, visibility, and optional help text. Choose short text, long text, number, calculated number, checkbox, or dropdown. Enter one distinct choice per line for a dropdown. A field is visible only when both its section and its own setting allow the current mode.
5. Drag fields to reorder, use the arrow buttons, or choose **Move Field to Section** to move a field to another custom section. **Remove Field** and **Remove Section** remove that definition from the draft. Use **Hidden** to retain the definition in the editor and keep it off both sheets. Keep the same field ID when moving or renaming fields. Adding a field back with its original ID restores compatible saved values.
6. Open **Play Tracker Visibility** to control Damage Value, Defeated, Action Points, and threshold display individually. These choices affect presentation. Damage, defeat, Action Points, and thresholds still follow the base rules. Build keeps access to the trackers.
7. Use **Preview Build** and **Preview Play** to check where items appear on a sample sheet. Select **Download Pack** to keep a portable JSON file. Select **Review Pack** to check the draft and install it on this device. Download before leaving the editor to keep a copy for later editing.

## Extend or duplicate a section

- Open a built-in section in the editor and use **Add Field**. On a single-instance block, it is inside **Built-in Fields**. On a repeating list, **Section Fields** adds a field above the list. This creates one value per sheet for that section. The built-in controls stay available in Build. **Show in Play** controls the visibility of the section.
- In **Skills**, **Flaws**, **Banes**, **Boons**, or **General Counters**, open **Built-in Fields** and use **Add Skill Field**, **Add Flaw Field**, **Add Bane Field**, **Add Boon Field**, or **Add Counter Field** for an input on every entry in that list. Each Skill, Flaw, Bane, Boon, or general counter stores its own value. The editor preview includes sample entries for sections with entry fields. Open a sample entry to see the fields.
- Use **Duplicate Section** on a custom section or a list. The editor inserts a copy directly below the original and names it **Skills Copy**, **Skills Copy 2**, or the equivalent for that section. Rename it under **Section Title**. A copy has its own field IDs and an empty list to fill. Use the copy's own Add button to create entries for it. General Counters are editable in their section in Build on sheets with a custom layout.
- Skills and conditions in every list still participate in the character's calculations, Improvement, and cleanup. Automatically generated Banes, Boons, and Skill counters stay with their standard sections or parent Skills. Single-instance controls such as Health and Wealth remain on the original sheet block. Use **Duplicate Custom Fields** to copy the extra inputs attached to one of those blocks.
- Removing a copied list from a new pack version places its existing entries back in the matching standard section. Reusing the copied list's stable ID in a later version brings them back to that list. Hidden and removed custom fields keep their saved data.

In the downloadable **Allies** example, **Skill Plan** is shared by the Skills section. **Training Notes** and a divider sit between **Skill Name** and **Build Points** in Build. **Build Points** is hidden in Play. **Specialty Skills** is a separate list with its own **Specialty Plan**, per-Skill **Practice Goal**, and calculated **Practice BP**.

## Customize built-in fields

Open a standard section or a copied list, then open **Built-in Fields**. Built-in fields, custom fields, and dividers use the same order. Select **Add Divider**, then drag it or use the arrows to place it between fields. Dividers have visibility settings and no saved value. In a repeating section, these changes apply to each entry. Fields shared by the whole list have a separate order. Open a field to change its label and choose Build, Play, both, or Hidden. **Remove from Layout** sets it aside in the editor, and **Restore to Layout** restores it. **Reset Built-in Fields** restores the section's original labels, order, and visibility.

A required field that you hide or remove remains available under **Required Fields** in Build. Saved values stay on the sheet. The field's mode-specific controls still apply. Its official calculation remains the default. For example, **Reset Value** is edited in Build, and a hidden **Build Points** value still counts toward the Skill Total. Card headings continue to identify their entries. In the Allies example, the built-in **Build Points** line appears in Build and is hidden in Play.

## Set up calculated fields

1. Add a field and pick **Calculated Number** as its **Input Type**.
2. Choose an **Operation** and its values. A value can be a number, a supported sheet value, another numeric field, or a supported value from the current entry. For example, set **Operation** to **− Subtract**, **First Value** to **Number** (10), and **Second Value** to **Field · Favors Owed**.
3. Choose rounding if needed. **Always Round Up** rounds toward positive infinity, so −2.5 becomes −2. Use additional calculated fields to chain operations. A formula with a blank input or division by zero displays **Unavailable**. The editor flags missing and circular field references before you review or download a pack.

For a built-in override, open the field and change **Calculation** from **Official rule** to **Override Display** or **Override Rules & Display**. The latter applies to play behavior even when the field is hidden. For example, a rules override for Defeat Threshold also changes when the app marks the character Defeated. **Official value** refers to the result before the pack override. The app uses the official result if the override does not produce a whole, non-negative number. Explicit per-sheet threshold settings under **Optional Overrides** take precedence.

The editor supports overrides for Health and Stamina totals, Defeat and Action Point Thresholds, Skill Total, Passive Static Magnitude and Remainder BP, and Flaw Static Magnitude. Tag cost rules and other rule operations follow the standard app behavior. Changes apply to the exact installed version of the sheet type.

## Publish an update

Use the same pack ID and sheet type ID to make a new version of a type. Give any changed pack a new content version, such as 2.0.1. Changing an existing file under an already installed ID and version is blocked. Newly created sheets use the newest installed version. Existing sheets keep the version they were created with or last selected. To try an update on an existing sheet, export it first, then pick the new version under **Build → Settings → Sheet Type** and save. Changing the field label, section, order, or visibility preserves values. A field type change can make the old value unavailable for display. Restoring the old type and ID exposes a compatible value if it has not been overwritten.

## Uninstall a pack

Under **Companion: Library & Content → Content Packs → Installed Packs**, select **Uninstall** next to the exact version and confirm. If a sheet, folder, or another installed pack still uses the version, the app lists it. Switch or remove those references before trying again. For a sheet, changing its custom sheet type, deselecting the pack in Build, and updating linked Tags are separate actions. Reinstall an unused version from its original JSON file when needed.

## JSON reference

Schema 6 adds formulas, dividers, and mixed field order. Schema 5 adds built-in field customization to schema 4. Schema 4 added extra fields on standard sections, per-entry fields, and independent lists. A pack includes its manifest, `tags`, `conditions`, and `sheetTypes` arrays. A sheet type has `id`, `name`, `plural`, `base` (`character` or `enemy`), and optionally `layout`. Earlier schema 1 through 5 packs still import.

- A layout has `sections` in display order and a `hiddenPlayControls` array. Supported tracker IDs are `damage`, `defeatThreshold`, `defeated`, `ap`, and `apThreshold`.
- A standard section has `kind: "standard"`, its built-in `id`, and `showInPlay`. Omitted standard sections are appended in default order. The built-in IDs are `identity`, `enemy`, `character:profile`, `art`, `universal`, `trackers`, `wealth`, `skills`, `flaws`, `banes`, `boons`, `counters`, `cleanup`, and `settings`. Only blocks applicable to the selected mode and sheet are shown. Build manages general counters in Settings.
- In schema 4, standard sections also accept optional `fields`. Skills, Flaws, Banes, Boons, and General Counters also accept `entryFields`. A duplicate list has `kind: "list"`, an independent `id`, `source` (`skills`, `flaws`, `banes`, `boons`, or `counters`), `title`, `showInPlay`, `fields`, and `entryFields`.
- In schema 5, standard sections and duplicate lists accept optional `nativeFields`. Entries use a supported built-in `id` and can supply `label`, `visibility`, and `removed: true`. The array sets presentation order and any omitted built-in field follows in its original order. For example, `"nativeFields": [{"id":"function","label":"Skill Type"},{"id":"bp","visibility":"build"}]` on Skills renames Function and keeps Build Points in Build. Existing `hiddenPlayControls` still supplies the default tracker visibility.
- In schema 6, a section with built-in fields may include `fieldOrder`, for example `["native:name", "field:training-notes", "field:training-divider", "native:bp"]`. Omitted items follow in their existing order. For lists, `fieldOrder` interleaves built-in controls with `entryFields`. For a single-instance block it uses `fields`.
- Field kinds `calculated` and `divider` use the same field keys as other custom fields. A calculated field adds a `formula`. A supported built-in field's `nativeFields` setting can add `calculation: { "scope": "display", "formula": ... }` or use `"scope": "rules"`.
- A formula has `operation`, `left`, optional `round` (`up` or `down`), and `right` for operations other than `value`. The operations are `value`, `add`, `subtract`, `multiply`, `divide`, `min`, and `max`. Operands use `{ "kind": "constant", "value": 10 }`, `{ "kind": "field", "id": "favor-count" }`, `{ "kind": "sheet", "id": "health" }`, or `{ "kind": "entry", "id": "buildPoints" }`. `{ "kind": "original" }` is available only inside a built-in override. Sheet IDs and applicable entry IDs are listed in the editor’s value pickers.
- A custom section has `kind: "custom"`, `id`, `title`, `visibility`, and ordered `fields`. A field has `id`, `label`, `kind`, `visibility`, `help`, and `options`. Use an empty options array except for dropdowns.
- Visibility values are `both`, `build`, `play`, and `hidden`. Field kinds are `text`, `textarea`, `number`, `checkbox`, and `select`. IDs use lower-case letters, digits, or hyphens, start with a letter, and have up to 64 characters. Field IDs must be unique across all sections of a sheet type.

Custom layouts apply to the main sheet. Independent Skill sheets keep their standard layout. Sharing a JSON pack shares the layout and definitions. Use sheet or library backups to move filled-in field values.
