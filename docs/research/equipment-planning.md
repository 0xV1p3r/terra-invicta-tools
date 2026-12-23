# Equipment unlocks and typed stats

Preparation for roadmap items 3.2–3.5 (equipment unlocks, drive comparison, then further categories).

**Evidence.** Game build `1.0.53b` (Steam build 25216249): the locally extracted templates and English strings, this repository's code, and [game-semantics.md](game-semantics.md). The game code was not decompiled again for this document. Counts are raw base-layer records of this build, including disabled ones unless stated. Recheck them after a game update.

| Mark | Meaning |
| --- | --- |
| **V** | Verified: a numeric identity over all relevant records, a game string that states the meaning, or a code path in this repo |
| **R** | Taken from repo code or docs that cite the game code. Not independently rechecked |
| **U** | Unverified. Don't build a claim or a sort on it until the listed check is done |

## Read this first

1. The only field that says what unlocks a part or module is its own `requiredProjectName`. It points **from the item to the project**. Each item has at most one. Alternative routes exist only among the project's prerequisites.
2. An empty result from `View::unlocked_by` does not mean "no research required". It is also empty when the project is locked to another faction or absent from the scenario.
3. A missing `requiredProjectName` has three meanings: starting equipment, a defense whose unlock is modelled elsewhere, or a wreck that can't be built.
4. Don't read `"req power"` with a plain number parser. 92 of 541 drives store it with thousands separators (`"1,440.000"`). Derive it instead (see [Drives](#drives)).
5. Armor `XRayResistance` and `BaryonicResistance` are "points to halve damage". **Lower is better**, despite the name.
6. `specificPower_*` changes direction with the category: lower is better for power plants (t/GW), higher is better for radiators (kW/kg).

## Unlock relationships (3.2)

### Direction and meaning

| Record and field | Points to | Is it an unlock? |
| --- | --- | --- |
| Ship part or hab module `requiredProjectName` | Project | **Yes.** Completing the project makes the item available (R: game-semantics §6). |
| Hab module `unlocksProjectName` | Project | **No, reversed.** The module leads to the project. One case: `DeepSpaceTelescope`. |
| Hab module `upgradesFromName` | Hab module | No. The previous module in an upgrade chain. |
| Drive `requiredPowerPlant` | Power plant **class** (enum) | No. A compatibility constraint, not a reference to a record. |
| Project `prereqs[]`, `altPrereq0`, `altPrereq1` | Tech or project | Research order. The alternatives replace `prereqs[0]` and `prereqs[1]` only. |
| Project `effects[]` | Effect | Not an equipment unlock. Can grant capabilities that gate use. |

`View::unlocks` already filters on the field path, so it ignores `unlocksProjectName`. A generic `references_to(project)` does not: filter on `requiredProjectName` when using it.

### Coverage

Every non-empty `requiredProjectName` in the 13 templates below resolves to a project (V). They use 355 distinct projects.

| Category | Records | No project | What the missing ones are |
| --- | --- | --- | --- |
| Drive | 541 | 0 | |
| Power plant | 61 | 1 | `FuelCellI`, starting equipment |
| Radiator | 13 | 1 | `AluminumFin`, starting equipment |
| Battery | 10 | 1 | `Lithium-IonBattery`, starting equipment |
| Heat sink | 14 | 0 | |
| Armor | 12 | 4 | Steel, titanium, silicon carbide, boron carbide |
| Laser | 125 | 33 | All are `RegionDefense` or `T1`–`T3BaseDefense` mounts, **not** starting ship weapons |
| Magnetic, particle, plasma | 70, 33, 16 | 0 | |
| Gun | 8 | 1 | `35mmAutocannon` |
| Missile | 57 | 1 | `KraitMissilePod` |
| Hab module | 156 | 18 | All `destroyed` and `noBuild` wrecks |

"Starting equipment" is inferred from the missing field and the item's place as the lowest option (U). Whether another condition applies needs a check of the game's part-availability code.

### Resolving a route

Return a typed result, not an optional project:

| Result | Condition |
| --- | --- |
| `NoResearch` | Item exists in the scenario, field missing or empty, and it isn't one of the exceptions below |
| `Route` | Project exists in the scope and `ResearchGraph::is_obtainable` is true |
| `Route` with choices | Same, and the missing chain contains an open alternative group. 77 of the 355 projects have `altPrereq0` directly in the base data; others inherit one from an ancestor. |
| `Unavailable` | Project exists in the scenario but the faction can't get it, or it is not obtainable |
| `NotBuildable` | `noBuild` or `destroyed` |
| `Unknown` | Field is set but no record resolves, or the item is a region or base defense laser without a project |

