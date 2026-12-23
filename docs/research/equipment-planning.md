# Equipment unlocks and typed stats

Preparation for roadmap items 3.2–3.5 (equipment unlocks, drive comparison, then further categories).

**Evidence.** Game build `1.0.53b` (Steam build 25216249): the locally extracted templates and English strings, this repository's code, and [game-semantics.md](game-semantics.md). The typed tables in `ti_data::equipment` name the game members they follow. Where this document relies on those names it says **R**, because the game code was not decompiled again to check them. Counts are raw base-layer records of this build, including disabled ones unless stated. Recheck them after a game update.

| Mark | Meaning |
| --- | --- |
| **V** | Verified: a numeric identity over all relevant records, a game string that states the meaning, or a code path in this repo |
| **R** | Taken from repo code or docs that cite the game code. Not independently rechecked |
| **U** | Unverified. Don't build a claim or a sort on it until the listed check is done |

## Read this first

1. The only field that says what unlocks a part or module is its own `requiredProjectName`. It points **from the item to the project**. Each item has at most one. Alternative routes exist only among the project's prerequisites.
2. An empty result from `View::unlocked_by` does not mean "no research required". It is also empty when the project is locked to another faction or absent from the scenario.
3. A missing `requiredProjectName` has three meanings: starting equipment, a defense whose unlock is modelled elsewhere, or a wreck that can't be built.
4. Don't use `"req power"`. The game ignores it, it lists a demand for pulse drives that power themselves, and 92 of 541 drives store it with thousands separators (`"1,440.000"`). Derive it instead (see [Drives](#drives)).
5. Armor `XRayResistance` and `BaryonicResistance` are "points to halve damage". **Lower is better**, despite the name. The other specialties are damage multipliers: 0.75 is a resistance of 25%, not 75%.
6. `specificPower_*` changes direction with the category: lower is better for power plants (t/GW), higher is better for radiators (kW/kg).

## Disputed claims

Earlier notes and the typed tables disagreed on these points. Each was checked against the extracted records and strings.

