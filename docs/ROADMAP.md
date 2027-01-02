# Research planning and equipment discovery

Proposed delivery plan for v0.2 and v0.3. The starting point is the unreleased planner and save importer. Each numbered item is a reviewable change with a release check. Version numbers describe proposed scope, with no release dates implied.

**What comes next:** [Campaign companion to v1.0](ROADMAP-0.4-1.0.md) plans v0.4 (campaign history), v0.5 (solar expansion), v0.6 (ship designer) and v1.0.

| Release | Player outcome | Release gate |
| --- | --- | --- |
| v0.2 | Update a campaign and trust the next research recommendation | A second save changes the route, costs and unlock explanations consistently. The player can undo the update. |
| v0.3 | Find equipment worth pursuing and plan the research to get it | Compare drives, inspect an unlock route and add it to the correct campaign without losing the comparison. |
| v0.4 preparation | Reuse the same research changes for a campaign timeline | Two normalized snapshots produce a reproducible summary without reopening either game save. |

## Delivery order

1. Start with **2.1** to pin down the behavior of the current planner. Continue with **2.2 → 2.3** for route selection and explanations.
2. **2.4 → 2.5** covers save updates and discovery. This work can proceed alongside the planner once the test cases are agreed. Coordinate changes to the campaign and plan types.
3. Bring both paths together in **2.6** before releasing v0.2.
4. Start v0.3 with **3.1**. Confirm that real drive unlocks can be resolved in **3.2** before building the comparison experience in **3.3 → 3.4**. Expand coverage in **3.5** only after the drive journey works.

Keep game saves read-only. Keep manual campaigns fully usable without an imported save. Preserve offline operation and existing scenario, faction, language and spoiler controls throughout.

## v0.2 — Research planning players can verify

### 2.1 Establish the test cases and cost rules

**Start in** [planner tests](../crates/ti-data/src/plan.rs), [campaign planning](../apps/tech-tree/src-tauri/src/plan.rs) and [save conversion](../crates/ti-data/src/save.rs).

Build a small synthetic research graph and two synthetic saves for the same campaign. Give each test an explicit expected route, order, cost split and set of immediately available steps. Use stable entity keys so the same cases can drive UI fixtures.

| Case | Expected result |
| --- | --- |
| A costs 5,000 RP. B costs 8,000 RP with 7,500 invested at normal speed. Either satisfies G. | Auto chooses B for 500 RP. Picking A adds 4,500 RP. Reset returns to B. |
| Goal 1 already needs X for 4,000 RP. Goal 2 accepts A for 2,000 or B for 500 plus X. | With goal 1 first, choose B. Count X once. Removing goal 1 switches to A. |
| Two prerequisites in one candidate branch both need X | Charge X once when comparing that branch. |
| Base cost 1,000, speed multiplier 2, invested 200 | Display and score 300 RP. Excess investment floors the cost at zero. |
| Project meets prerequisites but is absent from the imported available list | Exclude it from Research next. Keep it visible as a blocker when spoiler rules permit. |
| No save, unknown key, repeatable project, unusable pick, cyclic edge | Cover each separately. Preserve manual planning, flag unresolved keys, respect completion counts, fall back deterministically and terminate safely. |

**Done when** existing behavior has regression tests and each changed expectation has a test landing with its fix. Keep the tests independent of an installed game.

### 2.2 Use the same remaining cost for routing and totals

**Start in** [Planner](../crates/ti-data/src/plan.rs) and [CampaignPlan](../apps/tech-tree/src-tauri/src/plan.rs).

- Give the planner a remaining-cost input keyed by research ID. Keep the existing repeatable cost calculation. Apply campaign speed once, subtract saved points, then clamp at zero. Default to normal speed and zero investment for manual planning.
- For each open “any of” group, honor a usable explicit choice first. Otherwise estimate each candidate's unique missing dependencies, excluding completed research and steps already committed to earlier goals. Respect nested picks. Break ties in stable graph order.
- Track selected dependencies separately for each trial branch. Discard trial choices after scoring. Reuse dependency sets only when the relevant picks and planning context match. A cached scalar keyed by node alone cannot account for shared work.
- Keep the player's goal order. Describe Auto as a local estimate. It can miss a cheaper combination across future goals. Avoid exhaustive search across all goal combinations.
- Use the selected route for step numbering, prerequisite marking, path rendering and totals. Count each selected step once. Keep global tech and faction project RP separate.

