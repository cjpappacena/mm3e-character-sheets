# MM3e Character Sheets

An unofficial add-on for Foundry Virtual Tabletop that provides character and item sheets for the [MM3e game system maintained by Zakarik](https://github.com/Zakarik/foundry-mm3).

## Installation

Version **1.2.1** supports Foundry VTT 13 and 14 with Zakarik's MM3e system **1.40.8**. No other module is required. Back up your world before updating.

1. Download [mm3e-character-sheets-1.2.1.zip](https://github.com/cjpappacena/mm3e-character-sheets/releases/download/v1.2.1/mm3e-character-sheets-1.2.1.zip) and extract it into your Foundry user-data `Data/modules` directory. The manifest should be at `Data/modules/mm3e-character-sheets/module.json`.
2. Return to Setup, relaunch the world and enable **MM3e Character Sheets** in Manage Modules.
3. Open an Actor or Item and use the sheet configuration control in its title bar to select the corresponding MM3e sheet. You can also set it to be the default sheet for that document type. (The original system sheets remain available.)

There are Actor Sheets for Characters, Vehicles, and Headquarters, and Item sheets for Advantages, Equipment, Powers, and Modifiers. Owned Item Sheets inherit the Actor's color and theme; override them on the unlocked Item sheet if desired.

## Changes in 1.2.1

- Fixes the **Configure Animation** button in the saved Action editor. With MM3e Automations & Animations enabled, clicking the button now opens the animation picker on Foundry VTT 13 and 14.

## Changes in 1.2

- Adds optional integration with **MM3e Automations & Animations 1.0**. When enabled, the Action editor offers additional resistance and linked effect options.
- To assign an animation or Script macro, unlock the sheet and choose **Edit** on a saved Action, then **Configure Animation**. Save new Actions or changes to their power links before configuring an animation.
- For built-in Unarmed and Throw, use **Configure Animation** in the Actions list. Opening it for the first time creates the Action without rolling. Animation changes save separately from Action edits.

## Design 

I wanted to design a character sheet that looked more like how characters are presented in written Mutants and Masterminds materials. I also wanted the sheet to be more information-dense, so that a relatively compact window would still let a user see all of the relevant information on the page. All sheets have a Lock button on the upper right - unlock to edit, and lock to save.

The Character Sheet has four pages:

- The *Main Page* shows Abilities, Defenses, Actions, Movement, Skills, and Combat Maneuvers. Most of these provide "click to roll" functionality. Actions can be configured directly or can be generated from Powers via the "Generate Action" button.
- The *Advantages and Equipment Page* shows, well, advantages and equipment. If the Equipment is a Vehicle or HQ then it contains links to the relevant Actor sheet as well as the Equipment sheet.
- The *Powers Page* lets you create and organize powers. It also uses something called a "Power Grouping" which can be configured to be an Array, a Dynamic Array, a Linked Power, or just a set of powers that go together. (Like if you have an "alien physiology" power which has enhanced abilities, traits, sense, etc.) Since removable items often have multiple powers, it is possible to apply the Removable or Easily Removable flaw to the entire Power Group instead of needing to add it to each individual power. This also helps make sure that rounding works as intended.
- The *Info Page* has artwork, biographical details, Complications, shows PP breakdown, and alerts on any combinations that break PL limits. This is also where you can select the color theme for the sheet, configure the character as a Hero, Villain, or Minion, and import a character from Hero Lab.

Vehicle and Headquarters Sheets are pretty self-explanatory. Note that for Vehicles, any movement has to be bought as a Power. 

For Item Sheets, Advantages has a toggle button for "grants Equipment points" (when unlocked) for compatibility with the base sheet. Equipment just provides a box to describe the game effects, you need to configure any Action associated with Equipment manually. Power Sheets let you select the base power (e.g. Affliction, Damage) and auto-populates the type, range, action, and duration for the power. You can add Modifiers directly or drag Modifier Sheets to the Power Sheet while unlocked.

Modifier Sheets let you set the cost of the modifier and also if the modifier itself is ranked - for example, the Area Extra can be ranked to increase the size of the area effect.

## Hero Lab Imports

The Character Sheet supports a Hero Lab importer that functions separately from the importer that comes with the base game system. It does a better job parsing the XML for a character and is aware of things like Power Groupings when organizing imported powers. Complicated builds and/or nested Power Groupings may not work correctly, so always review imported characters before use. The included importer is also able to read in a Hero Lab .por file directly, so you don't need to export a character to XML in order to load it into the game. You can load the character into the existing sheet or load it into a different sheet. The importer tells you a lot about the imported build and lets you know if there are obvious PP discrepancies or things that need a closer look.

## Known Issues

Character Sheets uses the base MM3e system's roll workflow. In system 1.40.8, a targeted automatic **Linked Damage + Affliction** Action without an attack roll can use incorrect resistance DCs. Check the DCs and resolve manually when needed. For Area Damage, the initial card offers both Dodge and Toughness; roll Dodge first and use the resistance control on its result. 

Existing Actions may retain HTML tags in their saved Notes from older imports; edit those Notes to remove them. The sheet does not automatically overwrite a player's existing notes. A combat specialty set to zero loses its Action link and must be reassigned after restoring its ranks.

## Feedback 

Report bugs in the repository’s **Issues** tab. Include the Foundry, system, and module versions, other enabled modules, and the steps someone can follow to reproduce the problem. Describe what you expected and what happened. If your report includes a screenshot or error message, remove private world or player details first.

## Credits and License

Green Ronin Publishing publishes *Mutants & Masterminds*. Zakarik maintains the [Foundry game system](https://github.com/Zakarik/foundry-mm3) that this add-on requires. **MM3e Character Sheets** is an independent fan project, developed separately from Zakarik, the MM3e system team, Green Ronin Publishing, and Foundry Gaming.

I designed the sheet’s features and used OpenAI Codex to generate much of the module code and help with debugging, documentation, and automated testing. I tested earlier versions of the sheet in Foundry as both GM and player. I maintain the module and welcome bug reports through GitHub Issues.

The [MIT License](LICENSE) covers the module contributors’ original code and documentation. Third-party content and trademarks remain subject to their respective owners’ rights.