To separate these cases, read the raw name from `view.record(id)`, look it up with `View::resolve_research` (ignores the faction), then check `View::contains`. `View::find_research` and `unlocked_by` apply the faction filter and lose the reason.

"Already completed" and "already in the plan" are campaign states on top of `Route`. Keep them separate.

### Exceptions

- **One project, many items.** One drive project normally unlocks a whole x1–x6 family. `Project_Liquid-FuelRockets` unlocks two families. Three projects cover more than one template, for example `Project_Warships` (guns, heat sinks, a radiator, a missile). Adding a goal must dedupe by project, and the preview should list what else it unlocks.
- **Disabled records.** 18 drives (`Resistojet`, `ArcjetDrive`, `HallDrive`) and 4 batteries are `disable: true`. Enumerate through `View::entities`, which leaves them out. That gives 93 drive families instead of 96, and 6 batteries instead of 10. Never read the template file directly.
- **Scenario variants.** The equipment records barely change by scenario, but their projects do. The 2003 scenario changes the cost, prerequisites or alternatives of many hab and weapon projects. Broken Earth changes a few automated modules. Resolve cost and route in the campaign's scenario, never in the overview.
- **Faction locks.** Three human equipment projects have a `factionPrereq`: `Project_DeepSpaceTelescope`, `Project_InterstellarLaunchingLaser` and `Project_SentinelComplex`.
- **Unlock rolls.** 353 of the 355 projects have `initialUnlockChance` below 100, and 72 have `factionAvailableChance` below 100. Finishing the prerequisites doesn't make the project available at once. Say "research needed", not "available after N RP". See 2.5 for discovery evidence.
- **Milestones.** 36 equipment projects reach a project with a `requiredMilestone` when following `prereqs[]` alone (base data). In every case an `altPrereq` earlier in the chain offers another option, so whether the gate applies depends on the chosen route. RP totals can't express that; check the gates on the selected steps.
- **Completed at start.** Start-time records list completed projects, including early rockets and hab modules. A campaign without them recorded overstates the distance. Check what a new manual campaign seeds before relying on the figure.
- **Negative cost.** The two alien master projects use `researchCost: -1`. `View::research_cost` clamps to 0. Neither should ever be shown as free.

### Other requirements to show separately

Research alone never proves something can be built. Show what is known and applies: compatible power plant class and sufficient output for drives; mount and hull slots for weapons; `habType`, `tier`, `onePerHab`, the previous module and placement rules for hab modules. Shipyard, resources and hull limits stay out of scope.

## Typed values (3.3)

`stats.rs` returns **display strings** (`Stat.value`), drops zeros unless a field is marked `always`, and drops numbers it can't parse. Reuse its labels, units and tone, not its output. A comparison cell needs three states:

| State | Example |
| --- | --- |
| Value, including a known zero | Chemical drive required power = 0 GW |
| Missing | `40mmNoseAutocannon` has no `damage_MJ` |
| Not applicable | `emittance_mrad` on a charged particle beam |

Sort on the raw number. Missing and inapplicable sort last in both directions.

### Drives

| Column | Source and canonical unit | Better | Evidence |
| --- | --- | --- | --- |
| Thrust | `thrust_N`, N | Higher | V. Already the total for the record's thruster count. **Don't multiply by `thrusters`.** |
| Exhaust velocity | `EV_kps`, km/s | Higher | V. Same for the whole family. No conversion needed. |
| Thrust power | `thrust_N × EV_kps / 2,000,000`, GW | Neutral | V. Matches `thrustRating_GW` within rounding. |
| Required power | thrust power / `efficiency`, GW. Known 0 for `Chemical` and `NuclearSaltWater` | Neutral | V. Matches every non-zero `"req power"` above 0.05 GW within 1%. The zero is exactly those two classes. |
| Efficiency | `efficiency`, fraction | Higher | V (codex) |
| Combat thrust | `thrustCap`, multiplier | Higher | V (codex). May cost exhaust velocity, depending on game settings. |
| Drive mass | `flatMass_tons + thrust power × specificPower_kgMW`, t | Lower | R. kg/MW equals t/GW. No drive has both fields non-zero. |
| Cooling | `cooling`: Open, Closed, Calc | Neutral | V for Open and Closed. The `Calc` threshold is U. |
| Propellant | `propellant` enum, plus `perTankPropellantMaterials` shares | Neutral | V |