**Done when** all 2.1 cost cases pass, switching a pick changes every affected view, and reopening an unchanged campaign reproduces the route. Include a deep graph and a graph with repeated joins to catch recursion and repeated expansion problems.

### 2.3 Explain choices and recommendations

**Depends on 2.2.** Extend [plan response types](../apps/tech-tree/src-tauri/src/dto.rs) and [PlanPanel](../apps/tech-tree/src/lib/components/plan/PlanPanel.svelte).

- Show the estimated additional RP for each alternative. For a full-plan savings claim, recompute the plan with that choice forced and subtract the current total. Clearly distinguish local estimates from whole-plan differences.
- Keep the current ranking by how many steps each ready item unblocks. Expose that count and the next dependent step or goal. Explain ties through plan order. Keep in-progress research visible.
- Keep existing separate tech and project sections. Show spent and remaining RP together in expanded details. Avoid implying that global RP is entirely the player's contribution.
- When no step is ready, link the first visible blocker to its details. Distinguish an empty plan, completed goals, unavailable goals and waiting for discovery.

**Done when** a player can explain why B was selected, switch to A, see the changed totals and return to Auto with keyboard or mouse. Verify the explanation after reordering goals and after clearing a pick.

### 2.4 Update an existing campaign safely

**Start in** [campaign storage and import](../apps/tech-tree/src-tauri/src/campaigns.rs), [campaign state](../apps/tech-tree/src/lib/campaign.svelte.ts), [edit queue](../apps/tech-tree/src/lib/campaign-edits.ts) and [PlanToolbar](../apps/tech-tree/src/lib/components/plan/PlanToolbar.svelte).

The backend already returns an unsaved import candidate and checks scenario and faction. The frontend already accepts an optional path. Reuse these boundaries.

1. **Choose.** Keep refresh from the linked file. Add “Choose another save…” for imported campaigns and “Link save…” for manual ones. Offer the picker if the linked file has moved. Keep “Import as new campaign” separate.
2. **Preview.** Parse once. Compare current and proposed research by key and completion count. Show file name, old and new game dates, gained and lost completions, newly available projects, changed investment and manual progress that would be replaced. Retain mod, version and inferred-scenario warnings.
3. **Validate.** Reject incompatible scenario or faction. Matching those fields alone cannot identify a playthrough. Warn explicitly on older dates or lost completions, even at the same date. Allow deliberate rollback with confirmation. Treat identical research in a different file as a possible relink.
4. **Apply.** Commit the previewed candidate through the edit queue. Bind the preview to the campaign ID and revision. Invalidate it on intervening edits, deletion, campaign switch or data reload. Preserve ID, name, ordered goals and picks. Change the linked path only on successful write.
5. **Recover.** Keep one previous research snapshot, including the old save link or manual state, in the same atomic campaign write. Exclude nested history. Undo restores those fields and retains later goal and name edits. Warn before overwriting any newer manual research edits. A subsequent successful import replaces the undo point. Cancellation, parse failures and failed writes leave it intact.

Use a backward-compatible optional snapshot field. Test an existing campaign JSON file without the field, load it, update it, restart and undo. Avoid copying raw saves into campaign storage.

**Done when** importing A, previewing B, cancelling, applying B, restarting and undoing restores A's research and link. Verify corrupted input, missing files, same-date divergence, stale previews, double submission and failed writes with isolated temporary directories.

**Follow-up after the picker works** — Offer an on-demand list of recent candidates in the selected save directory. Show file modification time separately from game date. Validate before offering an update. Defer continuous folder watching and automatic application.

### 2.5 Preserve discovery evidence

