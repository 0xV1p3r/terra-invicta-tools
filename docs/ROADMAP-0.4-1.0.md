# Campaign companion to v1.0

Proposed delivery plan for v0.4, v0.5, v0.6 and v1.0. It continues the [v0.2 and v0.3 roadmap](ROADMAP.md) and starts from its [handoff](ROADMAP.md#handoff-to-v04). Each numbered item is one reviewable change, or a short series where it says so. Version numbers describe proposed scope, with no release dates implied.

| Release | Player outcome | Release gate |
| --- | --- | --- |
| [v0.4](#v04--campaign-companion) | See how a campaign develops and what to expect next | Three imports of one playthrough give a correct timeline and a labelled research estimate. An older save starts a branch without damaging the first line. |
| [v0.5](#v05--solar-expansion) | Decide where to expand and why | Compare sites that complement each other, shortlist one and see what it costs and needs. No travel figure appears without a validated model. |
| [v0.6](#v06--ship-designer) | Design a ship that can be built and plan its research | Every total shown matches the in-game designer for the reference designs, within the stated tolerance. |
| [v1.0](#v10--dependable-on-every-supported-system) | Rely on the app across game updates, app updates and systems | Upgrades from every released version keep all campaigns. Every supported package passes the same checklist. |

**Contents**

- [How to read this plan](#how-to-read-this-plan)
- [Delivery order](#delivery-order) and [first work packages](#first-work-packages)
- [Rules for every release](#rules-for-every-release)
- [Evidence register](#evidence-register)
- Releases: [v0.4](#v04--campaign-companion) · [v0.5](#v05--solar-expansion) · [v0.6](#v06--ship-designer) · [v1.0](#v10--dependable-on-every-supported-system)
- [Scope decisions](#scope-decisions)
- [Unfinished verification](#unfinished-verification)
- [Coverage](#coverage)

## How to read this plan

**Commitments** are the [rules for every release](#rules-for-every-release) and the release gates. They hold whatever else changes. **Recommendations** are everything else: order, storage layout, limits and defaults. Change them when the work shows a better way, and record why in the pull request. Numbers in the gates (limits, tolerances, sample counts, waiting periods) are proposals too. Settle each one before the check it decides, not after seeing the result.

Items marked **Needs E*n*** depend on game behavior nobody has verified. Each entry in the [evidence register](#evidence-register) says what would settle it and what to ship if nothing does.

What the repository establishes today:

| Area | Verified or implemented | Not established |
| --- | --- | --- |
| Research | Completions, slots, points, unlock lists and costs ([save notes](research/save-files.md)). Normalized state and difference ([snapshot.rs](../crates/ti-data/src/snapshot.rs)) | Income formula, what happens to excess points, completion dates |
| Resources | Names of the resource types ([game semantics](research/game-semantics.md#6-template-json-parsing-and-cross-references)) | Where a save keeps stocks, income and spending |
| Space | Bodies, orbits, hab sites and unprospected mining output ([space.rs](../crates/ti-data/src/space.rs)) | Saved survey results, habs, fleets, travel model |
| Equipment | Typed tables for 12 categories, unlocks, drive and plant match ([equipment notes](research/equipment-planning.md)) | Hulls, utility modules and heat sinks as typed tables. Waste heat, ship mass, delta-v and acceleration rules |

The save notes confirm that habs, ships and other domains have their own records. They don't document the fields. Treat any field name for those domains as unknown until E1 is done.

## Delivery order

1. Stop the tests from reading real saves ([package 1](#first-work-packages)), then release v0.2 and v0.3. The only released version is 0.1.0, and later work changes the same campaign files.
2. Build the observation store in **4.1 → 4.2** before anything that displays history. It is the one part of v0.4 that is expensive to change later.
3. Run evidence work ahead of the release that needs it. **E1** serves both v0.4 and v0.5. **E6** and **E7** take the longest and decide what v0.5 and v0.6 can claim.
4. Ship each release without its unproven parts. Resource flow, travel times and thermal sizing can each slip without holding back the rest.

| Lane | Can run in parallel | Coordinate on |
| --- | --- | --- |
| History | 4.1 → 4.2 → 4.3 → 4.5 | Campaign types in [dto.rs](../apps/tech-tree/src-tauri/src/dto.rs) and [campaigns.rs](../apps/tech-tree/src-tauri/src/campaigns.rs) |
| Player's own data | 4.7, 4.8, then 5.6 | The per-campaign folder defined in 4.1 |
| Static expansion data | 5.1, 5.2, 5.4 before any save support | Map state and commands |
| Evidence | E1–E8, no product code | One evidence note per domain under `docs/research/` |
| Ship catalog | 6.1 alongside v0.5 | Typed costs shared with 5.3 |
| Hardening | 10.1 (backup), 10.2 and 10.7 any time after v0.3 | Release workflow |

### First work packages

Each package ends at a point where the work can stop and still be useful.

| # | Package | Contents | Stop when |
| --- | --- | --- | --- |
| 1 | Isolate tests from real saves | Three tests fall back to the game's save folder under the home folder: `reads_local_saves` and `matches_the_research_notes` in [ti-save](../crates/ti-save/src/lib.rs), and `import_local_save` in [campaigns.rs](../apps/tech-tree/src-tauri/src/campaigns.rs), which ignores `TI_SAVE_DIR`. Remove the fallback. Cover the same behavior with synthetic saves, and run the real-save tests only when `TI_SAVE_DIR` is set. | With `TI_SAVE_DIR` unset, `cargo test --workspace` passes and opens no save outside its temporary folders. An unreadable decoy save in the default folder of a temporary home proves it. |
| 2 | Close v0.3 | Repeat the native checks from [2.6](ROADMAP.md#26-release-gate) on the release candidate ([results so far](#unfinished-verification)). Record results per platform. Release. | v0.3 is published, or a list of blocking defects exists |
| 3 | Observation store | 4.1 with synthetic saves. No UI. | Two imports, a restart, an undo and an older import give the expected files and parents |
| 4 | Save field inventory | E1: list record types and field names from the game's state classes, starting from the [save notes](research/save-files.md) | Each v0.4 and v0.5 field is marked found, absent or ambiguous |
| 5 | Read-only timeline | 4.2 and 4.3 | A player can see what each accepted import changed. This alone is a releasable v0.4 preview. |
| 6 | Site table | 5.1 and 5.2 from existing formulas | Sites sort by expected output and agree with the wiki |
| 7 | Reference ship designs | E7: agree on the capture sheet, record the first four designs | The mass of all four can be explained from the data, or the gap is written down |

Package 1 comes first, because every later check runs the test suite. Packages 3, 4 and 6 are independent of each other. Decide the scope of 4.6 and 5.5 after package 4, and the scope of 6.4 after package 7.

## Rules for every release

These are commitments.

### Data and provenance

1. **No guessed formulas.** A game rule needs one of these sources: the game code (class and member named), a numeric identity over all relevant records, or a documented comparison with the running game. Record it with the V / R / U marks used in the [equipment notes](research/equipment-planning.md). A value resting on U is not shown, sorted or added up.
2. **Every number says what it is.** Use one label set across the app:

   | Label | Meaning |
   | --- | --- |
   | Saved | Read from the save, with its game date |
   | Game data | From the extracted build |
   | Calculated | Worked out with a verified rule |
   | Estimate | Rests on an assumption, which is stated beside it |
   | Entered | Typed by the player |
   | Unknown | Missing, unreadable or unverified. Never shown as 0. |

3. **Unknown spreads.** A total with an unknown part is unknown, or reads "at least" where every part can only add.
4. **Stable keys only.** Store `template:dataName`, never dataset indexes or save-local IDs. Keep keys that no longer resolve.

### Visibility

A save holds more than the game shows. Every new view follows these rules:

- Read only the player's own faction by default. Show another faction's hab, fleet or resource only where the rule for what the game reveals is verified (E4). Otherwise leave it out and say that other factions are not shown.
- Send project evidence through [`discovery::tellable`](../apps/tech-tree/src-tauri/src/discovery.rs) and names through [`Backend::spoilers`](../apps/tech-tree/src-tauri/src/state.rs). Filter in Rust before counting, ranking or summarizing.
- Apply today's spoiler setting to old observations too. Hidden names must not leak through tooltips, chart labels, accessible names, exports or error text.
- The player's own notes and names are never filtered or changed.

### Saves, offline use and privacy

- Game saves are opened read-only. Tests compare the input's hash before and after.
- Everything works offline. The update check stays the only network use and can be turned off.
- Every feature works in a manual campaign, or says which part needs a save.
- Store no copy of a save. New files hold the save's file name and content hash. Only the existing save link holds a full path, because updating needs it.
- Collect no telemetry. Exports leave out paths, and list what they contain before writing.
- Real saves, extracted data and personal paths stay out of commits, fixtures and screenshots. Automated tests use synthetic saves in temporary directories.

### Storage and invalidation

- Write through a temporary file and rename, as [`CampaignStore::save`](../apps/tech-tree/src-tauri/src/campaigns.rs) does. Give each new file type a schema version from its first release.
- Never delete or overwrite a file the app can't read. Say which file it is and carry on without it.
- Send campaign edits through the [edit queue](../apps/tech-tree/src/lib/campaign-edits.ts). Drop answers for an earlier request.
- Derived values are never stored as facts. Recompute them when an input changes:

| Derived value | Recompute when this changes |
| --- | --- |
| Timeline summaries | Observation chain, build, language, spoiler setting |
| Rates and dates | The above, plus plan input |
| Site ranking | Build, scope, observation, needs, weights, filters |
| Ship results | Design, build, campaign progress |

## Evidence register

An evidence task produces a research note, not product code. It names the build, the method and the records checked, and gives each claim a V, R or U mark. Start with the notes and inventory in `docs/research/`, the extracted data and the game code. Test the resulting shapes with synthetic saves. Use real saves only when their owner offers them for that task, and only for what is still open. Without them, the claim keeps its mark and the last column applies. Copy no game text or code beyond short identifiers.

| ID | Question | What settles it | Blocks | If it stays open |
| --- | --- | --- | --- | --- |
| E1 | Which save records and fields hold resources, habs, sites, fleets, mining settings and the player's saved designs? What do the entries in `milestones` and `objectiveNames` mean? | The game's state classes, which the save format serializes. If real saves are offered, [inspect_saves.py](research/inspect_saves.py) extended to print names and types only. | 4.6, 5.5 | Those views stay manual |
| E2 | Does the save store income and spending, or only stocks? How does the game compute the shown income? | Compare stored fields with the game's resource bar in three saves, at different dates | Income and spending in 4.6 | Show stocks and net change between saves |
| E3 | What counts as a research contribution? Where do excess points go? Which projects are granted without research? | Game code for research progress and completion. The [save notes](research/save-files.md#research-fields-to-extract) already list each faction's points in a public slot (`factionContributions`), which the app doesn't read yet. | Precision of 4.5 | Keep the wide label "observed progress" and exclude completions with no known points |
| E4 | Which habs, fleets and sites does the game show the player, and at what detail? | Game code for intel checks, then five in-game cases, including a rival's hab the player can't see | Other factions in 5.5 | Show the player's own only |
| E5 | How does the game store a survey result, and does the actual output replace the expected range? | One site before and after prospecting, compared with the site panel | Actual output in 5.5 | Show the expected range for every site |
| E6 | How does the game compute transfers: delta-v, duration and windows, for ships and for module deliveries? | Game code, then at least 20 in-game transfers over five or more body pairs | 5.8 | Omit travel figures, see 5.8 |
| E7 | How do parts add up to ship mass, delta-v, acceleration, power and heat? | Game code, then at least 12 reference designs copied from the in-game designer | 6.4, 6.5 | Release only the stages that match |
| E8 | How do hab costs scale at a real site, and what does a launch from Earth cost? | Game code for module mass and boost cost. Six modules compared at three sites. | Site costs in 5.3 | Show base costs with their listed scaling factors |

For E6 and E7, set aside a quarter of the samples before fitting any code to the rest. The held-out samples decide whether the check passes. A comparison sheet holds inputs and results typed by hand, so tests can use it without game files.

## v0.4 — Campaign companion

A new **Campaign** page holds the overview, timeline and notes. Add it to the [page switch](../apps/tech-tree/src/lib/components/toolbar/PageSwitch.svelte). The Plan page stays the place to edit goals and routes.

**Main journey.** Open the campaign, see the state on the save's date, choose Update from save, apply the preview, and read what changed since last time. Then check the estimate for the first goal and leave a note.

### 4.1 Store accepted imports as observations

**Start in** [campaign storage](../apps/tech-tree/src-tauri/src/campaigns.rs), [save update](../apps/tech-tree/src-tauri/src/save_update.rs), [SaveResearch](../crates/ti-data/src/save.rs) and [snapshot.rs](../crates/ti-data/src/snapshot.rs).

An observation is the research state of one accepted import. It never changes after writing.

| Field | Reason |
| --- | --- |
| Schema version, ID, parent ID | Branches and later migrations |
| Full game date and time, import time | `SaveLink` keeps only the day. Two saves can share one. |
| Save file name, content hash, save version, playthrough start | Duplicates and compatibility, without a path |
| Loaded build ID, scenario, faction, modded flag | Whether two observations can be compared |
| `ResearchState` fields, slot numbers, and which completed projects the player's faction did not finish itself | `SaveResearch` merges one-time projects finished by others into the completed list, so the campaign file can't tell them apart. Record this at import, by comparing `finished_one_time_projects` with `finished_projects`. |

**Recommended layout.** Keep the campaign file as it is and add a folder `campaigns/<id>/` with one file per observation. The campaign holds a reference to its current observation, the head. Goals, route choices and hand edits stay in the campaign file. This keeps frequent edits small. The campaign list only reads `*.json` files, so a version without history ignores the folder.

- Write the observation first, then the campaign that refers to it. Delete in the opposite order. A crash between the two leaves an unreferenced file, never a broken campaign. Remove such leftovers only after the next successful import.
- If an older app version dropped the reference, find the head again by save date and research state. Ask if that is ambiguous.
- The save's global list of one-time projects doesn't say which faction finished them. Store "another faction", without a name, and don't read other factions' project lists to find out.
- For an existing campaign, create the first observation from its save link, and one from `previous` if that has a link. Use the completions recorded at import. If they were not recorded, start with the next import and say so. Who finished a one-time project is "not recorded" in these observations. Never guess it.
- Deleting a campaign deletes its folder. The confirmation says that history and notes go too.

**Done when** import, restart, update, undo and delete leave exactly the expected files. A failed write at each step leaves the campaign loadable. A campaign file from the previous release loads unchanged. Synthetic saves cover a one-time project finished by the player, by another faction and by nobody, and an observation where this is not recorded.

### 4.2 Handle duplicates, branches, undo and retention

**Depends on 4.1.** Keep the decision a pure function in `ti-data`, next to the difference code, and test it with a table.

| New save | Result |
| --- | --- |
| Same content hash, or same date and same research as the head | No new observation. Relinking the file still works. |
| Later, and nothing completed was lost | Child of the head |
| Earlier, same date but different, or missing completions | New branch, after the confirmation that exists today. Its parent is the latest ancestor that isn't later and whose completions the new save all has. Without one, it starts a separate line. |
| Another playthrough start | Existing warning. If applied, a separate line that no rate or summary connects to the old one. |
| Same content as an older observation | After confirmation, the head moves to that observation. Nothing is stored twice. |
| Undo the last update | The head moves back. The undone observation is removed if that update created it and nothing continues from it. As today, an undo can't be undone. |

The parent is the best match, not proof that one save was played from the other. The timeline says "continues from" and lets the player start a separate line instead.

**Retention.** Keep everything by default. Show the number of observations and their size. From 500 observations, offer to thin them to one per game month. Always keep the head, branch points and observations with notes. Let the player delete one observation or a whole branch, and connect its children to its parent. Measure the real size before settling on 500.

**Done when** the table's cases pass, along with a branch from a branch and deletion of a middle observation. Property tests show that every chain ends and that the head always exists.

### 4.3 Show the timeline

**Depends on 4.2.** **Start in** the [update dialog](../apps/tech-tree/src/lib/components/plan/SaveUpdateDialog.svelte), which already groups these changes, and `preview` in [save_update.rs](../apps/tech-tree/src-tauri/src/save_update.rs).

- List the current line by game date, newest first. Each entry shows completed research, newly available projects, slot changes and the import date. Put other branches behind a branch selector.
- Let the player compare any two observations. Label a comparison across branches or playthroughs as a comparison, not as progress.
- Extract the preview's visibility filtering into one shared function. The timeline and the preview must hide the same names.
- A manual campaign has no saves to list. Say so, offer Link save, and still show notes.
- For projects, separate "Completed by you" from "Completed by another faction" where the observation records it. Otherwise say "Completed". Techs are always "Completed", because all factions research them together.
- Mark milestones of the player's own making: first goal reached, plan completed, category finished. Show the game's campaign milestones only after E1 confirms what the saved entries mean, and only those the spoiler rules allow.

**Done when** the summaries of consecutive observations agree with the previews that created them, in all supported scenarios. Toggling spoilers changes old entries. Tests cover all three completion labels. A browser journey covers three imports, a branch and a comparison. 200 observations open in under a second on the reference machine from 10.3.

### 4.4 Build the overview

**Depends on 4.1.** **Start in** [campaign state](../apps/tech-tree/src/lib/campaign.svelte.ts), [plan results](../apps/tech-tree/src-tauri/src/plan.rs) and [save reader](../crates/ti-save/src/lib.rs).

- Head the page with campaign, scenario, faction, save date and age: "State on 2031-04-16, imported 3 days ago".
- Show the three public tech slots and up to three project slots, with points, cost, percentage and what each unblocks in the plan. Carry the slot number through `SaveProgress`, which drops it today. List paused projects separately.
- Read `researchWeights` so that a selected project with weight 0 reads "Not funded". The save notes list the weights as `[0..5]`, matching slots 0 to 5. Confirm that order in the game code first.
- Show newly available projects since the previous observation, linked to their details and to Add goal.
- Show the first goals with steps and points left, and the reason if one is blocked.
- In a manual campaign, show goals, progress and notes. Replace the slots with a short explanation and Link save.

**Done when** the page agrees with the Plan page for the same campaign. Test empty slots, disabled slots 4 and 5, paused projects, unknown keys, missing costs, an endgame tech and a manual campaign.

### 4.5 Research trends and conditional estimates

**Depends on 4.2.** Precision **needs E3**. Put the calculation in `ti-data` as a pure function over observations and costs.

1. **Progress in one slot.** If an item is active in both observations and was not completed in between, its rate is the difference in points divided by the days between them. This needs no cost data.
2. **Progress overall.** Add up points gained, using the cost of items completed in between. Keep global techs and faction projects apart. Global progress comes from all factions together.
3. **Estimate.** Remaining points divided by the observed rate, for each track.

| Condition | Behavior |
| --- | --- |
| Fewer than two compatible observations, or under 60 game days between first and last | No rate. Say what is missing. |
| Different line, playthrough, scenario, research speed, or a date that doesn't advance | Never combined |
| Different build or save version | Show the interval, but leave it out of the estimate if a cost it uses changed |
| A completed item with unknown cost, or completed by another faction | Leave the item out and lower the stated coverage |
| Zero progress | "No progress observed", never infinity or a date. If only the slowest interval is zero, the range has no latest date. |

Use the last 12 game months by default. With three or more usable intervals, show a range from the slowest to the fastest. With fewer, show one value marked as a single measurement. Always write the condition out: "At the pace of the last 7 months: about March to July 2033. Doesn't count waiting for unlocks." If the path contains a project that isn't unlocked, give only the research time. If a goal needs both tracks, show two figures and don't merge them.

Draw trends with a small chart component that has a table alternative. Reuse it in 5.7.

**Done when** hand-worked cases match exactly for a steady rate, a changing rate, a repeatable project, an excluded completion and a reset. No estimate appears in the refused cases. Changing goals or adding an observation updates it. A synthetic series with a known future shows how far the estimate is off when the pace changes. A backtest on a real campaign is optional, and its result would go in the player guide.

### 4.6 Resources, income and expenditure

**Needs E1, and E2 for income.** Release the first step that has evidence, and stop there if the next has none.

| Step | Shows | Requires |
| --- | --- | --- |
| A | Stock of each resource on the save's date | E1 |
| B | Net change per month between two observations, labelled "net change", not income | A and two compatible observations |
| C | Income and spending as the game lists them | E2: stored values match the resource bar |
| D | "Lasts until" for a resource that runs down | C. Otherwise use B with the conditions of 4.5 |

Read the fields in [ti-save](../crates/ti-save/src/lib.rs) as optional values: missing is unknown, not zero. Keep resources outside `ResearchState` so that existing comparisons don't change meaning. Net change hides purchases and trades between the two dates, so never split it into income and expenditure. Manual campaigns can enter stocks and monthly change, labelled "Entered", for use in 5.4.

**Done when** synthetic saves with the field shapes from E1 give the expected stocks, net change and "Lasts until". Negative stocks, missing fields, old saves and non-finite values are covered. Step C also needs the E2 comparison to match to the game's displayed precision. If E1 finds nothing usable, ship v0.4 with the manual entry only.

### 4.7 Notes and saved plans

**Start in** [campaigns.rs](../apps/tech-tree/src-tauri/src/campaigns.rs) and the [edit queue](../apps/tech-tree/src/lib/campaign-edits.ts). **Independent of history** once the folder from 4.1 exists. Two changes: notes first, then plans.

- **Notes.** Plain text, attached to the campaign, an observation, or an entity key. Show them in the overview, timeline and details panel. Never render them as HTML. Save on blur and after a pause in typing, and keep the text on screen if saving fails.
- **Saved plans.** A name with ordered goals and route choices. Save the current plan, duplicate, rename, compare and switch. Research progress is shared by all plans and never copied. Switching offers to save unsaved changes and goes through the edit queue as one edit.
- **Comparison.** Run [`CampaignPlan`](../apps/tech-tree/src-tauri/src/plan.rs) for each plan against the same progress. Show steps, tech and project points, and shared steps.
- Goals that no longer resolve stay in the plan and are marked, as in the current plan.

**Done when** notes and plans survive a restart, an import, an undo and a change of build. Switching A → B → A restores A exactly. Test quick switching, failed writes, long text, right-to-left text and markup typed as text.

### 4.8 Keep a shortlist

**Start in** [equipment state](../apps/tech-tree/src/lib/equipment-table.svelte.ts) and [pins](../apps/tech-tree/src/lib/components/equipment/PinTray.svelte).

Pins hold up to four items for a comparison and last for the session. A shortlist is a longer list that is kept, per campaign or for browsing without one. Store the key, a note and the date added. Let the player pin from the shortlist. Keep items that are out of scope or hidden, using a generic message. Design the stored form so 5.6 can add hab sites and 6.6 ship designs.

**Done when** the list survives a restart and a change of build, and never names a hidden item. This closes the persistent shortlists deferred in [3.5](ROADMAP.md#35-expand-after-validating-the-drive-workflow).

### 4.9 Notice a newer save

**Optional. Doesn't block v0.4.** **Start in** `recent_saves` in [save_update.rs](../apps/tech-tree/src-tauri/src/save_update.rs), which lists and checks saves on request. When the window gains focus, check the linked file and the save folder. If a compatible save changed, show "Newer save available" with a link to the existing preview. Never apply it automatically. Wait until size and time are stable, because the game writes the file in place. Name the file, since autosaves rotate. A setting turns this off. Continuous watching stays out until this proves too little.

**Done when** a half-written file, another campaign's autosave and a deleted folder produce no error message and no false notice. A finished newer save gives exactly one notice, the setting turns it off, and the campaign file stays unchanged until the player applies the preview.

### 4.10 Release gate

- The browser journey covers import A, update to B, branch from A, estimate, note, saved plan and restart. Extend the [scripted scenario](../apps/tech-tree/e2e/scenario/scenario.ts) with a third save.
- Rust tests cover upgrades from the campaign file shapes of v0.2 and v0.3, written by hand without personal data. Version 0.1.0 had no campaigns. Include failure at each write.
- The packaged app imports, updates, restarts and undoes with disposable folders. Input files are unchanged.
- The player guide explains branches, retention, what an estimate assumes, and what the campaign folder contains.

**Ship when** 4.1–4.5 and 4.7 pass. 4.6 ships at whatever step has evidence. 4.8 and 4.9 can follow in a minor release.

## v0.5 — Solar expansion

Two independent halves. The site comparison uses data and formulas that already exist. The campaign overlay needs new save evidence. Start with the first.

**Main journey.** Open the map, switch to the site list, enter what the campaign is short of, compare the three best candidates, check the cost and what research is missing, and add one to the shortlist.

### 5.1 Return hab sites as typed data

**Start in** [space.rs](../crates/ti-data/src/space.rs), [`get_solar_system`](../apps/tech-tree/src-tauri/src/commands.rs) and the [wiki's space stats](../apps/tech-tree/src-tauri/src/stats/space.rs).

The map currently receives one averaged rating per body. Add a command that returns every hab site with expected, minimum and maximum monthly output per resource, the rating, solar multiplier, surface gravity, maximum hab size and body. Use the cell states of the [equipment tables](../crates/ti-data/src/equipment/columns.rs): value, missing, not applicable.

- Output assumes the default mining productivity. Label it "at normal mining productivity" until E1 finds the campaign's setting.
- The game picks random coordinates where the data has none. Then use the body's solar value and mark it as such.
- Before a survey, output is a range. Never present the expected value as the actual one.

**Done when** the values equal those in the wiki for every site in scope, in every scenario. Synthetic tests cover the size and density limits, the cap on noble metals, missing coordinates and a body without sites.

### 5.2 Compare sites

**Depends on 5.1.** Add a list view beside the canvas in [MapPane](../apps/tech-tree/src/lib/components/map/MapPane.svelte). Reuse the table, filter and pin patterns of the [equipment page](../apps/tech-tree/src/lib/components/equipment/EquipmentTable.svelte).

- Sort by any resource, on the expected value or the guaranteed minimum. Show the range in the cell.
- Filter by body, body type, resource threshold, solar multiplier, gravity and hab size. Share the filters with the map, so hidden bodies match in both.
- Pin two to four sites for a side-by-side comparison. Open a site on the map and return to the same list.

**Done when** all actions work by keyboard, the list offers everything the canvas does for choosing a site, and filters agree between map and list. Add the map to the [scripted backend](../apps/tech-tree/e2e/harness/backend.ts), which has no solar system yet.

### 5.3 Show costs and access requirements

**Start in** `costs` and `hab_cost_notes` in [stats.rs](../apps/tech-tree/src-tauri/src/stats.rs).

1. Move the cost calculation to `ti-data` with typed amounts. The wiki keeps its display. This is a refactoring with unchanged output, and v0.6 uses it too.
2. Let the player choose a hab type and modules, and add up base cost and monthly upkeep. State that these are base values and list the factors that apply. **Needs E8** for the cost at the chosen site.
3. List access requirements as separate facts: maximum hab size, required research and its remaining points, survey status, and existing habs. Reuse the [goal preview](../apps/tech-tree/src-tauri/src/plan/goals.rs) for research.

Don't merge these into one accessibility score. Distance and delta-v join the list only through 5.8.

**Done when** module costs equal the wiki, missing parts make a total unknown, and research can be added as a goal from the site.

### 5.4 Rank sites that complement each other

**Depends on 5.2.** This is the app's own heuristic, not a game rule, and the page says so.

The player enters a monthly need per resource. For each resource with a need, a site covers `min(output, open need) / entered need`. Its score is the average over all entered needs, weighted if the player sets weights. For a set of sites, pick the best, subtract its output from the open needs, and repeat. Break ties by key.

| Example, needs 10 water and 10 metals | Water | Metals | Alone | After choosing A |
| --- | --- | --- | --- | --- |
| A | 10 | 0 | 50% | chosen |
| B | 9 | 0 | 45% | 0% |
| C | 0 | 6 | 30% | 30%, best next |

- Show the contribution per resource next to the score. Let the player use the minimum instead of the expected output.
- Offer to fill in needs from 4.6 once it shows a shortfall. The player can always change them.
- Say that one-by-one selection can miss a better combination, as the planner does for Auto.
- With no needs entered, there is no recommended order. Sort by a column instead.

**Done when** the example and cases with zero needs, equal sites and unknown output pass. The explanation adds up to the score. Ranking all sites takes under 200 ms.

### 5.5 Read sites, habs and fleets from the save

**Needs E1, plus E5 for survey results and E4 for other factions.** Three changes: surveyed sites, own habs, own fleets.

**Start in** [ti-save](../crates/ti-save/src/lib.rs). Add a separate optional space state to the observation with its own version. Older observations then read "not recorded".

- Resolve save-local references while reading and store template keys. If a needed value uses a serializer `$ref`, resolve it or report the field as unsupported, as the [save notes](research/save-files.md#fullserializer-details-that-affect-parsing) require.
- Mark surveyed sites and show the actual output. Mark own habs and fleets on the map and in a list.
- Date the layer: "Fleets on 2031-04-16". When the map's date differs, dim the fleets and don't move them.
- Add filters for surveyed, free and own. "Free" means free as far as the player can know. Say so where other factions are hidden.
- One unreadable record skips that record with a visible count. It doesn't fail the import of research.

**Done when** synthetic saves with the shapes from E1 give the expected counts and positions, and a rival's hidden hab appears in no response. If the layer was never compared with the game's own lists, the guide says so. Research import gives identical results to before, and import time and memory stay within the limits of 10.3.

### 5.6 Shortlist sites

**Depends on 4.8 and 5.2.** The planned modules come from 5.3, the changes after an update from 5.5. Add sites to the shortlist with a note and the planned modules. After an update from a save, show if a site was surveyed or occupied since, within the visibility rules. Without 5.5, show no survey or occupation status. Keep the shortlist per campaign.

**Done when** the main journey works end to end, and an entry survives a restart, a change of scenario and a site missing from a newer build. With 5.5, a synthetic update marks a surveyed site and never reveals a hidden owner.

### 5.7 Scatter plots

**Independent.** Can ship in any release once 4.5 has a chart component. This closes the item deferred in [3.5](ROADMAP.md#35-expand-after-validating-the-drive-workflow).

**Start in** [equipment-view.ts](../apps/tech-tree/src/lib/equipment-view.ts), which already sorts and filters the rows. Plot two numeric columns of an equipment category or of the site list. Suggested first pairs: exhaust velocity and thrust for drives, expected water and metals for sites. Offer a logarithmic axis, because drives span many orders of magnitude. Leave out items with a missing value and state how many. Points follow the table's filters, can be pinned, and are reachable by keyboard. Don't draw a "best" line across columns with a neutral direction.

**Done when** the points equal the filtered rows, zeros on a logarithmic axis are listed rather than dropped silently, and the table conveys everything the plot does.

### 5.8 Transfer windows and travel estimates

**Needs E6.** Keep it as a separate release train, so v0.5 never waits for it.

The app already has the game's two-body positions in [kepler.ts](../apps/tech-tree/src/lib/components/map/kepler.ts) and part of them in [space.rs](../crates/ti-data/src/space.rs). That says where bodies are, not how the game plans a route. The data also mentions a delivery time outside launch windows ([properties.rs](../apps/tech-tree/src-tauri/src/properties.rs)), so module deliveries may follow other rules than fleets. Treat them as two models.

1. Put position calculation in Rust and check it against the TypeScript version with one shared table of dates. For bodies whose angles the game picks at random, the map shows 0. Refuse estimates for them until E1 finds the saved orbit.
2. Implement the game's transfer calculation from the E6 note, for one case first: planet to planet.
3. Compare with the recorded transfers. The gate is every held-out transfer within 5% for delta-v and within 5% or 2 days for duration, whichever is larger.
4. Show windows for a chosen route, start date and drive or design, with the assumptions beside them. Validate moons, asteroids, Lagrange points and high-thrust routes separately before enabling each.

**If the gate fails**, publish no delta-v, duration or window. The fallback is the current distance and the time until the two bodies return to the same relative position. Both follow from the orbits. Label them "Geometry only. The game may choose another route."

**Done when** each enabled case passes the gate, and any other case reads "Not available for this route".

### 5.9 Release gate

- A browser journey covers needs, ranking, comparison, cost, research goal and shortlist without a save. A second uses a synthetic save with a surveyed site and an own hab.
- Tests assert that responses contain no hidden faction assets, not only that the page doesn't show them.
- Check map and list at compact and wide sizes, with a long localized name.
- The player guide covers expected and actual output, how the ranking works, base and site costs, and which routes are validated.

**Ship when** 5.1–5.4 and 5.6 pass. 5.5 ships per domain as evidence allows. 5.7 and 5.8 don't block.

## v0.6 — Ship designer

**Main journey.** Choose a hull, fit a drive and the smallest plant that suits it, add tanks, armor and weapons, see what is missing or not allowed, compare with a second design, and plan the research for both.

**Two modes.** *Campaign* marks parts as available, researchable or unavailable, using completed research and [unlock results](../crates/ti-data/src/equipment/unlock.rs). *Sandbox* allows every visible part in a scenario. Spoiler rules apply in both.

### 6.1 Complete the parts catalog

**Start in** [equipment tables](../crates/ti-data/src/equipment/mod.rs). Hulls, heat sinks and utility modules exist as [part kinds](../crates/ti-data/src/model.rs) but have no typed table.

Add them one at a time, each with evidence marks in the [equipment notes](research/equipment-planning.md). For hulls, read slots, hardpoints, crew, mass and mission control use. The [wiki](../apps/tech-tree/src-tauri/src/stats.rs) already shows several of these fields. A utility module's special rule is text until its effect on a calculation is verified. This work can start during v0.5 and improves the Equipment page by itself.

**Done when** all enabled records load or are listed as exceptions, and values agree with the wiki. Synthetic fixtures cover each new cell state.

### 6.2 Store designs

**Start in** [campaigns.rs](../apps/tech-tree/src-tauri/src/campaigns.rs). The part keys for hulls, heat sinks and utility modules depend on 6.1.

Define a design as stable keys and counts: hull, drive and thruster count, plant, radiator, tanks, batteries, heat sinks, armor per face, and a part per slot. Add name, notes, scenario, faction, optional campaign, build ID and schema version. Keep designs in their own folder, one file each, using the same storage code as campaigns.

Store inputs only. Results are recalculated. Missing parts after a game update stay in their slot, marked, and make the affected totals unknown.

**Done when** designs survive restart, build change and campaign deletion. Deleting a campaign asks what to do with its designs. Test an unknown schema version and a damaged file.

### 6.3 Check whether a design is allowed

**Depends on 6.1 and 6.2.** Mount and slot rules come from the game code. E7 checks them. Return a list of findings, each tied to a slot and a rule:

| Finding | Meaning |
| --- | --- |
| Not allowed | Breaks a verified rule: wrong mount, too many parts, drive and plant don't match |
| Missing | A required part is empty |
| Not available | Fits, but this campaign hasn't unlocked it. Offers its research. |
| Can't check | The rule or a value isn't verified |

Reuse `power_plant_class_fits` and `drive_power_plants` in [equipment/mod.rs](../crates/ti-data/src/equipment/mod.rs). Research completion doesn't prove that a shipyard, resources or a high enough construction tier exist. List those separately.

**Done when** each rule has an allowed and a rejected case, and all E7 reference designs are allowed. A design with "can't check" never reads "valid".

### 6.4 Calculate mass, delta-v and acceleration

**Needs E7**, and depends on 6.1 and 6.2. Start from the drive and plant values in [equipment/mod.rs](../crates/ti-data/src/equipment/mod.rs). Put the calculation in a new `ti-data` module, separate from Tauri. Release in stages, each with its own evidence:

| Stage | Result | Known today |
| --- | --- | --- |
| 1 | Dry and full mass, per component | Drive mass is R. Most part masses are fields. Armor needs hull geometry (U). Tanks hold 100 t. |
| 2 | Delta-v | Exhaust velocity is V. The game's exact formula is U. |
| 3 | Cruise and combat acceleration, empty and full | Thrust is V and already counts all thrusters. The effect of `thrustCap` on exhaust velocity is U. |

Show each total with its parts, so a player can see why it changed. Never fill a gap with a textbook formula without comparing it with the game first.

**Tolerance.** Mass within 0.5%, delta-v and acceleration within 1%, or the game's displayed rounding if that is coarser. Every reference design must pass, including the held-out ones. Cover a chemical, an electric, a nuclear and a pulse drive, one and six thrusters, and at least three hull sizes.

**Done when** a Rust test compares each enabled stage with the hand-entered reference sheet within the tolerance. An unknown part makes the total unknown. A stage that fails stays off, and its results read "Not verified".

### 6.5 Power, heat and sizing

**Needs E7** and depends on 6.4 stage 1, because plants and radiators change the mass.

- Drive demand is known (V). Self-powered pulse drives are R: confirm one in the in-game designer first.
- Waste heat has two candidate formulas, and the [equipment notes](research/equipment-planning.md#power-plants) leave the choice open. Test at a low efficiency, where they differ most.
- Establish what weapons, batteries, heat sinks and open-cycle cooling contribute before showing a balance.
- Sizing answers one question at a time: the lightest listed plant that covers the demand, the radiator mass for the heat, the tanks for a target delta-v. Offer a suggestion the player accepts. Solve tanks by bounded search, and say so when no number of tanks reaches the target.
- Don't rank whole designs and don't predict combat results.

**Done when** demand and heat match the reference designs within 1%, or the page shows plant match and drive demand only. Tests cover zero demand, insufficient output, an unreachable target and a very large tank count.

### 6.6 Build the editor

**Depends on 6.3.** **Start in** [EquipmentTable](../apps/tech-tree/src/lib/components/equipment/EquipmentTable.svelte) and its [state](../apps/tech-tree/src/lib/equipment-table.svelte.ts). Can start with fixtures while E7 runs. Add a Designs tab to the Equipment page rather than a sixth page.

- Slot list on the left, part picker with the existing filters, results and findings beside it. No drag and drop is needed. Selecting a slot and a part is enough.
- "Use in design" on a part in the equipment table. Undo and redo within the editor.
- Show the change in each result before a part is confirmed.
- Copy a design between sandbox and a campaign, rechecking every part. List what isn't available.

**Done when** a complete design can be built by keyboard alone at the smallest window size. Quick changes never show results of an older design. Inspect screenshots of an empty, a valid, a rejected and a partly unverified design.

### 6.7 Costs

**Depends on 5.3 and 6.4 stage 1.** Add up build materials by component, plus propellant and ammunition as separate lines. Plants, radiators and armor cost by size, so their cost is only as reliable as the sizing. With resources from 4.6, show what the stock doesn't cover on the save's date. Leave out build time and refit cost until verified.

**Done when** costs match the reference designs to displayed precision, and any unknown part makes the total "at least".

### 6.8 Compare designs and plan their research

**Depends on 6.2 and 6.3.** Results and costs appear as far as 6.4, 6.5 and 6.7 provide them. Compare two to four designs with the existing comparison view: results, costs, findings, and research left. Then pass every missing part to [`preview_goals`](../apps/tech-tree/src-tauri/src/equipment.rs), which already accepts several targets and equipment keys, and add the goals as one edit. Shared research counts once.

**Done when** the preview equals the resulting plan for one design and for two that share projects. Test alternative routes, a part that can't be unlocked, an already planned project, and returning to the same comparison.

### 6.9 Import existing designs

**Optional. Needs E1, and depends on 6.2 and 6.3.** **Start in** [ti-save](../crates/ti-save/src/lib.rs). Read the player's own saved ship designs into the editor as copies. This also gives a larger comparison set for 6.4. Never write designs back to a save.

**Done when** a synthetic save with two own designs and one of a rival gives exactly two copies, with every part in its slot. Unknown parts stay marked in their slot, a damaged design is skipped with a visible count, importing twice asks before adding duplicates, and the save's hash is unchanged.

### 6.10 Release gate

- E7 has at least 12 reference designs for the supported build, and the comparison runs in CI from hand-entered numbers.
- A browser journey builds, rejects, fixes, compares and plans a design.
- Results show the build they were checked against. On another build they read "Checked on 1.0.53b" until rechecked.
- The guide lists every result, its tolerance, and what the designer doesn't model.

**Ship when** 6.1–6.4, 6.6 and 6.8 pass. If only mass can be verified, release it as an experimental editor for checking parts and planning research. Name it that way in the app and the notes.

## v1.0 — Dependable on every supported system

v1.0 adds no major feature. It means the supported scope is written down, tested and safe to upgrade. Much of it can ship earlier.

### 10.1 Protect and migrate player data

**Start in** [campaigns.rs](../apps/tech-tree/src-tauri/src/campaigns.rs) and [settings](../apps/tech-tree/src/lib/settings.svelte.ts).

- Campaign files carry no version. Add one, treat its absence as version 0, and migrate step by step in memory. Write only when the player changes something.
- Before the first write by a new schema version, copy the campaign's files to a dated backup. Keep the last three.
- Unreadable campaigns are only reported on the console today. List them in the app with the reason, the file's location and the available backup.
- A file from a newer version opens read-only, or stays closed with an explanation. Never save it with fields missing.
- Export and restore all of the player's data as one archive. State that it may contain save paths and hidden project lists, and offer to leave them out. A restore previews its contents and never overwrites without asking.
- Decide which `localStorage` items belong in a backup. The active campaign and settings live there now.

**Done when** files from every released version that has campaigns load, migrate and match expected results. Tests cover a full disk, a crash between steps, a damaged file, a restore over existing data, and an archive with unsafe paths.

### 10.2 Support game updates and older saves

**Start in** [manifest.rs](../crates/ti-data/src/manifest.rs), [diff.rs](../crates/ti-extract/src/diff.rs) and [real data tests](../crates/ti-data/tests/real_data.rs).

- Keep a list of builds whose rules were checked. On another build, show data normally and mark calculated values that rest on R or V rules as "not rechecked for this build".
- Compare the save's version with the loaded build's and say when they differ. The save has no confirmed Steam build ID, so don't claim an exact match.
- Write a runbook for a new build: extract, run the difference report, run data tests, recheck the formulas whose fields changed, update the list.
- Test the oldest supported save shape and the current one. Name the oldest supported version in the guide. Parsing version 0.4.90 works, but its rules were not checked.

**Done when** a simulated build with a renamed field, a removed record and a new enum value loads with clear messages. The runbook has been followed once, for a real update or, if none came, for the simulated build.

### 10.3 Set and meet performance limits

**Start in** [save reader](../crates/ti-save/src/lib.rs), [plan.rs](../apps/tech-tree/src-tauri/src/plan.rs) and [TreeCanvas](../apps/tech-tree/src/lib/components/tree/TreeCanvas.svelte). Choose one reference machine and record it before 4.3, which already uses it. Measure the save preview before 5.5, with a generated synthetic save of that size. Proposed limits, to confirm with a first measurement:

| Operation | Limit |
| --- | --- |
| Start to usable page, data extracted | 3 s |
| Preview of an 80 MB save (decompressed) | 5 s, under 1 GB of additional memory |
| Plan or ranking after an edit | 200 ms |
| Tree and map while panning | 50 frames per second in the packaged Linux app |

Measure in the real window, not only in headless Chromium. Fix what misses the limit and leave the rest alone.

**Done when** every limit is met, or the miss is listed as a known limit. The results are in the release notes with the machine and build, and the steps to measure again are documented.

### 10.4 Accessibility and polish

**Start in** the [browser journeys](../apps/tech-tree/e2e/layout.spec.ts) and the [tree canvas](../apps/tech-tree/src/lib/components/tree/TreeCanvas.svelte). The list for the map comes from 5.2.

- Complete every main journey by keyboard and with a screen reader, on Windows with NVDA and on Linux with Orca. The tree and map need an equivalent list.
- Meet WCAG 2.2 AA for contrast, focus, labels and target size. The app has a dark theme only. Add an automated check to the browser journeys. It supplements the manual pass.
- Support 200% zoom and reduced motion. The window can't be smaller than 1100 × 720, so test zoom on small screens and lower the minimum if needed.
- Never use color alone for status or for better and worse values.
- Review empty, loading, error and offline states of each page. Use the same words for the same thing.

**Done when** no critical or serious automated finding remains and each manual journey has a dated result. Known gaps are in the release notes.

### 10.5 Onboarding

**Start in** [Onboarding](../apps/tech-tree/src/lib/components/onboarding/Onboarding.svelte). Keep the direct way into the tree. No guided tour.

- After extraction, offer three starting points: browse, import a save, start a campaign.
- Explain the first empty state of each page in a sentence or two, with one action.
- Cover the failure cases: game not found, too little disk space, no permission, cancelled extraction, unsupported build. Each says what to do next.
- Show where data is stored, and how to remove it.

**Done when** a browser journey with an empty profile gets from each starting point to its first result, and each failure case shows its next step. A packaged run on a clean profile gets from installation to a goal in a plan. Watching a few new players do the same is recommended, but doesn't block the release.

### 10.6 Languages and data support

**Start in** [text.rs](../crates/ti-data/src/text.rs) and [format.ts](../apps/tech-tree/src/lib/format.ts). Game names and descriptions come in 14 languages. The app's own interface is English only.

- Commit to the 14 data languages: every page renders names in each, with fallback to English and no cut-off text. Test Chinese, Japanese, Korean, Cyrillic and the longest names.
- Use the chosen language for sorting, and one consistent format for dates and numbers.
- **Recommendation:** v1.0 states clearly that the interface is English. Collect interface text in one catalog only when a maintainer for a first translation exists.
- Cover every scenario in the menu, including both DLC scenarios. Real DLC saves have never been tested. Cover both with synthetic saves, and list them as "not tested with a real save" until one is offered.

**Done when** screenshots for each script show no cut-off names, and tests cover the English fallback, sorting and number formats. The support table says for each scenario whether it was tested with synthetic saves, a real save or neither.

### 10.7 Platforms and release checks

**Start in** [ci.yml](../.github/workflows/ci.yml), [release.yml](../.github/workflows/release.yml) and [release.sh](../scripts/release.sh).

CI runs the Rust tests on Ubuntu only. The release workflow is the only one that builds for Windows.

1. Run the Rust tests on Windows for pull requests, at least for paths, storage and game detection.
2. Build the unsigned packages on demand or weekly, so a release is never the first attempt.
3. Automate a packaged start with a disposable profile and synthetic data. Keep the file picker as a manual step if it can't be automated reliably.
4. Test the update from the previous release on a test channel, for each package type. Include a failed signature, a lost connection and existing campaigns.
5. Keep one checklist per release: install, first run, extract, import, update, undo, restart, app update, uninstall. Uninstalling must leave the player's data unless they choose otherwise.

| Package | v1.0 support | Checked on |
| --- | --- | --- |
| Windows installer | Supported | Windows 10 and 11 |
| `.deb` | Supported | Ubuntu 22.04 and a current Ubuntu or Debian |
| AppImage | Supported where its glibc and FUSE needs are met | Ubuntu 22.04 and one current non-Debian distribution |

Code signing for Windows is an owner decision because it costs money. Without it, keep the SmartScreen note. Other systems and packages are under [scope decisions](#scope-decisions).

**Done when** all rows have a dated result for the release candidate, and the update from the previous version kept its data on each.

### 10.8 Release gate

- All items under [unfinished verification](#unfinished-verification) are closed, or are listed as known limits in the guide.
- A release candidate is used for at least two weeks with no open data loss, wrong result or crash. Any fix for one of those restarts the period.
- The support policy names builds, saves, scenarios, languages and systems. Everything else reads "not tested".
- Reports ask for the app version, build and steps. They never ask players to publish a save without a warning about its contents.
- Guide, README, security notes and changelog agree with the app.

**Ship when** every supported row has evidence. Reduce the supported scope rather than release an unchecked claim.

## Scope decisions

These record the current position. None is a promise.

| Topic | Position | Reconsider when |
| --- | --- | --- |
| Mods | Not supported. The extractor leaves them out, and modded saves show a warning. Research can still be imported. Calculated results stay marked as possibly wrong. | Base support is stable and someone provides test cases. Start with a design note on the game's JSON merge. Mod support is optional and isn't part of v1.0. |
| macOS | No build. Some Steam paths are known to the code, but nothing was tested. | A maintainer with the hardware can test every release, and signing is settled |
| Flatpak, other Linux packages | Not planned | The AppImage fails for many users |
| Phone, tablet, hosted web version | Not planned. Local files are central to the app. | Separate product decision |
| Watching saves, automatic updates of campaigns | Notice only (4.9). Never applied without a preview. | Players report that noticing isn't enough |
| Editing saves | Never | |
| Simulating the game, combat results, best design | Out of scope | |
| Other factions' secrets | Never shown, even though the save contains them | |
| Multiplayer saves | Refused, as today. Only saves with one human player are read. | A fixture and a selection rule exist |
| Accounts, cloud sync, telemetry | Not planned. Export and restore cover moving to another computer. | |

## Unfinished verification

Carried over from the current documents. "By" names the latest release that should close it.

| Item | Source | By |
| --- | --- | --- |
| Full native desktop suite on the release candidate. **Passed so far:** 30 of 30 Linux checks at `b7f83b3`, on an unsigned, unpacked `.deb` built with Tauri's version mismatch check bypassed. The synthetic saves were unchanged. Later, `ba532af` fixed the Path view after adding the first goal, and `77f5c28` fixed the plugin version mismatch. Normal `.deb` packaging and the affected native checks then passed. **Open:** the full suite was not repeated at `cdcd32c`. These results cover the Linux `.deb` only. | [2.6](ROADMAP.md#26-release-gate) | v0.3 |
| Armor resistance shown as 25% for a listed 0.75. Compare with the armor tooltip. | [Equipment notes](research/equipment-planning.md#open-checks) | v0.3, or keep the note in the guide |
| Pulse drives need no external power | [Disputed claims](research/equipment-planning.md#disputed-claims) | v0.6 |
| Missile damage shares per warhead | [Weapons](research/equipment-planning.md#weapons) | v0.6 |
| Waste heat formula | [Power plants](research/equipment-planning.md#power-plants) | v0.6 |
| Plants that `Any_General` excludes, radiator `collector` and vulnerability words, beam damage at range | [Open checks](research/equipment-planning.md#open-checks) | v0.6, or stay unshown |
| Whether hab modules can skip upgrade steps | [Hab modules](research/equipment-planning.md#hab-modules) | v0.5 |
| Real saves from DLC campaigns, modded campaigns and with compression off. Damaged real saves. | [Evidence and limits](research/save-files.md#evidence-and-limits) | v1.0, or listed as covered by synthetic saves only |
| Completed entries in project progress, and positive endgame counts. Known from code only. | [Evidence and limits](research/save-files.md#evidence-and-limits) | v0.4, because rates use them |
| Milestones, objectives and nations that gate projects. The save notes list milestones and objectives, but the app doesn't read them, so it hides more than the game does. | [Unlock evidence](research/save-files.md#unlock-evidence-and-what-the-game-shows) | v0.4 if E1 confirms them |
| Memory and time for large saves. Never measured. | [Save notes](research/save-files.md#3-deserialize-selected-state-records) | Before 5.5 |
| Three tests that read real saves from the home folder by default | [Package 1](#first-work-packages) | Before v0.3 |

## Verification for each change

The [existing rules](ROADMAP.md#verification-for-each-change) apply. In addition:

- Each change lists the evidence IDs it relies on. A reviewer can reject a number without one.
- Test calculations in Rust with numbers worked out by hand. Use browser journeys for transitions, errors and visibility.
- Data tests skip without extracted data. Report them as skipped, never as passed.
- Add user-visible limits to the [player guide](PLAYER_GUIDE.md) in the same change.

## Coverage

| Requested topic | Item |
| --- | --- |
| History, branches, retention | 4.1, 4.2, 4.3 |
| Overview, active slots, progress, newly available projects | 4.3, 4.4 |
| Research trends and conditional estimates | 4.5 |
| Resources, income, expenditure | 4.6 |
| Milestones, notes, saved plans | 4.3, 4.7 |
| Notice of a newer save | 4.9 |
| Surveyed sites, ownership, habs, fleets | 5.5 |
| Mining comparison, filters, complementary ranking | 5.1, 5.2, 5.4 |
| Costs, accessibility of sites | 5.3 |
| Shortlists for equipment and sites | 4.8, 5.6 |
| Comparison scatter plots | 5.7 |
| Transfer windows and travel estimates | 5.8 |
| Hulls, campaign and sandbox equipment, legality | 6.1, 6.3, 6.6 |
| Mass, acceleration, delta-v, power, heat, sizing | 6.4, 6.5 |
| Storing and importing designs | 6.2, 6.9 |
| Ship costs, comparison, research goals | 6.7, 6.8 |
| Backups and migrations | 10.1 |
| Game builds, saves, languages | 10.2, 10.6 |
| Reliability, performance, accessibility, onboarding | 10.1, 10.3, 10.4, 10.5 |
| Platforms, mods | 10.7, [scope decisions](#scope-decisions) |
| Release gates | 4.10, 5.9, 6.10, 10.8 |
