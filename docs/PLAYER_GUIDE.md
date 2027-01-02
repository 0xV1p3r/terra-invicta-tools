# Player guide

How to plan research with Terra Invicta Tools, and what the numbers can and can't tell you.

- [Campaigns and browsing](#campaigns-and-browsing)
- [Import a save](#import-a-save)
- [Update a campaign](#update-a-campaign)
- [Undo an update](#undo-an-update)
- [How Auto picks a route](#how-auto-picks-a-route)
- [Projects the game has not unlocked](#projects-the-game-has-not-unlocked)
- [Add goals from the wiki](#add-goals-from-the-wiki)
- [Compare equipment](#compare-equipment)
- [Privacy and files](#privacy-and-files)

## Campaigns and browsing

A **campaign** is the app's record of one playthrough: its scenario and faction, completed research, goals and route choices. The Plan page works on the active campaign. The scenario and faction are fixed once you create it.

The tech tree and wiki need no campaign. Their scenario and faction selection is separate, so browsing another faction there doesn't change your plan.

To start, open the Plan page and choose one of these:

- **New campaign**: mark completed research yourself, by right-clicking a card in the full tree or in the details panel.
- **Import from save…**: fill in your progress from a game save.

Creating or importing a campaign makes it the active one. Switch back in the campaign menu in the toolbar.

## Import a save

The import reads completed research, points already put in, the campaign's research speed and which projects are unlocked. The save itself is never changed.

Check any warning shown with the plan. Costs and prerequisites may differ from your game if the campaign used mods or the save comes from another game version than the extracted data.

## Update a campaign

1. Save in the game.
2. Choose **Update from save** to read the linked file again. To use another file, open the campaign menu and choose **Choose another save…**, or **Link save…** for a campaign you marked by hand. The app lists recent saves, and **Browse…** opens any file.
3. Check the preview. Nothing changes until you apply it.

| Replaced | Kept |
| --- | --- |
| Completed research, including what you marked or un-marked by hand | Name |
| Points put in and research speed | Goals and their order |
| Unlocked projects and discovery information | Route choices |
| The linked save | |

Before you apply:

- **Same scenario and faction doesn't mean same playthrough.** The app refuses a save of another scenario or faction. It warns about a different playthrough only if both saves record when the campaign started.
- **Take warnings about older dates or missing completions seriously.** Applying such a save rolls your progress back, so you have to confirm it.
- **Manual changes are lost.** The preview labels them. For campaigns imported by an older version of the app it can't tell them apart, and says so.

If you edit the campaign while a preview is open, the preview expires and you have to make it again.

## Undo an update

Choose **Undo last save update…** in the campaign menu. It previews and then restores the research and save link from before the update. Later changes to goals, route choices and the name stay.

- There is one undo step, and each update replaces it. Linking another file with identical research counts as an update.
- Research you marked by hand after the update is lost. The preview shows it.
- An undo can't be undone. You can update from the save again if the game has not overwritten it.

The undo step is stored with the campaign, so it survives a restart.

## How Auto picks a route

Some research needs any one of several requirements. Under **Choices** on the Plan page, Auto picks one for you, and you can pick another. Select **Auto** again to go back.

Each option shows two numbers:

- **Estimate** is what Auto compares: the points the option adds to the goals and choices settled before it. Research they share is counted once.
- **Whole plan** is how much the plan's total changes if you switch. The app plans everything again with that option, so other Auto choices may change too.

Auto works through goals in order and doesn't look ahead. A later goal can make another option cheaper overall. If switching one choice would lower the total, the app says so. It doesn't try every combination of choices, so the plan isn't guaranteed to be the cheapest. Changing the order of goals can change the route.

Costs are the points left, after the campaign's research speed and saved points. Without a save, they are full costs at normal speed. All factions pay for global techs. Only you pay for your projects.

**Research next** ranks steps by how many later steps they unblock. It doesn't judge how useful they are in your situation.

## Projects the game has not unlocked

Completing the prerequisites doesn't always unlock a project. The game also rolls for it. In an imported campaign, a project the save has not unlocked stays in the plan but is left out of **Research next**.

| Label | Meaning |
| --- | --- |
| Awaiting discovery | The roll succeeded. The game unlocks the project by chance, at no set date. |
| Previous roll missed | The last roll failed. The game can roll again. |
| Unlock unknown | The save doesn't say, or the app doesn't tell you. |

A save holds more than the game shows you. The app gives a reason only if the campaign option to show the status of triggered and missed projects is on. The game has it off by default. Alien research, projects tied to a milestone or objective, and anything that builds on those can also read "Unlock unknown", because the game may be hiding them.

No label predicts a date or rules a project out. Update from a newer save once the game offers the project.

Without a save, the app can't know what is unlocked. Check in the game before you rely on a project.

## Add goals from the wiki

Open a tech or project in the wiki. **Research plan** names the active campaign and says where the research stands in that campaign's scenario and faction, even if the wiki shows another.

- **Add goal** adds it to the end of the active campaign's goals.
- **Other campaign…**, or **Add to a campaign…** if none is active, lets you choose where it goes. The chosen campaign becomes active once the goal is added. If you cancel, nothing changes.
- **View plan** opens the Plan page. **Back to wiki** returns to where you were.

**New campaign… is the exception to cancelling.** The campaign is saved and becomes active as soon as you create it. If you then cancel adding the goal, the new campaign stays active, without the goal. Switch back or delete it in the campaign menu.

A goal for repeatable research covers its first completion only. Research that can't be reached in the campaign can't be added.

## Compare equipment

The Equipment page has a table for each kind of ship part and weapon, and for hab modules. Tick two to four items of one kind to pin them, then choose **Compare** to see them side by side. Pins stay while you filter, open the wiki or plan, or change the scope. An item that the new scope doesn't have stays pinned and says so.

### With or without a campaign

| | Shows |
| --- | --- |
| Without a campaign | Stats and the project that unlocks each item, for the scenario and faction you select |
| In a campaign | The same for the campaign's scenario and faction, plus where the research stands and what it would add to the plan |

Choose the campaign, or **Without a campaign**, in the toolbar. A campaign you choose there becomes the active one, so the Plan page switches to it too.

**Additional RP** is what the current plan would grow by if you added that item as the last goal. Steps already in the plan are not counted again. Don't add up the figures of two items, because they can share research.

**Plan…** previews the new steps, points and route choices. Goals and choices are saved together when you add them, not before. Without a campaign on the page, the dialog asks for one first. Choosing or creating it there makes it active at once, even if you then cancel.

- For each new requirement with several options, pick one or select **Auto**. You can't add the goal before that.
- A choice the campaign has made already stays unless you pick another option. To leave it to Auto again, use **Choices** on the Plan page.
- If the spoiler setting hides one of the options, Auto decides and the dialog doesn't ask.
- **View plan** opens the Plan page. **Back to equipment** or **Back to comparison** returns to where you were.

Research is only part of what you need. The game decides when a project is offered, and building also takes resources and a suitable design or site. A drive may also need a power plant. The preview lists plants that fit, and you can tick one to plan it together with the drive.

### Read the numbers

Green marks the better value of a single stat. It doesn't mean the item is better for your ship. **Unknown** means the data is missing, **n/a** means the stat doesn't apply, and 0 is a known zero. Items without a value sort last.

Most stats come straight from the game files. Some are worked out from the game's rules and need care:

- **Missile damage** is a reference for comparing missiles, not the damage of a hit. It adds the warhead to the impact energy at full delta-v against a target at rest. Penetrator and fragmentation warheads count all of the impact energy, explosive ones a tenth, nuclear and antimatter ones none. Real impact speeds vary. These shares have not been rechecked against the game. The wiki lists the warhead damage alone.
- **Gun, magnetic gun and plasma damage** is the energy at muzzle velocity against a target at rest.
- **Laser and particle weapon damage** is the energy leaving the weapon. The effect at range also depends on the beam.
- **Armor resistances** show the damage taken off. The game files list 0.75, which the app reads as 25%. This has not been checked against the game's armor tooltip.
- **Points to halve X-ray or baryonic damage**: fewer is better.
- **Required power** is worked out by the app from thrust, exhaust velocity and efficiency. It counts chemical, pulse and nuclear salt water drives as 0, taking them to power themselves. For pulse drives the game files list a demand instead, which the app ignores. The 0 has not been confirmed in the running game, so check a pulse drive in the ship designer before you rely on it.
- **Drive mass** of 0 means the drive adds no mass of its own. Its power plant still does.
- **Drive stats** depend on the number of thrusters. The table starts at the fewest each drive can have. Choose a number to see every drive at the same count.
- **Hab modules** show base values. Solar output and mass can depend on the site, and research bonuses of several modules may add up to less than their sum.

If the game data doesn't say clearly what unlocks an item, it reads **Unlock unknown** and can't be planned from this page. **Unlock hidden** means the spoiler setting hides what unlocks it.

## Privacy and files

Saves are read on your computer and not uploaded. The app goes online only to check GitHub for a new version, and to download it if you accept. You can turn the check off in Settings → Updates.

Campaigns are stored as files in:

- Linux: `~/.local/share/com.terra-invicta-tools.desktop/campaigns`
- Windows: `%APPDATA%\com.terra-invicta-tools.desktop\campaigns`

A campaign file holds no copy of the save, but it does hold the save's full path, which can include your user name. It also holds the save's lists of pending and missed projects, including ones the app doesn't tell you about. Keep that in mind before you share one.

Deleting a campaign can't be undone. It doesn't touch your saves.