**Start in** [save reader](../crates/ti-save/src/lib.rs), [SaveResearch](../crates/ti-data/src/save.rs), [campaign plan](../apps/tech-tree/src-tauri/src/plan.rs) and [save research notes](research/save-files.md).

- Carry pending and missed project keys through conversion, persistence and undo. Distinguish an old snapshot with unknown evidence from a newly parsed empty list. Include discovery changes in the 2.4 preview.
- Keep completion count, active research, prerequisite status and discovery evidence separate. A repeatable project can be completed and active again.
- Use the available list as authority for project readiness in imported campaigns. When prerequisites are met but the project is absent, show “Awaiting discovery”, “Previous roll missed” or “Unlock unknown” according to evidence. A missed roll can be retried. Never infer permanent exclusion from absence.
- Check the game's triggered-project visibility setting and app spoiler policy before exposing names or reasons. If visibility cannot be established, use a generic explanation. Apply the same rule to previews, plan rows, details, search and future comparisons.
- Preserve manual-mode guidance to check in-game unlocks. Avoid predicting discovery dates or interpreting trigger values as RP.

**Done when** pending → missed → available transitions update the recommendation correctly. Test conflicting evidence, older campaign files, repeatables and hidden names in both UI text and tooltips.

### 2.6 Release gate