- **Row basis.** 89 families have x1–x6 variants and 7 pulse drives have only x1. Thrust, required power and flat mass scale with the count. Exhaust velocity, efficiency, `thrustCap`, class, propellant and project don't. Use one row per family, compare at the same thruster count, and show the count. Suggested stable key: the `x1` record.
- **`"req power"` and `thrustRating_GW` are strings the game ignores** (game-semantics §6). Use them as test oracles, after removing commas.
- **Names mislead.** `thrustRating_GW` is a power in GW. The in-game "Rating" next to thrust is a different logarithmic helper value.
- **Mass of 0 means "no separate drive mass"** (456 records have both mass fields at 0). The mass sits in the power plant. Label it that way, or the column will make those drives look free.
- **`Any_General` does not mean self-powered.** The codex text suggests it, but 109 of the 163 such records need power, including electric and pulse drives. Base "needs no power" on the class above. `powerGen: Always` also fails as a test, because pulse drives have it and still need power.

**Power plant match:** `requiredPowerPlant` equals `powerPlantClass`, or is `Any_General`, and `maxOutput_GW` covers the required power at the chosen thruster count. `Fuel_Cell` and `Molten_Salt_Core_Fission` plants match no drive by name, so they only serve `Any_General`. The codex says "most" plants work with such drives, so exceptions are U.

### Power plants

| Column | Source | Better | Evidence |
| --- | --- | --- | --- |
| Mass per power | `specificPower_tGW`, t/GW | **Lower** | V (tooltip, codex) |
| Efficiency | `efficiency`, fraction | Higher | V (codex) |
| Max output to drive | `maxOutput_GW`, GW | Higher | V (tooltip) |
| Class | `powerPlantClass` | Neutral | V |
| Crew | `crew` | Neutral | V |

- Mass isn't fixed: the plant scales to the ship's demand. `maxOutput_GW` is a limit, not the installed size. Multiplying the two gives a meaningless mass.
- Mass per power goes down to 0.00002 t/GW. Use significant digits, or late plants all show as 0.
- With an open-cycle drive, efficiency only applies to power for ship systems (V, codex). A plant can't be ranked by waste heat without a drive.
- The exact waste heat formula, `P × (1 − η)` or `P × (1 − η) / η`, is U. Check the game's power plant class before adding the column. The difference is small near η = 1 and large at 0.7.

### Radiators

| Column | Source | Better | Evidence |
| --- | --- | --- | --- |
| Mass per waste heat | `1000 / specificPower_2s_KWkg`, t/GW | **Lower** | R for the formula, V for direction and unit (tooltip) |
| Vulnerability | `vulnerability` | Lower | V (codex). The game shows it as five words; the thresholds are U. |
| Type | `radiatorType` | Neutral | V |

- Show either t/GW or kW/kg, not both. They have opposite directions. t/GW matches the game and adds up with power plants.
- **Don't recompute specific power from temperature, emissivity and specific mass.** Two-sided black-body output is 0.5 to 3.9 times the listed value, so the listed value is authoritative and the other three are background facts.
- What `collector` does in play is U.

### Batteries

| Column | Source | Better | Evidence |
| --- | --- | --- | --- |
| Capacity | `energyCapacity_GJ`, GJ | Higher | V |
| Recharge rate | `rechargeRate_GJs`, GJ/s (= GW) | Higher | V |
| Time to full | capacity / rate / 60, min | Lower | V for the unit (tooltip). Biased against large batteries; don't sort by it by default. |
| Mass | `mass_tons`, t | Lower | V |
| Energy per mass | capacity / mass, GJ/t | Higher | Derived |

Hit points (`hp`) and crew are secondary. Heat sinks are a separate template with `heatCapacity_GJ`; don't mix them into this table.

### Armor

One armor point absorbs 20 MJ at a single location (V, codex).

| Column | Source | Better | Evidence |
| --- | --- | --- | --- |
| Mass per absorbed energy | `1 / heatofVaporization_MJkg`, kg/MJ | Lower | Derived. Mass per point is proportional to it. |
| Thickness per point | `80,000 / (heatofVaporization_MJkg × density_kgm3)`, cm | Lower | V. Implies a 50 cm² spot; reproduces both columns below for all 12 records within about 1%. |
| Points to halve X-ray damage | `specialties[XRayResistance]` | **Lower** | V (tooltip). Equals `xRayHalfValue_cm` / thickness per point. |
| Points to halve baryonic damage | `specialties[BaryonicResistance]` | **Lower** | V. Equals `baryonicHalfValue_cm` / thickness per point. |
| Chipping, kinetic, laser resistance | other `specialties[]`, fraction | Higher | V. The `…Vulnerability` forms are lower-is-better; none occur in this build. |

