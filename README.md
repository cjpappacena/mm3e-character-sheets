# MM3e Extensions

MM3e Extensions provides additional gameplay features for the [MM3e Game System maintained by Zakarik](https://github.com/Zakarik/foundry-mm3). The features fall into three main categories:
### Additional Rules Implementation and Automation
  - Prompting for Hero Point use in combat
  - Critical Hit resolution
  - Minion rules
  - Automated Healing and Weaken effects
  - Opposed checks, ongoing effects, and range penalties
  - Custom power effects for failed resistance checks
  - Automated placement, targeting, and resolution of Area effect powers, including ones with the Selective extra.
### Attaching Animations to Powers
  - Allows configuration of animated effects via Sequencer which are attached to powers and play when they are used.
  - Allows attachment of macros to powers for fully customizable power effects.
  - Provides an API for resolving game effects via macros.
### Integration with Token Action HUD and Visual Active Effects
  - Integrates rules automation and animation to powers selected via Token Action HUD when that module is active.
  - Condition assignment an removal are compatible with Visual Active Effects.

Several of these options are configurable under the Game Settings Menu:
 - Toggle whether the system will automatically prompt to spend a hero point on a failed check.
 - Toggle whether villains can earn and use hero points.
 - Toggle whether to prompt for resistance checks for ongoing Afflication effects at the end of a character's turn.
 - Toggle whether cloud area effects should persist for an additional round.
 - Add a delay between dice rolling via Dice So Nice and messages displaying to the chat.

## Gameplay

MM3e Extensions expands the automated resolution of rules in several ways:

* *Expanded Actions:* Actors can configure linked power effects, alternate resistances, and custom effects on failure. Linked attacks resolve with single roll.
* *Power Automations:* Healing automatically rolls and applies recovery, Weaken (on ability scores) automatically reduces scores and restores one point per round. 
* *Ranged Attacks:* Applies penalties for medium and long range attacks and allows for configurable distances.
* *Hero Points:* Prompts for rerolls of failed checks for actors who have Hero Points. Optionally allows Villains to have and use Hero Points.
* *Minion Rules:* Actors with the Minion tag cannot score cricital hits and receive the maximum effect on a failed resistance check. When attacking a Minion, players are given the option to make a routine check or to roll.
* *Critical Hits:* Prompts to add five ranks to the effect or to select an additional or alternate effect for GM resoltion.
* *Area Effects:* Enables a placeable template when selected, automatically selects targets in the area, allows the player to select targets in the area when the power has the Selective extra, and allows for a Dodge roll for half effect.

An Actor can be configured as a Villain or Minion in the Options page of the character sheet.

These gameplay features should all work whether the power is clicked directly from the character sheet, from the Attack section of the default character sheet, from the Action section of the [alternate MM3e character sheet](https://github.com/cjpappacena/mm3e-character-sheets), or from **Token Action HUD**.

## Module Integration
MM3e Extensions improves the performance of certain modules within the game world:

- If **Token Action HUD for Mutants and Masterminds 3E** is active in the game world, then MM3e Extensions will launch all supported actions and power toggles from the HUD, integrating the above gameplay features into the basic HUD functionality and playing power animations if available (see below).

- If **Visual Active Effects** is installed, then any active conditions will toggle on and off when they are applied or removed.



## Animations and Power Macros
With the **Sequencer** module installed, MM3e Extensions allows a player to configure power animations that play whenever the power is used.

A basic attack power animation has three (optional) components:
* *Cast:* an animation which stretches from the actor to the selected target or area when the power is activated.
* *Area:* an animation for area powers which plays after the cast.
* *Effect:* an animation which plays on each target of the attack that it hits.

Players can tweak the time that each animation in the sequence plays, the time between stages, and whether the Area or Effect animations should persist. Players can also configure animations for personal powers (like force fields) or travel powers (like teleport).

In addition to configuring animations as above, a player can attach an animation macro to a power to play upon activation. Simply select the macro from the pulldown menu after clicking "Animation" on the power sheet to see available animations. Available macros must be stored in the "MM3e Power Animations" folder in the Macros tab.

MM3e Extensions provides an API for accessing functions that resolve game effects such as targeting, rolling attacks, and resolving resistance checks. See [API-README.md](API-README.md) for details on the API and how to use it for power animations. Configured powers can be saved as macros and can serve as an illustration of how to write custom macros for more complex power animations.

## Installation and first use

Version **1.0.0** requires **Foundry VTT 13.351** and **Zakarik’s MM3e system 1.40.8**. Extensions checks these versions at startup. [Game system repository](https://github.com/Zakarik/foundry-mm3)

1. Extract the module ZIP into Foundry’s user data directory. Confirm that the manifest is located in `Data/modules/mm3e-extensions/module.json`.
2. Launch the world from Setup and enable **MM3e Extensions** under **Manage Modules**. If upgrading a running world, return to Setup, relaunch, and reconnect the clients.
3. Open **Advanced Actions** in the character sheet header to configure an existing Action. For Healing, Weaken, or an opposed check, open the actor’s power and choose **Power Resolution**.
4. Under **Configure Settings → MM3e Extensions**, the GM can enable Hero Point prompts, allow villains to spend Hero Points, and choose the Affliction recovery and Cloud options. Mark villains on the character’s **Options** tab.

## Credits and license

Green Ronin Publishing publishes *Mutants & Masterminds*. Zakarik maintains the Foundry game system. MM3e Extensions is an independent project developed separately from Zakarik, the MM3e system team, Green Ronin Publishing, and Foundry Gaming.

I designed the module’s features and used OpenAI Codex to generate much of the module code and help with debugging, documentation, and automated testing. I also tested the module in Foundry as both GM and player. I maintain the module and welcome bug reports through GitHub Issues.

The MIT License covers the contributors’ original code and documentation. Third-party content and trademarks remain subject to their owners’ rights. [MIT License](LICENSE)