| Claim | Verdict | Evidence |
| --- | --- | --- |
| Pulse drives power themselves, although `"req power"` lists a demand | Accepted, R | The tables cite `TIDriveTemplate.selfPowered`. The data fits: `powerGen` is `Always` for exactly the chemical, nuclear salt water and pulse drives. The research leading to each of the 7 pulse drives includes no plant above 0.2 GW, while the strings ask for 1.9 to 1,440 GW. |
| Drives marked `Any_General` are self-powered (codex) | **Rejected** | Too broad. 102 of the 163 records are electric drives with a real demand. Only the 61 chemical, salt water and pulse records are self-powered. |
| Numbers in strings can be grouped | Accepted, V | 92 `"req power"` and 101 `thrustRating_GW` values contain commas. No other numeric field of the equipment templates is a string. |
| Armor specialties multiply damage | Accepted, R | The tables cite `GetSpecialtyModifiers`. The strings only say "bonus resistance", and every listed value is 0.75, so the data can't tell 25% from 75%. |
| Fewer halving points are better | Accepted, V | Tooltip: "Points to halve X-ray damage" |
| One armor point is `80,000 / (heat × density)` cm thick (this document) | **Rejected** | Five times too thin. 400,000 reproduces both halving columns of all 12 records within rounding. |
| Molten salt plants run solid and liquid core drives | Accepted, V | Both plant descriptions: "supports solid- or liquid-core drives". Not the reverse, and not gas core drives. |
| Gun, magnetic and plasma damage is ½·m·v² | Accepted, V | Matches all 7 listed gun values and all 16 plasma values. The codex says the same of magnetic weapons, which list no damage. |
| Missile damage is the warhead plus kinetic energy | Accepted in part | Kinetic damage is V for penetrators (codex). The formula at full delta-v and the 0.1 share for explosive warheads are R. |
| Missile damage "varies", so show no number (this document) | **Rejected** | A reference value at full delta-v compares missiles fairly, if it is labelled that way. |
| `requiredProjectName` names a project, never a tech | Accepted, R | game-semantics §6. Every value resolves to a project, and no name exists as both. |
| An item without a project is buildable from the start | Accepted, R, with exceptions | See [Coverage](#coverage). |
| `Calc` cooling depends on exhaust velocity (this document) | **Rejected** | It depends on propellant flow (R): open from 3 kg/s per thruster. |
| A missing `salvo_shots` means one shot, and the cooldown runs between salvos | Accepted: V that the cooldown can't start at the first shot, R for the rest | For 37 weapons, `intraSalvoCooldown_s × (shots − 1)` is longer than `cooldown_s`, so the next salvo would be due before the last one ends. A tooltip also says "Inter-salvo Cooldown". The tables cite `TIShipWeaponTemplate.averageCooldown_s` for the exact formula. `salvo_shots` and `intraSalvoCooldown_s` always occur together, and no record lists a salvo of 1. |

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

An item without a project is buildable from the start (R: `FactionCanBuild`, cited in `equipment/unlock.rs`). Exceptions:

- Wrecks and other `noBuild` modules are never buildable.
- Region and base defense lasers are assigned by the game, not chosen. The effects `Effect_*LaserDefenses` set their type and wavelength.
- The alien faction can't build ship parts without a project.
- Human factions can't build modules marked `alienModule`, and aliens can build only those.

### Resolving a route

Return a typed result, not an optional project:

| Result | Condition |
| --- | --- |
| `Starting` | Item exists in the scenario, field missing or empty, and it isn't one of the exceptions above |
| `Route` | Project exists in the scope and `ResearchGraph::is_obtainable` is true |
| `Route` with `alternatives` | Same, and the chain contains an open alternative group. 77 of the 355 projects have `altPrereq0` directly in the base data; others inherit one from an ancestor. |
| `Unavailable` | Project exists in the scenario but the faction can't get it, it is not obtainable, or it is handed out instead of researched. Also equipment of the other side (alien or human) |
| `NotBuildable` | `noBuild` or `destroyed` |
| `Unknown` | Field is set but no record resolves, or the item is a region or base defense laser |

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
| Missing | The drive class is unknown, so its required power is too |
| Not applicable | `emittance_mrad` on a charged particle beam |

Sort on the raw number. Missing and inapplicable sort last in both directions.

### Drives

| Column | Source and canonical unit | Better | Evidence |
| --- | --- | --- | --- |
| Thrust | `thrust_N`, N | Higher | V. Already the total for the record's thruster count. **Don't multiply by `thrusters`.** |
| Exhaust velocity | `EV_kps`, km/s | Higher | V. Same for the whole family. No conversion needed. |
| Thrust power | `thrust_N × EV_kps / 2,000,000`, GW | Neutral | V. Matches `thrustRating_GW` within rounding. |
| Required power | thrust power / `efficiency`, GW. Known 0 for `Chemical`, `NuclearSaltWater`, `Fission_Pulse` and `Fusion_Pulse` | Neutral | V for the formula: matches every non-zero `"req power"` above 0.05 GW within 1%. R for the zero of pulse drives, where the string differs. No record uses `Fusion_Pulse`. |
| Efficiency | `efficiency`, fraction | Higher | V (codex) |
| Combat thrust | `thrustCap`, multiplier | Higher | V (codex). May cost exhaust velocity, depending on game settings. |
| Drive mass | `flatMass_tons + thrust power × specificPower_kgMW`, t | Lower | R. kg/MW equals t/GW. No drive has both fields non-zero. |
| Cooling | `cooling`: Open, Closed, Calc | Neutral | V for Open and Closed. R for `Calc`: open from 3 kg/s of propellant per thruster, `thrust_N / thrusters / (EV_kps × 1000)`. All pulse drives in this build list Open. |
| Propellant | `propellant` enum, plus `perTankPropellantMaterials` shares | Neutral | V |

- **Row basis.** 89 families have x1–x6 variants and 7 pulse drives have only x1. Thrust, required power and flat mass scale with the count. Exhaust velocity, efficiency, `thrustCap`, class, propellant and project don't. Use one row per family, compare at the same thruster count, and show the count. Suggested stable key: the `x1` record.
- **`"req power"` and `thrustRating_GW` are strings the game ignores** (game-semantics §6). Use them as test oracles, after removing commas, but not `"req power"` for pulse drives.
- **Names mislead.** `thrustRating_GW` is a power in GW. The in-game "Rating" next to thrust is a different logarithmic helper value.
- **Mass of 0 means "no separate drive mass"** (456 records have both mass fields at 0). The mass sits in the power plant. Label it that way, or the column will make those drives look free.
- **`Any_General` does not mean self-powered.** The codex text suggests it, but 102 of the 163 such records are electric drives that need power. Base "needs no power" on the class above. `powerGen: Always` marks the same drives in this build, but it describes backup power for the ship, so don't rely on it.

**Power plant match:** `requiredPowerPlant` equals `powerPlantClass`, or is `Any_General`, and `maxOutput_GW` covers the required power at the chosen thruster count. `Molten_Salt_Core_Fission` plants also run `Solid_Core_Fission` and `Liquid_Core_Fission` drives (V). `Fuel_Cell` plants match no drive by name, so they only serve `Any_General`. `Any_Magnetic_Confinement_Fusion` accepts mirrored, toroid and hybrid plants (R), but no drive in this build asks for it. The codex says "most" plants work with self-powered drives. The tables accept all of them (R).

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
| Thickness per point | `400,000 / (heatofVaporization_MJkg × density_kgm3)`, cm | Lower | V. This is 20 MJ on a 50 cm² spot. It reproduces both columns below for all 12 records within rounding. |
| Points to halve X-ray damage | `specialties[XRayResistance]` | **Lower** | V (tooltip). Equals `xRayHalfValue_cm` / thickness per point. |
| Points to halve baryonic damage | `specialties[BaryonicResistance]` | **Lower** | V. Equals `baryonicHalfValue_cm` / thickness per point. |
| Chipping, kinetic, laser resistance | `1 − specialties[…]`, fraction | Higher | R. The listed value multiplies the damage. The strings also have `…Vulnerability` forms (lower is better), but no record uses them, so their scale is U. |

- A specialty named `None` with value 0 is a placeholder. Skip it.
- An absent resistance is a known zero bonus, not missing data.
- Density alone has no direction: it changes thickness, not mass per point. Tons per point for a whole ship depends on the hull and facing.

### Weapons

There is no single damage field, so don't make a shared "Damage" column without a basis per class:

| Class | Damage source | Notes |
| --- | --- | --- |
| Gun | `damage_MJ` | V: equals ½·m·v² from `warheadMass_kg` and `muzzleVelocity_kps`. `40mmNoseAutocannon` lacks it, so derive the value for all guns. |
| Magnetic | None. Derive ½·m·v² (kg × km²/s² = MJ) | V: the codex bases the damage of all gun-type weapons, magnetic ones included, on kinetic energy at impact. The derived value is for muzzle velocity against a target at rest. |
| Plasma | `expectedDamage_MJ` | V: equals ½·m·v². `ammoMass_kg` is 0. `chargingEnergy_GJ` is an energy cost, not damage. |
| Laser | `shotPower_MJ` at the source | **An energy despite the name.** Damage at range depends on wavelength, mirror, beam quality and jitter. |
| Particle | `shotPower_MJ` at the source | Split by `heatFraction`, `xRayFraction`, `baryonFraction`. These are multipliers: they sum to 3 for five weapons, so don't show them as shares. |
| Missile | `flatDamage_MJ` plus a share of ½·m·`deltaV_kps`² | R. The share is 1 for `Penetrator` and `Fragmentation` (31 of 57, no `flatDamage_MJ`), 0.1 for `Explosive`, and 0 for nuclear and antimatter warheads. Label it as a reference at full delta-v: the real impact speed varies. |

- **Common columns that work:** class (from the template, not a field), `mount`, attack and defense modes, `targetingRange_km` (higher), `cooldown_s` (lower), `baseWeaponMass_tons` (lower), `crew`. Compare within a class and mount.
- **Attack and defense** are independent flags. 162 of 309 records have both.
- **Salvos:** missing `salvo_shots` means one shot, and the average time per shot is `(cooldown_s + intraSalvoCooldown_s × (shots − 1)) / shots` (R). The game's "launch missile salvo" order is something else: it fires 25% of the magazine (V, string). Don't derive DPS, because hits, chipping and range aren't modelled.
- **Beams:** lower is better for `beam_quality` (M²), `jitter_Rad` and `emittance_mrad`. Neutral particle beams have only `emittance_mrad`, charged ones only `doublingRange_km` (higher).
- **Missiles:** `deltaV_kps` and `acceleration_g` match the rocket equation and `Rocket Thrust` / `ammoMass_kg` for all 57 (V). `ammoMass_kg` is the whole missile: warhead + fuel + system. The thrust key contains a space.
- `flatChipping` is the share of the damage that wears armor down instead of being absorbed by it (V, codex). It is a trade-off, so it has no better direction.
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
| No research | `SteelArmor`, `AluminumFin` | `Starting`, no goal button |
| Unknown | `T1BaseIRLaser` | `Unknown`, never `Starting` |
| Not buildable | `DestroyedModule11` | `NotBuildable`, hidden by default |
| Other faction | `DeepSpaceTelescope`, faction other than `EscapeCouncil` | `Unavailable`, never `Starting` |
| Disabled | `Resistojetx1` | Absent from the catalog |
| Hidden | `DiamondoidSpike` | Hidden with spoilers off, in rows, counts and filters |
| Scenario cost | `Project_RailCannonMk1`, modern and 2003 | Different RP |
| Large number | `HelionNovaTorchx1` | 3,180 GW required, not missing |
| Self-powered pulse drive | `AdvancedOrionDrivex1` | 0 GW required, although the string says 1,440 |
| Molten salt plant | `MoltenSaltFissionReactorI` with a solid core drive | Fits, if the output suffices |
| Armor resistance | `BoronCarbideArmor`, kinetic | 25% |
| Known zero | `ApexSolidRocketx1` | 0 GW required, sorts as zero |
| Thruster scaling | `ApexSolidRocketx1` and `x6` | Six times the thrust and mass, same exhaust velocity |
| `Any_General` with demand | `PlasmaWaveDrivex5` | About 0.29 GW, any reactor |
| Opposite directions | Any two plants and two radiators | Lower t/GW wins in both |
| Armor direction | `SteelArmor` and `NanotubeArmor`, X-ray | Steel needs fewer points |
| Derived damage | Any `Penetrator` missile | Kinetic energy at full delta-v, labelled as a reference |

## Wiki stats

The wiki takes these values from the comparison tables, so both show the same numbers: required power, thrust power and `Calc` cooling of drives, armor specialties, and gun and magnetic gun damage. This fixed three errors:

1. Required power was missing for the 92 drives with grouped numbers, and thrust power for 101. Pulse drives showed a demand they don't have.
2. Armor resistances showed 75% instead of 25%, and more halving points counted as better.
3. Magnetic guns and `40mmNoseAutocannon` showed no damage.

For missiles, the wiki shows only the listed warhead damage, under that name.

## Open checks

Each needs a look at the game code or a comparison with the in-game ship designer:

- Everything marked R in [Disputed claims](#disputed-claims). The armor multipliers come first: the in-game armor tooltip should read 25%, and nothing in the data confirms it.
- Waste heat formula
- Which power plants `Any_General` excludes, if any
- The scale of `…Vulnerability` armor specialties, if a later build uses them
- Beam damage at range
- Vulnerability word thresholds and the effect of `collector`
- Whether hab modules can skip upgrade steps

## Suggested order

1. Unlock resolver with the typed results above, tested on synthetic data (3.2).
2. Drive rows per family with derived power (3.3), then the comparison UI (3.4).
3. Power plants and radiators, joined by t/GW. Leave waste heat out until its formula is confirmed.
4. Batteries and armor: small, and complete with the fields above.
5. Weapons per class. Hab modules last, grouped by function.
