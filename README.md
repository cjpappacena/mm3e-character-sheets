# MM3e Character Sheets

An unofficial add-on for Foundry Virtual Tabletop that provides character and item sheets for the [MM3e game system maintained by Zakarik](https://github.com/Zakarik/foundry-mm3). The game system is required. MM3e Extensions is optional.

## Installation

Version **1.0.0** targets Foundry VTT **13.351** and MM3e system **1.40.8**. Back up your world before installing or updating modules.

1. Download the `mm3e-character-sheets-1.0.0.zip` release asset and extract it into your Foundry user-data `Data/modules` directory. The manifest must be at `Data/modules/mm3e-character-sheets/module.json`.
2. Restart or reload the world and enable **MM3e Character Sheets** in Manage Modules.
3. Open an Actor or Item and use the sheet configuration control in its title bar to select the corresponding MM3e sheet. You can also set a default sheet for that document type. The original system sheets remain available.

There are sheets for Characters, Vehicles, Headquarters, Advantages, Equipment, Modifiers and Powers. Owned Item sheets inherit the Actor's color and theme; override them on the unlocked Item sheet if desired.

## Everyday use

- The Character sheet's Main tab shows abilities, Actions, defenses, skills, movement and combat maneuvers. Actions and checks can be rolled directly. The Power tab opens or uses owned powers; Info shows power points, warnings and character details.
- Unlock to edit. Most ordinary fields save as they change. **Save & Lock** also saves an active rich-text editor and locks editing. Rich-text editors have their own disk save control. Action and grouping dialogs have explicit save/cancel controls.
- Red Actions, skills and defenses indicate a power-level limit may be exceeded; they remain usable. A red defense belongs to an over-limit pair. Info lists the relevant warnings.
- Character Actions calculate attack bonuses from Fighting or Dexterity, the applicable Attack advantage, an assigned combat specialty, a linked power's Accurate/Inaccurate modifiers, and any Action modifier. Choose range explicitly if necessary. Unarmed is available automatically; imported or manually added Throw and Grab Actions are preserved.
- Unlock the sheet to add or edit Actions. The standalone editor supports Damage, Affliction, Linked Damage + Affliction and Other using the system's resistance choices. Linked Actions store their two ranks in the Action; review those ranks after editing the underlying powers. Existing Action Notes are retained. Notes on newly imported or generated Actions start blank.
- Unlock a Power sheet and expand an Extra or Flaw to edit that applied modifier. Its separate Modifier window displays details and points back to the Power for editing. Standalone Modifier Items have their own editable sheet.

## Powers and imports

**Power Grouping** organizes powers as a Power Set, Linked Power, Array or Dynamic Array. Edit Grouping to adjust membership and type; Dynamic Arrays have an allocation control for active ranks. Review costs and active effects after importing or reorganizing a complex build.

A GM can choose **Import to New Actor** or **Import to Current Actor** on a Character's Info tab and select a Hero Lab XML export or portfolio. Review the preview, warnings, additions and replacements before confirming. Import to Current Actor targets a world Actor: open it from the Actors directory, rather than an unlinked scene token. Imports create Actors with GM-only access until ownership is configured. Inspect imported powers, Actions, active effects and power-point totals before play; unsupported or ambiguous mappings are flagged for review.

## System behavior and known limitations

Character Sheets uses the base MM3e system's roll workflow. In system 1.40.8, a targeted automatic **Linked Damage + Affliction** Action without an attack roll can use incorrect resistance DCs. Check the DCs and resolve manually when needed. For Area Damage, the initial card offers both Dodge and Toughness; roll Dodge first and use the resistance control on its result. Optional MM3e Extensions supplies corrections and additional resistance workflows.

Existing Actions may retain HTML tags in their saved Notes from older imports; edit those Notes to remove them. The sheet does not automatically overwrite a player's existing notes. A combat specialty set to zero loses its Action link and must be reassigned after restoring its ranks.

## Feedback and testing

For a quick standalone check, enable MM3e Character Sheets with Extensions disabled in a test world. Select the sheet on a test character, edit a skill, click **Save & Lock**, and reopen the sheet to check that the edit persisted. Roll an Action from the Main tab and compare its displayed attack bonus with the modifier in chat.

Report bugs in the repository’s **Issues** tab. Include the Foundry, system, and module versions, other enabled modules, and the steps someone can follow to reproduce the problem. Describe what you expected and what happened. If your report includes a screenshot or error message, remove private world or player details first.

## Credits and license

Green Ronin Publishing publishes *Mutants & Masterminds*. Zakarik maintains the Foundry game system that this add-on requires. MM3e Character Sheets is an independent fan project, developed separately from Zakarik, the MM3e system team, Green Ronin Publishing, and Foundry Gaming.

The [MIT License](LICENSE) covers the module contributors’ original code and documentation. Third-party content and trademarks remain subject to their respective owners’ rights.