- A specialty named `None` with value 0 is a placeholder. Skip it.
- An absent resistance is a known zero bonus, not missing data.
- Density alone has no direction: it changes thickness, not mass per point. Tons per point for a whole ship depends on the hull and facing.

### Weapons

There is no single damage field, so don't make a shared "Damage" column without a basis per class:

| Class | Damage source | Notes |
| --- | --- | --- |
| Gun | `damage_MJ` | V: equals ½·m·v² from `warheadMass_kg` and `muzzleVelocity_kps`. `40mmNoseAutocannon` lacks it. |
| Magnetic | None. Derive ½·m·v² (kg × km²/s² = MJ) | Same physics as guns. That the game computes it this way is U. |
| Plasma | `expectedDamage_MJ` | V: equals ½·m·v². `ammoMass_kg` is 0. `chargingEnergy_GJ` is an energy cost, not damage. |
| Laser | `shotPower_MJ` at the source | **An energy despite the name.** Damage at range depends on wavelength, mirror, beam quality and jitter. |
| Particle | `shotPower_MJ` at the source | Split by `heatFraction`, `xRayFraction`, `baryonFraction`. These are multipliers: they sum to 3 for five weapons, so don't show them as shares. |
| Missile | `flatDamage_MJ` where present | Missing for `Penetrator` and `Fragmentation` (31 of 57). Their damage depends on impact and must read "varies", not 0. |

- **Common columns that work:** class (from the template, not a field), `mount`, attack and defense modes, `targetingRange_km` (higher), `cooldown_s` (lower), `baseWeaponMass_tons` (lower), `crew`. Compare within a class and mount.
- **Attack and defense** are independent flags. 162 of 309 records have both.
- **Salvos:** missing `salvo_shots` appears to mean one shot (U). Whether `cooldown_s` starts after the first or last shot is U, so don't compute shots per minute or DPS yet.
- **Beams:** lower is better for `beam_quality` (M²), `jitter_Rad` and `emittance_mrad`. Neutral particle beams have only `emittance_mrad`, charged ones only `doublingRange_km` (higher).
- **Missiles:** `deltaV_kps` and `acceleration_g` match the rocket equation and `Rocket Thrust` / `ammoMass_kg` for all 57 (V). `ammoMass_kg` is the whole missile: warhead + fuel + system. The thrust key contains a space.
- `flatChipping` is shown as a fraction and assumed higher-is-better by `stats.rs` (R).
- **Default filter:** hide `RegionDefense` and `T1`–`T3BaseDefense` lasers from ship weapons. They have no mass, and the human ones have no efficiency or project.

### Hab modules

| Column | Source | Better | Evidence |
| --- | --- | --- | --- |
| Power | `power`, MW. **Positive generates, negative consumes** | Higher | R (`stats.rs`) |
| Mission control | `missionControl`. Positive provides, negative uses | Higher | R. The sign is the **opposite of hulls**, where a positive number is a cost. |
| Income | `income*_month`, per month. `incomeProjects` is project slots | Higher | R |
| Upkeep | `supportMaterials_month` plus crew upkeep | Lower | R. Use the calculation in `stats.rs`; the raw field alone understates it. |
| Base mass | `baseMass_tons`, t | Lower | R. Real mass varies by site. |
| Build time | `buildTime_Days`, days | Lower | R |
| Construction time factor | `constructionTimeModifier` | Lower | R. 1 is neutral, not a bonus. |
| Mining output | `miningModifier` | Higher | R. 0 on ordinary modules means not applicable. |
| Research bonus | `techBonuses[]`, fraction per category | Higher | R. Often with diminishing returns, so don't sum across modules. |

- **Group before comparing.** One table for all modules is mostly empty cells. Start with function (power, mining, research, defense and so on), then `tier` and `habType`.
- **Upgrades:** 82 modules have `upgradesFromName`, always exactly one tier higher. Where both have projects, the upgrade's project always requires the base module's project through mandatory prerequisites (V). Adding both as goals therefore costs nothing extra. Whether the higher tier can be built without the lower module is U.
- **Special rules** (`specialRules`, `specialRulesValue`) carry much of a module's worth and are not comparable numbers. The value's unit depends on the rule. Show them as text.
- **Site-dependent values:** solar output, solar mirrors, gravity-scaled cost and radiation shielding. Label listed values as base values.

## Spoilers

