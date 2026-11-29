# Custom Sheet Layouts

The Sheet Layout Editor is in **Companion: Library & Content → Content Packs**. Layouts work offline and use either the standard Character or Enemy rules. A sheet type adds its own library tab. Custom fields store extra information alongside the standard MUTTS controls and calculations.

## Try the Example Pack

1. Download the Example Pack. Choose the downloaded JSON under **Content Pack File**, review the preview, and select **Install Pack**.
2. Go to the main page and open **Allies**. Create an Ally. In Build, choose a Role, enter an alias in Known As, add Background Notes, and enter Favors Owed under Table Notes. Save the sheet.
3. In Play, Profile appears above Skills. Role and Known As are available in both modes. Background Notes appear in Build. Available appears in Play. Reference Notes appear in Build, so Source Note follows the section's visibility even though its own setting permits both modes. Draft Note is hidden in both.
4. The Ally example hides Damage Value in Play and leaves the other trackers visible. Open Build to find Damage Value and Wealth. Changes in Build apply when you save the sheet.
5. For an Enemy example, use the **Rivals** tab. Rivals use Enemy rules and have a Play-only Encounter Notes section. Their Play tracker hides Action Point Threshold.

## Edit or create a layout

1. Choose **Create Layout Pack** to start a new pack. To start from a file, import it and choose **Edit Sheet Layouts** in Pack Preview. To start from an installed pack, select its **Review** button and then **Edit Sheet Layouts**. The editor gives a copy of an existing pack the next patch version. Use **Pack Details** to set the pack name, ID, version, credits, and license.
2. Choose an existing sheet type or select **Add Sheet Type**. In **Sheet Type Details**, set the singular name, library tab name, stable ID, and Character or Enemy base. Give each type a unique ID within its pack.
3. Select **Add Section**, open the new section, and give it a title. Set its visibility for Build, Play, both modes, or neither. Use the handle to drag the section into order or use the up and down buttons. Built-in blocks can move and can be hidden in Play. Build always keeps the standard editing controls. The sheet name and settings belong to Build. The Enemy Profile appears on Enemy-based sheets.
4. In a custom section, select **Add Field**. Set the field label, input type, visibility, and optional help text. Use short text for single-line entries, long text for notes, number for a numeric value, checkbox for an on/off value, or dropdown for a fixed set of choices. Enter one distinct choice per line for a dropdown. A field is visible only when both its section and its own setting allow the current mode.
5. Drag fields to reorder, use the arrow buttons, or choose **Move Field to Section** to move a field to another custom section. **Remove Field** and **Remove Section** remove that definition from the draft. Use **Hidden** to retain the definition in the editor and keep it off both sheets. Keep the same field ID when moving or renaming fields. Adding a field back with its original ID restores compatible saved values.
6. Open **Play Tracker Visibility** to control Damage Value, Defeated, Action Points, and threshold display individually. These choices affect presentation. Damage, defeat, Action Points, and thresholds still follow the base rules. Build keeps access to the trackers.
7. Use **Preview Build** and **Preview Play** to check where items appear on a sample sheet. Select **Download Pack** to keep a portable JSON file. Select **Review Pack** to check the draft and install it on this device. Download before leaving the editor to keep a copy for later editing.

## Publish an update

Use the same pack ID and sheet type ID to make a new version of a type. Give any changed pack a new content version, such as 2.0.1. Changing an existing file under an already installed ID and version is blocked. Newly created sheets use the newest installed version. Existing sheets keep the version they were created with or last selected. To try an update on an existing sheet, export it first, then pick the new version under **Build → Settings → Sheet Type** and save. Changing the field label, section, order, or visibility preserves values. A field type change can make the old value unavailable for display. Restoring the old type and ID exposes a compatible value if it has not been overwritten.

## JSON reference

Schema 3 extends schema 2. A pack includes its manifest, `tags`, `conditions`, and `sheetTypes` arrays. A sheet type has `id`, `name`, `plural`, `base` (`character` or `enemy`), and optionally `layout`. Earlier Schema 1 and 2 packs still import.

- A layout has `sections` in display order and a `hiddenPlayControls` array. Supported tracker IDs are `damage`, `defeatThreshold`, `defeated`, `ap`, and `apThreshold`.
- A standard section has `kind: "standard"`, its built-in `id`, and `showInPlay`. Omitted standard sections are appended in default order. The built-in IDs are `identity`, `enemy`, `art`, `universal`, `trackers`, `wealth`, `skills`, `flaws`, `banes`, `boons`, `counters`, `cleanup`, and `settings`. Only blocks applicable to the selected mode and sheet are shown. Build manages general counters in Settings.
- A custom section has `kind: "custom"`, `id`, `title`, `visibility`, and ordered `fields`. A field has `id`, `label`, `kind`, `visibility`, `help`, and `options`. Use an empty options array except for dropdowns.
- Visibility values are `both`, `build`, `play`, and `hidden`. Field kinds are `text`, `textarea`, `number`, `checkbox`, and `select`. IDs use lower-case letters, digits, or hyphens, start with a letter, and have up to 64 characters. Field IDs must be unique across all sections of a sheet type.

Custom layouts apply to the main sheet. Independent Skill sheets keep their standard layout. Sharing a JSON pack shares the layout and definitions. Use sheet or library backups to move filled-in field values.
