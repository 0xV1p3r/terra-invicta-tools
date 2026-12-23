# Changelog

## [Unreleased]

### Added

- **Research planner**: a Plan page next to the tech tree and the solar system map. Create a campaign for a scenario and faction, mark what you have researched (right-click a card, or use the details panel) and pick goals. The plan panel lists the missing research in an order you can research it, what to research next, the research points still needed and the "any of" requirements it chose (you can switch them). The page shows either the path to your goals on its own or the full tree with the campaign's progress: completed research, research you can start now, plan step numbers and goals. The full tree can hide or dim completed research. The tech tree page keeps its own scenario and faction and shows no campaign.
- **Route choices explained**: for every "any of" requirement, the plan shows Auto's estimate for each option next to what switching would change in the whole plan. Auto compares the points left to pay, counts shared research once and doesn't look ahead to later goals. "Research next" says how many steps each item unblocks.
- **Import from a save**: start a campaign from a Terra Invicta save. The import marks the research you have completed, counts research points already put in and uses the campaign's research speed for costs. Saves are only read, never changed.
- **Update from a save**: preview what a newer save changes before you apply it, link a save to a campaign you marked by hand, or choose another file. An update replaces completed research, including manual changes, and keeps goals, route choices and the name. The app asks before a rollback or a likely switch of playthrough. You can undo the last update, also after a restart.
- **Projects not unlocked yet**: in an imported campaign, projects whose prerequisites are met but that the game has not unlocked stay out of "Research next". The plan says whether one awaits discovery or missed its last roll, but only where the game would show it to you.
- **Goals from the wiki**: add a tech or project to a campaign's goals from its wiki page, view the plan and go back. A campaign you create on the way becomes active at once, even if you then cancel adding the goal.
- **Equipment page**: compare two to four ship parts, weapons or hab modules side by side, with or without a campaign. In a campaign, see how much research each item adds to the plan, choose its route and add it as a goal, for a drive together with a power plant that fits. The campaign you choose there becomes the active one. Missile damage is a reference at full delta-v, not the damage of a hit.
- **[Player guide](https://github.com/0xV1p3r/terra-invicta-tools/blob/main/docs/PLAYER_GUIDE.md)**: planning, save updates and undo, and the limits of the numbers.

### Fixed

- Wiki stats of ship equipment:
  - Required power was missing for many drives. Pulse drives now show 0, although the game files list a demand: the app takes them to power themselves, which hasn't been confirmed in the running game.
  - Armor resistances now show the damage taken off: a listed 0.75 reads as 25%, not 75%. This follows our reading of the game's rules and hasn't been checked against its armor tooltip.
  - Magnetic guns now show damage, worked out at muzzle velocity against a target at rest.

## [0.1.0] - 2026-11-16

The first release. Terra Invicta Tools reads the data of your installed copy of Terra Invicta and shows:

- **Research tree**: every tech and engineering project with its prerequisites, filters by category, scenario, faction and property, search, a minimap and a zoomed-out overview.
- **Wiki**: game entities with their stats and descriptions, spoilers hidden unless you turn them on.
- **Solar system map**.

All 14 game languages are supported.

### Installing

- **Windows**: run `Terra Invicta Tools_0.1.0_x64-setup.exe`. The installer is not code-signed, so Windows SmartScreen may warn about an unknown publisher: choose _More info_ → _Run anyway_. If the Microsoft Edge WebView2 runtime is missing (older Windows 10), the installer downloads it.
- **Debian, Ubuntu**: `sudo apt install ./terra-invicta-tools_0.1.0_amd64.deb`
- **Other Linux distributions**: make `terra-invicta-tools_0.1.0_amd64.AppImage` executable and run it. AppImages need FUSE 2 (`libfuse2`, or `libfuse2t64` on Ubuntu 24.04 and later).

`SHA256SUMS` lists the checksums of the downloads.

### First run

The app finds Terra Invicta in your Steam libraries (or asks for its folder) and extracts the game data, which takes a few minutes. The data takes about 120 MB; the optional large artwork adds about 1.5 GB. Nothing is sent anywhere: the app works offline.

When the game updates, the app offers to extract the new build.

### Updates

At startup the app asks GitHub whether a newer version exists and, if so, offers to install it and restart. Downloads are checked against the release signing key before they are installed. Updating a `.deb` install asks for your administrator password. You can turn the check off, or check by hand, in Settings → Updates.

### Known limitations

- Mods are not read.
- No macOS build.