The current [browser fixtures](DEVELOPMENT.md#browser-development) replay one recorded plan. Add a deterministic scenario adapter with distinct before, preview, applied and undone states. Keep route arithmetic in Rust tests. Use the UI fixtures to exercise transitions and error handling.

- Automate a manual campaign journey covering goal selection, override, reset, reorder and reload.
- Automate the two-save journey from 2.4, including a rejected mismatch and a blocked project becoming available. Confirm that switching campaigns never shows another campaign's totals.
- Exercise the native file picker and persistence in a packaged desktop smoke test with disposable saves and app data. Verify the input files are unchanged.
- Inspect screenshots of the choice selector, blocked plan, update preview and recovery action at compact and wide window sizes. Include a long localized entity name.
- Document how Auto works, what updating replaces, how to undo and what the game still decides. Update release notes with verified behavior.

**Ship when** both journeys pass, existing campaign files load, and preview, plan and tree agree on the same research state. Recent-file suggestions can ship later.

## v0.3 — From discovery to a research goal

### 3.1 Connect wiki research to campaigns

**Start in** [EntityView](../apps/tech-tree/src/lib/components/detail/EntityView.svelte), [research actions](../apps/tech-tree/src/lib/components/plan/ResearchPlanActions.svelte) and [campaign state](../apps/tech-tree/src/lib/campaign.svelte.ts).

- Extract a reusable goal action from the planning-only controls. Keep completion edits in the planner. Show the destination campaign by name before adding a goal.
- With no active campaign, offer to choose or create one and resume the action. Re-resolve the entity key against the destination scope. Explain incompatible or hidden research without silently changing campaigns.
- Handle already planned, already complete, unreachable and repeatable research explicitly. Offer “View plan” after success. Preserve wiki query, selection and scroll position when returning.

**Done when** adding from a wiki page and adding from the tree produce the same ordered goals. Test cancellation, duplicate clicks, write failure, a different faction and a campaign switch during selection.

### 3.2 Resolve equipment unlocks and estimate research distance

**Depends on 2.2 and 3.1.** Review [reference relationships](../crates/ti-data/src/refs.rs), [game semantics](research/game-semantics.md) and [wiki data](../apps/tech-tree/src-tauri/src/wiki.rs).

1. Trace representative drives through the extracted data. Verify the direction and meaning of each relationship. A reference to a project alone does not establish that it unlocks the item.
2. Define supported results for a verified unlock route, multiple valid routes, no research required, unavailable in scope and unknown mapping. Keep undiscovered content behind existing visibility checks.
3. Preview the additional unique steps and RP from appending a candidate to the active goals. Compare with the current plan using identical picks and goal order. Split global and faction costs. Separate “already in plan” from “research complete”.
4. Show the proposed research goals before adding them as a single edit. Require a route selection when alternatives exist. Show other known requirements separately. Research completion alone cannot prove that a ship can be built.
5. If mapping is uncertain, provide wiki navigation and an explanation. Disable automatic goal creation for that case.

**Done when** representative fixtures cover direct, alternative, shared, completed, unavailable and unknown unlocks. The preview matches the applied plan. Previewing never mutates the campaign. If reliable drive mappings are unavailable, release the direct wiki action independently and keep equipment planning experimental.

### 3.3 Build the drive comparison data model

Reuse [existing stat definitions](../apps/tech-tree/src-tauri/src/stats.rs) and the scoped dataset. Return typed values with stable column keys, canonical units and localized labels. Sort on raw values. Preserve the difference between zero, missing and inapplicable.

| Initial column | Rule |
| --- | --- |
| Name and class | Localized label with stable key for selection |
| Thrust | Use a consistent unit and verified thruster basis |
| Exhaust velocity | Include only after confirming the source field and conversion |
| Propellant and power plant requirement | Filter by stable identifiers |
| Required power | Distinguish a known zero value from absent data |
| Research status and additional RP | Use 3.2 and label the active campaign. Omit campaign-specific claims in sandbox mode. |

Fetch catalog rows in batches. Compute detailed routes on demand. If sorting by additional RP, evaluate every matching row before claiming a complete ranking. Invalidate derived results on build, scope, campaign progress, pick or goal changes. Ignore stale responses.

**Done when** numeric sorting works across display units and languages, missing values sort last in both directions, and a sample of drive values agrees with the wiki and underlying records.

### 3.4 Deliver the first complete comparison journey

- Add a searchable drive table with class, propellant, power plant and research filters. Default to browsing all visible drives. Keep a clear way to reset filters.
- Let players pin two to four drives for side-by-side comparison. Preserve selections when filtering. Explain when a pinned item drops out of scope.
- Show shared units, highlight differences and provide keyboard-accessible links to wiki details and the route preview. Avoid declaring one drive universally best.
- Add a goal through 3.2, open the plan and return to the same comparison. Refresh affected costs and status after edits or save updates.

**Done when** a player can compare three drives, inspect one, add its research, return and see the updated status. Cover empty results, missing data, narrow windows, keyboard navigation, spoiler toggles and changing campaigns. Inspect table, comparison and route preview screenshots.

### 3.5 Expand after validating the drive workflow

Prioritize power plants and radiators next. Verify mass per unit of power, efficiency and cooling units before adding columns. Reuse the comparison components with category-specific fields. Follow with batteries, armor, weapons and hab modules as separate changes.

Defer scatter plots, persistent shortlists and whole-ship calculations until the underlying comparisons are reliable. The v0.3 release gate is the complete drive journey. Additional categories can ship incrementally.

## Verification for each change

- Run the narrow Rust or Vitest tests for the changed behavior. Keep synthetic saves, campaign folders, HOME and XDG directories isolated. Exclude local saves and extracted game assets from commits.
- Regenerate TypeScript bindings with Rust DTO changes. Check the browser fixture adapter against the same contract. Follow the [repository checks](DEVELOPMENT.md#checks) for integration. The repository currently has no justfile.
- Add a browser journey command and CI job in 2.6. Retain failure screenshots and traces. Record native desktop checks separately because browser fixtures bypass the file picker and Rust persistence.
- Before a release, record which checks ran, which data-dependent tests were skipped and which platforms were exercised. Keep unverified game behavior explicit in the release notes.

## Handoff to v0.4

Reuse the normalized research snapshot and difference calculation from 2.4. Store game date separately from local import time. Keep stable keys, completion counts, investment, discovery evidence, research speed and source version. Keep goals and picks independent of historical observations.

Begin v0.4 with a read-only timeline of accepted imports. Define retention, duplicate handling, branching after an older save and deletion before accumulating history. Estimate rates only across compatible observations with advancing game dates. Defer resource accounting and completion forecasts until their source data is validated.

The detailed plan is in [v0.4 — Campaign companion](ROADMAP-0.4-1.0.md#v04--campaign-companion).