Existing policy is in `spoilers.rs`: human research stays visible, alien-only items are hidden, and classification ignores the selected faction.

- **Use the spoiler set, not names.** Eight alien items lack "alien" in their name: the radiators `DiamondoidSpike` and `ExoticTendril`, and six missile records. They are hidden only through their project. `ExoticSpike` and `ExoticArmor` are human and stay visible.
- **Take the set from `Backend::spoilers`**, which removes the faction from the scope. Classifying a faction-scoped view directly would lose that link, because the alien project is filtered out.
- **Filter before aggregating.** Hidden rows must not affect counts, minimum and maximum, "best" highlights, empty filter options (`AlienSpike` is a radiator type) or "also unlocked by this project".
- **Pinned items** need rechecking when spoilers are switched off. Use a generic message and don't name the item.
- **Visible is not the same as discovered.** Human research that follows from alien contact is shown by policy today. In imported campaigns, the discovery rules of 2.5 should also cover route previews, blockers and error text.
- This document names a few alien records for implementers. Don't reuse those names in screenshots or public notes.

## Cases for tests

Express these as **synthetic** fixtures in CI. The named records are for data-dependent tests, which skip when no extracted data is present.

| Case | Record | Expect |
| --- | --- | --- |
| Direct unlock, whole family | `GridDrivex1`–`x6` | One project, one goal, one row |
| Alternative in the route | `Project_GridDrive` | `prereqs[0]` or `altPrereq0`; the choice comes from the planner |
| Shared project | `Project_Warships` | Goal added once; the other unlocked items are listed |
| Two families, one project | `Project_Liquid-FuelRockets` | Second family reads "already in plan" |
| Already completed | `Project_Solid-FuelSpaceRockets`, completed at the modern start | 0 RP left, marked complete, not "no research" |
| No research | `SteelArmor`, `AluminumFin` | `NoResearch`, no goal button |
| Unknown | `T1BaseIRLaser` | `Unknown`, never `NoResearch` |
| Not buildable | `DestroyedModule11` | `NotBuildable`, hidden by default |
| Other faction | `DeepSpaceTelescope`, faction other than `EscapeCouncil` | `Unavailable`, never `NoResearch` |
| Disabled | `Resistojetx1` | Absent from the catalog |
| Hidden | `DiamondoidSpike` | Hidden with spoilers off, in rows, counts and filters |
| Scenario cost | `Project_RailCannonMk1`, modern and 2003 | Different RP |
| Large number | `AdvancedOrionDrivex1` | 1,440 GW required, not missing |
| Known zero | `ApexSolidRocketx1` | 0 GW required, sorts as zero |
| Thruster scaling | `ApexSolidRocketx1` and `x6` | Six times the thrust and mass, same exhaust velocity |
| `Any_General` with demand | `PlasmaWaveDrivex5` | About 0.29 GW, any reactor |
| Opposite directions | Any two plants and two radiators | Lower t/GW wins in both |
| Armor direction | `SteelArmor` and `NanotubeArmor`, X-ray | Steel needs fewer points |
| Missing damage | Any `Penetrator` missile | "Varies", sorts last both ways |

## Existing issues found

Not changed here. Both are in `apps/tech-tree/src-tauri/src/stats.rs` and affect today's wiki.

1. **Required power disappears for powerful drives.** The number parser rejects thousands separators, so 92 drives silently lose the "Required power" stat. The existing test covers only a small value. Deriving the value, or removing commas, fixes it.
2. **Armor half-value points have the wrong tone.** `armor` treats every specialty except `…Vulnerability` as higher-is-better and describes the X-ray and baryonic entries as absolute armor points. Both should be lower-is-better.

## Open checks

Each needs a look at the game code or a comparison with the in-game ship designer:

- Whether a missing `requiredProjectName` always means available from the start, and what unlocks region and base defense lasers
- Waste heat formula, and the exhaust velocity threshold for `cooling: Calc`
- Which power plants `Any_General` excludes, if any
- Weapon cadence with salvos, default `salvo_shots`, magnetic gun damage, beam damage at range
- Vulnerability word thresholds and the effect of `collector`
- Whether hab modules can skip upgrade steps

## Suggested order

1. Unlock resolver with the typed results above, tested on synthetic data (3.2).
2. Drive rows per family with derived power (3.3), then the comparison UI (3.4).
3. Power plants and radiators, joined by t/GW. Leave waste heat out until its formula is confirmed.
4. Batteries and armor: small, and complete with the fields above.
5. Weapons per class. Hab modules last, grouped by function.
