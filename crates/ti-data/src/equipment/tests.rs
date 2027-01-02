use std::collections::HashSet;

use serde_json::{Value, json};

use super::*;
use crate::dataset::Dataset;
use crate::scenario::META;
use crate::test_support::{dataset, id, scenario};
use crate::view::Scope;

const DRIVE: &str = "TIDriveTemplate";
const PLANT: &str = "TIPowerPlantTemplate";
const LASER: &str = "TILaserWeaponTemplate";

fn all(_: EntityId) -> bool {
    true
}

/// `base` with the fields of `extra` added or replaced.
fn with(base: Value, extra: Value) -> Value {
    let mut out = base;
    for (k, v) in extra.as_object().unwrap() {
        out[k] = v.clone();
    }
    out
}

fn drive(family: &str, n: u32, extra: Value) -> Value {
    let base = json!({
        "dataName": format!("{family}x{n}"), "thrusters": n, "thrust_N": 1000 * n, "EV_kps": 40, "efficiency": 0.5,
        "flatMass_tons": 10 * n, "specificPower_kgMW": 0, "thrustCap": 2, "driveClassification": "Electromagnetic",
        "requiredPowerPlant": "Any_General", "propellant": "Hydrogen", "cooling": "Calc", "requiredProjectName": "P",
    });
    with(base, extra)
}

/// One scenario with the given templates, plus projects and factions for unlocks.
fn data(templates: &[(&str, Vec<Value>)], strings: Value) -> Dataset {
    let mut t = vec![
        (META, vec![scenario("SA", 1, &["A"], None), scenario("SB", 2, &["B"], None)]),
        (
            model::TECH,
            vec![
                json!({"dataName": "T", "researchCost": 10}),
                json!({"dataName": "T2", "researchCost": 10}),
                json!({"dataName": "SameName", "researchCost": 10}),
            ],
        ),
        (
            model::PROJECT,
            vec![
                json!({"dataName": "P", "researchCost": 10, "prereqs": ["T"]}),
                json!({"dataName": "Alt", "researchCost": 10, "prereqs": ["T"], "altPrereq0": "T2"}),
                json!({"dataName": "AfterAlt", "researchCost": 10, "prereqs": ["Alt"]}),
                json!({"dataName": "Locked", "researchCost": 10, "factionPrereq": ["F1"]}),
                json!({"dataName": "NeedsLocked", "researchCost": 10, "prereqs": ["Locked"]}),
                json!({"dataName": "Master", "researchCost": -1}),
                json!({"dataName": "OnlyB", "researchCost": 10, "scenarioTags": ["B"]}),
                json!({"dataName": "Off", "researchCost": 10, "disable": true}),
            ],
        ),
        (
            model::FACTION,
            vec![
                json!({"dataName": "F1"}),
                json!({"dataName": "F2"}),
                json!({"dataName": "Aliens", "isAlien": true}),
            ],
        ),
    ];
    t.extend(templates.iter().cloned());
    dataset(&t, strings)
}

fn table(ds: &Dataset, category: EquipmentCategory) -> EquipmentTable {
    ds.overview().equipment(&Texts::load(ds, "en").unwrap(), category, &all)
}

fn names(rows: &[&EquipmentRow]) -> Vec<String> {
    rows.iter().map(|r| r.key.split(':').nth(1).unwrap().to_string()).collect()
}

/// The value of `column` for the item called `name`.
fn cell(t: &EquipmentTable, name: &str, column: &str) -> Cell {
    let row = t.rows.iter().find(|r| r.key.ends_with(&format!(":{name}"))).expect(name);
    t.cell(row, column, None).expect(column)
}

#[track_caller]
fn assert_close(cell: Cell, expected: f64) {
    let v = cell.value().unwrap_or_else(|| panic!("{cell:?} instead of {expected}"));
    assert!((v - expected).abs() <= 1e-9 * expected.abs().max(1.0), "{v} instead of {expected}");
}

#[test]
fn unlock_results_are_explicit() {
    let armor = |name: &str, project: Value| json!({"dataName": name, "requiredProjectName": project});
    let ds = data(
        &[
            (
                "TIShipArmorTemplate",
                vec![
                    json!({"dataName": "None"}),
                    armor("Empty", json!("")),
                    armor("Direct", json!("P")),
                    armor("Alternative", json!("Alt")),
                    armor("Inherited", json!("AfterAlt")),
                    armor("Locked", json!("Locked")),
                    armor("NeedsLocked", json!("NeedsLocked")),
                    armor("Master", json!("Master")),
                    armor("Typo", json!("Nope")),
                    // A tech of that name is no unlock: the game looks up a project.
                    armor("Tech", json!("SameName")),
                    armor("Off", json!("Off")),
                    armor("Broken", json!(3)),
                    with(armor("OnlyA", json!("OnlyB")), json!({"scenarioTags": ["A"]})),
                    armor("Both", json!("OnlyB")),
                    json!({"dataName": "Disabled", "disable": true}),
                ],
            ),
            (LASER, vec![json!({"dataName": "Base", "mount": "T1BaseDefense"})]),
            (
                model::HAB_MODULE,
                vec![
                    json!({"dataName": "Wreck", "destroyed": true, "noBuild": true}),
                    json!({"dataName": "NoBuild", "noBuild": true, "requiredProjectName": "P"}),
                    json!({"dataName": "Alien", "alienModule": true, "requiredProjectName": "P"}),
                    // Leads to a project; is not unlocked by it.
                    json!({"dataName": "Telescope", "unlocksProjectName": "P"}),
                ],
            ),
        ],
        json!({}),
    );
    let project = |n: &str| id(&ds, model::PROJECT, n);
    let route = |n, alternatives| EquipmentUnlock::Route {
        project: project(n),
        alternatives,
    };
    let unavailable = |n: Option<&str>, reason| EquipmentUnlock::Unavailable {
        project: n.map(project),
        reason,
    };
    let in_scope = |scope, template, n| ds.view(scope).equipment_unlock(id(&ds, template, n));
    let armor_in = |scope, n| in_scope(scope, "TIShipArmorTemplate", n);
    let armor = |n| armor_in(Scope::OVERVIEW, n).unwrap();
    let hab = |n| in_scope(Scope::OVERVIEW, model::HAB_MODULE, n).unwrap();
    let missing = |n: &str| EquipmentUnlock::Unknown(UnknownReason::MissingProject(n.into()));

    assert_eq!(armor("None"), EquipmentUnlock::Starting);
    assert_eq!(armor("Empty"), EquipmentUnlock::Starting);
    assert_eq!(armor("Direct"), route("P", false));
    assert_eq!(armor("Alternative"), route("Alt", true));
    assert_eq!(armor("Inherited"), route("AfterAlt", true));
    assert_eq!(armor("Master"), unavailable(Some("Master"), UnavailableReason::NotResearchable));
    assert_eq!(armor("Typo"), missing("Nope"));
    assert_eq!(armor("Tech"), missing("SameName"));
    assert_eq!(armor("Off"), EquipmentUnlock::Unknown(UnknownReason::NotInScenario(project("Off"))));
    assert_eq!(armor("Broken"), EquipmentUnlock::Unknown(UnknownReason::InvalidField));
    assert_eq!(armor_in(Scope::OVERVIEW, "Disabled"), None);
    assert_eq!(in_scope(Scope::OVERVIEW, model::PROJECT, "P"), None);

    // Scenarios: the overview needs one that has both the item and the project.
    let elsewhere = EquipmentUnlock::Unknown(UnknownReason::NotInScenario(project("OnlyB")));
    let scope = |n| Scope::scenario(ds.scenario_by_name(n).unwrap().idx);
    assert_eq!(armor("OnlyA"), elsewhere);
    assert_eq!(armor("Both"), route("OnlyB", false));
    assert_eq!(armor_in(scope("SA"), "Both"), Some(elsewhere));
    assert_eq!(armor_in(scope("SB"), "Both"), Some(route("OnlyB", false)));
    assert_eq!(armor_in(scope("SB"), "OnlyA"), None);

    // Factions
    let faction = |n| Scope::OVERVIEW.with_faction(id(&ds, model::FACTION, n));
    assert_eq!(armor_in(faction("F1"), "Locked"), Some(route("Locked", false)));
    assert_eq!(
        armor_in(faction("F2"), "Locked"),
        Some(unavailable(Some("Locked"), UnavailableReason::OtherFaction))
    );
    assert_eq!(
        armor_in(faction("F2"), "NeedsLocked"),
        Some(unavailable(Some("NeedsLocked"), UnavailableReason::Unobtainable))
    );
    assert_eq!(armor_in(faction("Aliens"), "None"), Some(unavailable(None, UnavailableReason::OtherSide)));
    assert_eq!(
        in_scope(faction("F1"), model::HAB_MODULE, "Alien"),
        Some(unavailable(Some("P"), UnavailableReason::OtherSide))
    );

    assert_eq!(hab("Wreck"), EquipmentUnlock::NotBuildable);
    assert_eq!(hab("NoBuild"), EquipmentUnlock::NotBuildable);
    assert_eq!(hab("Telescope"), EquipmentUnlock::Starting);
    assert_eq!(
        in_scope(Scope::OVERVIEW, LASER, "Base"),
        Some(EquipmentUnlock::Unknown(UnknownReason::DefenseMount))
    );

    // Only a verified route offers a goal.
    assert_eq!(armor("Direct").goal(), Some(project("P")));
    for unlock in [armor("Master"), armor("Typo"), armor("None"), hab("Wreck")] {
        assert_eq!(unlock.goal(), None);
    }
    // Wrecks and defense lasers are not in the tables.
    assert_eq!(
        names(&table(&ds, EquipmentCategory::HabModule).select(&Default::default())),
        ["Alien", "Telescope"]
    );
    assert!(table(&ds, EquipmentCategory::Laser).rows.is_empty());
}

#[test]
fn drive_families_share_a_row_and_keep_the_thruster_basis() {
    let ds = data(
        &[(
            DRIVE,
            vec![
                drive("Grid", 2, json!({})),
                drive("Grid", 1, json!({})),
                drive("Single", 1, json!({})),
                // Same name pattern, other project: not the same purchase.
                drive("Grid", 3, json!({"requiredProjectName": "Alt"})),
                drive("Off", 1, json!({"disable": true})),
                // The count contradicts the name.
                drive("Odd", 2, json!({"thrusters": 4})),
            ],
        )],
        json!({
            "TIDriveTemplate.displayName.Gridx1": "Grid Drive ×1",
            "TIDriveTemplate.displayName.Gridx2": "Grid Drive ×2",
            "TIDriveTemplate.displayName.Singlex1": "Single Drive",
        }),
    );
    let t = table(&ds, EquipmentCategory::Drive);
    let rows = t.select(&Default::default());
    assert_eq!(names(&rows), ["Gridx1", "Singlex1", "Gridx3", "Oddx2"]);
    let grid = rows[0];
    assert_eq!((grid.name.as_str(), grid.key.as_str()), ("Grid Drive", "TIDriveTemplate:Gridx1"));
    assert_eq!(
        grid.variants.iter().map(|v| (v.thrusters, v.name.as_str())).collect::<Vec<_>>(),
        [(1, "Grid Drive ×1"), (2, "Grid Drive ×2")]
    );
    assert_eq!(rows[1].name, "Single Drive");

    // The listed thrust and flat mass are totals: never multiplied by the count.
    for (n, thrust, mass, power) in [(1, 1000.0, 10.0, 0.04), (2, 2000.0, 20.0, 0.08)] {
        let at = |c| t.cell(grid, c, Some(n)).unwrap();
        assert_close(at("thrust"), thrust);
        assert_close(at("mass"), mass);
        assert_close(at("requiredPower"), power);
        assert_close(at("exhaustVelocity"), 40.0);
    }
    assert_eq!(t.cell(rows[1], "thrust", Some(2)), Some(Cell::NotApplicable));
    assert_eq!(t.cell(grid, "nope", None), None);

    let unlocked = ds.overview().equipment_unlocked_by(id(&ds, model::PROJECT, "P"), &all);
    assert_eq!(unlocked, [rows[0].id, rows[1].id, rows[3].id]);
}

#[test]
fn drive_power_is_derived_like_the_game_does() {
    let ds = data(
        &[
            (
                DRIVE,
                vec![
                    // 1,440 GW: the string has a thousands separator and is not used.
                    drive("Big", 1, json!({"thrust_N": 72_000_000, "efficiency": 1, "req power": "1,440.000"})),
                    drive("Chemical", 1, json!({"driveClassification": "Chemical"})),
                    // The string claims a demand, the game doesn't.
                    drive("Pulse", 1, json!({"driveClassification": "Fission_Pulse", "req power": "336.800"})),
                    drive("SaltWater", 1, json!({"driveClassification": "NuclearSaltWater"})),
                    drive("NoEfficiency", 1, json!({"efficiency": null})),
                    drive("ZeroEfficiency", 1, json!({"efficiency": 0})),
                    drive("NewClass", 1, json!({"driveClassification": "Warp"})),
                    drive("ByPower", 1, json!({"flatMass_tons": 0, "specificPower_kgMW": 500})),
                ],
            ),
            (
                PLANT,
                vec![
                    json!({"dataName": "Small", "powerPlantClass": "Fuel_Cell", "maxOutput_GW": 0.01}),
                    json!({"dataName": "Large", "powerPlantClass": "Fuel_Cell", "maxOutput_GW": 1440}),
                    json!({"dataName": "NoOutput", "powerPlantClass": "Fuel_Cell"}),
                ],
            ),
        ],
        json!({}),
    );
    let t = table(&ds, EquipmentCategory::Drive);
    let power = |n| cell(&t, n, "requiredPower");
    assert_close(power("Bigx1"), 1440.0);
    for n in ["Chemicalx1", "Pulsex1", "SaltWaterx1"] {
        assert_eq!(power(n), Cell::Value(0.0), "{n}");
    }
    for n in ["NoEfficiencyx1", "ZeroEfficiencyx1", "NewClassx1"] {
        assert_eq!(power(n), Cell::Missing, "{n}");
    }
    // 0.02 GW × 500 t/GW
    assert_close(cell(&t, "ByPowerx1", "mass"), 10.0);

    // Known zeros sort as zeros, missing values last both ways.
    let last = ["NoEfficiencyx1", "ZeroEfficiencyx1", "NewClassx1"];
    for (order, first) in [(SortOrder::Ascending, "Chemicalx1"), (SortOrder::Descending, "Bigx1")] {
        let mut rows = t.select(&Default::default());
        assert!(t.sort(&mut rows, "requiredPower", order, None));
        let sorted = names(&rows);
        assert_eq!(sorted[0], first);
        assert_eq!(sorted[5..], last);
    }
    assert!(!t.sort(&mut t.select(&Default::default()), "nope", SortOrder::Ascending, None));

    let plants = |n| ds.overview().drive_power_plants(id(&ds, DRIVE, n), &all);
    let plant = |n| id(&ds, PLANT, n);
    assert_eq!(plants("Bigx1"), Some(vec![plant("Large")]));
    assert_eq!(plants("Pulsex1"), Some(vec![plant("Small"), plant("Large")]));
    assert_eq!(plants("NewClassx1"), None);
}

#[test]
fn power_plant_classes() {
    let fits = power_plant_class_fits;
    assert!(fits("Any_General", "Fuel_Cell"));
    assert!(fits("Solid_Core_Fission", "Molten_Salt_Core_Fission") && fits("Liquid_Core_Fission", "Molten_Salt_Core_Fission"));
    assert!(!fits("Gas_Core_Fission", "Molten_Salt_Core_Fission") && !fits("Molten_Salt_Core_Fission", "Solid_Core_Fission"));
    assert!(fits("Any_Magnetic_Confinement_Fusion", "Toroid_Magnetic_Confinement_Fusion"));
    assert!(!fits("Any_Magnetic_Confinement_Fusion", "Z_Pinch_Fusion"));
    assert!(fits("Z_Pinch_Fusion", "Z_Pinch_Fusion") && !fits("Z_Pinch_Fusion", "Fuel_Cell"));
}

#[test]
fn cooling_follows_the_mass_flow_per_thruster() {
    let ds = data(
        &[(
            DRIVE,
            vec![
                // 40 km/s: 120 kN are 3 kg/s
                drive("Open", 1, json!({"thrust_N": 120_000})),
                drive("Closed", 2, json!({"thrust_N": 200_000})),
                drive("Listed", 1, json!({"cooling": "Open"})),
                drive("Pulse", 1, json!({"driveClassification": "Fission_Pulse"})),
                drive("Odd", 1, json!({"cooling": "Steam"})),
            ],
        )],
        json!({}),
    );
    let t = table(&ds, EquipmentCategory::Drive);
    let with = |v| names(&t.select(&EquipmentFilter::default().with("cooling", v)));
    assert_eq!(with("open"), ["Openx1", "Listedx1", "Pulsex1"]);
    assert_eq!(with("closed"), ["Closedx2"]);
}

#[test]
fn grouped_numbers() {
    for (text, expected) in [
        ("1,440.000", Some(1440.0)),
        ("0.290", Some(0.29)),
        ("-12,345,678", Some(-12345678.0)),
        ("1440", Some(1440.0)),
        ("1,44", None),
        ("1440,000", None),
        (",440", None),
        ("1,440.", None),
        ("1.440,5", None),
        ("inf", None),
        ("", None),
    ] {
        assert_eq!(parse_grouped_number(text), expected, "{text:?}");
    }
}

#[test]
fn power_and_heat_columns() {
    let ds = data(
        &[
            (
                PLANT,
                vec![json!({"dataName": "Late", "specificPower_tGW": 0.00002, "efficiency": 0.999, "maxOutput_GW": 5, "powerPlantClass": "Z_Pinch_Fusion"})],
            ),
            (
                "TIRadiatorTemplate",
                vec![
                    json!({"dataName": "Heavy", "specificPower_2s_KWkg": 2.5, "vulnerability": 30, "radiatorType": "Fin"}),
                    json!({"dataName": "Light", "specificPower_2s_KWkg": 100, "vulnerability": 1, "radiatorType": "Droplet"}),
                    json!({"dataName": "Zero", "specificPower_2s_KWkg": 0}),
                ],
            ),
            (
                "TIBatteryTemplate",
                vec![json!({"dataName": "B", "energyCapacity_GJ": 12, "rechargeRate_GJs": 0.005, "mass_tons": 10})],
            ),
        ],
        json!({}),
    );
    let plants = table(&ds, EquipmentCategory::PowerPlant);
    assert_close(cell(&plants, "Late", "specificMass"), 0.00002);
    let radiators = table(&ds, EquipmentCategory::Radiator);
    // kW/kg (higher is better) becomes t/GW, the same basis and direction as power plants.
    assert_close(cell(&radiators, "Heavy", "specificMass"), 400.0);
    assert_close(cell(&radiators, "Light", "specificMass"), 10.0);
    assert_eq!(cell(&radiators, "Zero", "specificMass"), Cell::Missing);
    for t in [&plants, &radiators] {
        let c = t.columns[t.column("specificMass").unwrap()];
        assert_eq!((c.unit, c.better), (Unit::TonnePerGigawatt, Better::Lower));
    }
    let batteries = table(&ds, EquipmentCategory::Battery);
    assert_close(cell(&batteries, "B", "timeToFull"), 40.0);
    assert_close(cell(&batteries, "B", "energyDensity"), 1.2);
    assert_eq!(cell(&batteries, "B", "hitPoints"), Cell::Missing);
}

#[test]
fn armor_values_and_directions() {
    let armor = |name: &str, extra: Value| {
        with(
            json!({"dataName": name, "heatofVaporization_MJkg": 8, "density_kgm3": 5000, "xRayHalfValue_cm": 5, "baryonicHalfValue_cm": 20}),
            extra,
        )
    };
    let ds = data(
        &[(
            "TIShipArmorTemplate",
            vec![
                armor(
                    "Listed",
                    json!({"specialties": [
                        {"armorSpecialty": "XRayResistance", "value": 0.27},
                        {"armorSpecialty": "ChippingResistance", "value": 0.75},
                        {"armorSpecialty": "LaserResistance", "value": 1.2},
                        {"armorSpecialty": "None", "value": 0},
                    ]}),
                ),
                armor("Plain", json!({})),
                armor(
                    "Broken",
                    json!({"heatofVaporization_MJkg": 0, "specialties": [{"armorSpecialty": "KineticsResistance"}]}),
                ),
            ],
        )],
        json!({}),
    );
    let t = table(&ds, EquipmentCategory::Armor);
    let c = |n, column| cell(&t, n, column);
    assert_close(c("Plain", "massPerPoint"), 2.5);
    assert_close(c("Plain", "thicknessPerPoint"), 10.0);
    assert_close(c("Listed", "xRayHalving"), 0.27);
    // Not listed: from the half-value thickness.
    assert_close(c("Plain", "xRayHalving"), 0.5);
    assert_close(c("Plain", "baryonicHalving"), 2.0);
    // Listed values multiply damage: 0.75 resists a quarter, 1.2 is a weakness, absent is a known 0.
    assert_close(c("Listed", "chippingResistance"), 0.25);
    assert_close(c("Listed", "laserResistance"), -0.2);
    assert_eq!(c("Listed", "kineticResistance"), Cell::Value(0.0));
    assert_eq!(c("Broken", "kineticResistance"), Cell::Missing);
    assert_eq!(c("Broken", "massPerPoint"), Cell::Missing);
    assert_eq!(c("Broken", "xRayHalving"), Cell::Missing);
    let better = |key| t.columns[t.column(key).unwrap()].better;
    for key in ["massPerPoint", "thicknessPerPoint", "xRayHalving", "baryonicHalving"] {
        assert_eq!(better(key), Better::Lower, "{key}");
    }
    for key in ["chippingResistance", "kineticResistance", "laserResistance"] {
        assert_eq!(better(key), Better::Higher, "{key}");
    }
}

#[test]
fn weapon_damage_per_class() {
    let shell = json!({"mount": "OneHull", "warheadMass_kg": 2, "muzzleVelocity_kps": 3, "baseWeaponMass_tons": 5, "magazine": 100, "ammoMass_kg": 10, "cooldown_s": 10});
    let missile = |name: &str, class: &str, extra: Value| {
        with(
            json!({"dataName": name, "mount": "OneHull", "warheadClass": class, "warheadMass_kg": 10, "deltaV_kps": 2}),
            extra,
        )
    };
    let ds = data(
        &[
            (
                "TIGunTemplate",
                vec![
                    // No `damage_MJ`, which the game ignores anyway.
                    with(shell.clone(), json!({"dataName": "Salvo", "salvo_shots": 4, "intraSalvoCooldown_s": 2})),
                    with(shell.clone(), json!({"dataName": "Single", "damage_MJ": 999, "mount": "HalfNose"})),
                ],
            ),
            ("TIMagneticGunTemplate", vec![with(shell.clone(), json!({"dataName": "Rail"}))]),
            (
                "TIPlasmaWeaponTemplate",
                vec![with(shell, json!({"dataName": "Plasma", "ammoMass_kg": 0, "chargingEnergy_GJ": 1}))],
            ),
            (
                "TIMissileTemplate",
                vec![
                    missile("Penetrator", "Penetrator", json!({})),
                    missile("Explosive", "Explosive", json!({"flatDamage_MJ": 100})),
                    missile("Nuke", "Nuclear", json!({"flatDamage_MJ": 5000})),
                    missile("Unlisted", "Nuclear", json!({})),
                    missile("NewClass", "Laser", json!({"flatDamage_MJ": 1})),
                ],
            ),
            (
                "TIParticleWeaponTemplate",
                vec![
                    json!({"dataName": "Charged", "mount": "FourNose", "dispersionModel": "Charged", "doublingRange_km": 50, "shotPower_MJ": 40}),
                    json!({"dataName": "Neutral", "mount": "FourNose", "dispersionModel": "Neutral", "emittance_mrad": 0.1}),
                    json!({"dataName": "Undefined", "mount": "FourNose"}),
                ],
            ),
        ],
        json!({}),
    );
    let guns = table(&ds, EquipmentCategory::Gun);
    assert_close(cell(&guns, "Salvo", "damage"), 9.0);
    assert_close(cell(&guns, "Single", "damage"), 9.0);
    assert_close(cell(&guns, "Salvo", "mass"), 6.0);
    assert_close(cell(&guns, "Salvo", "shotInterval"), 4.0);
    assert_close(cell(&guns, "Single", "shotInterval"), 10.0);
    assert_close(cell(&guns, "Single", "salvo"), 1.0);
    assert!(guns.rows[0].has("slot", "hull") && guns.rows[1].has("slot", "fighter"));
    assert_close(cell(&table(&ds, EquipmentCategory::MagneticGun), "Rail", "damage"), 9.0);
    assert_close(cell(&table(&ds, EquipmentCategory::PlasmaWeapon), "Plasma", "damage"), 9.0);

    let missiles = table(&ds, EquipmentCategory::Missile);
    assert_close(cell(&missiles, "Penetrator", "damage"), 20.0);
    assert_close(cell(&missiles, "Explosive", "damage"), 102.0);
    assert_close(cell(&missiles, "Nuke", "damage"), 5000.0);
    assert_eq!(cell(&missiles, "Unlisted", "damage"), Cell::Missing);
    assert_eq!(cell(&missiles, "NewClass", "damage"), Cell::Missing);

    let beams = table(&ds, EquipmentCategory::ParticleWeapon);
    let beam = |n, c| cell(&beams, n, c);
    assert_close(beam("Charged", "damage"), 40.0);
    assert_close(beam("Charged", "doublingRange"), 50.0);
    assert_eq!(beam("Charged", "emittance"), Cell::NotApplicable);
    assert_eq!(beam("Neutral", "doublingRange"), Cell::NotApplicable);
    assert_eq!(beam("Neutral", "damage"), Cell::Missing);
    assert_eq!(beam("Undefined", "emittance"), Cell::Missing);
}

#[test]
fn hab_modules() {
    let ds = data(
        &[(
            model::HAB_MODULE,
            vec![
                json!({"dataName": "Mine", "tier": 1, "habType": "Base", "mine": true, "miningModifier": 1.5, "power": -10, "crew": 120,
                       "supportMaterials_month": {"money": 5, "metals": 0.5}}),
                json!({"dataName": "Lab", "tier": 2, "habType": "Any", "miningModifier": 0, "power": 20, "crew": 120, "upgradesFromName": "Mine",
                       "specialRules": ["Stability"], "techBonuses": [{"category": "Energy", "bonus": 0.1}]}),
            ],
        )],
        json!({}),
    );
    let t = table(&ds, EquipmentCategory::HabModule);
    let c = |n, column| cell(&t, n, column);
    assert_close(c("Mine", "power"), -10.0);
    assert_close(c("Mine", "miningOutput"), 1.5);
    assert_eq!(c("Lab", "miningOutput"), Cell::NotApplicable);
    // Crew: 0.1 money and 0.35 water a year each; "Stability" crews are unpaid.
    assert_close(c("Mine", "upkeepMoney"), 6.0);
    assert_close(c("Lab", "upkeepMoney"), 0.0);
    assert_close(c("Lab", "upkeepWater"), 3.5);
    assert_close(c("Mine", "upkeepMetals"), 0.5);
    assert_close(c("Lab", "researchEnergy"), 0.1);
    assert_eq!(c("Lab", "researchLife"), Cell::Value(0.0));
    assert_eq!(c("Lab", "missionControl"), Cell::Value(0.0));
    assert_eq!(t.rows[1].upgrades_from, Some(t.rows[0].id));
    let filter = EquipmentFilter::default()
        .with("function", "power")
        .with("function", "mining")
        .with("tier", "2");
    assert_eq!(names(&t.select(&filter)), ["Lab"]);
}

#[test]
fn hidden_items_leave_no_trace() {
    let ds = data(
        &[
            (
                DRIVE,
                vec![
                    drive("Shown", 1, json!({})),
                    drive("Hidden", 1, json!({"driveClassification": "Antimatter", "propellant": "Metals"})),
                    drive("Secret", 1, json!({"requiredProjectName": "Alt"})),
                ],
            ),
            (
                model::HAB_MODULE,
                vec![
                    json!({"dataName": "Old", "requiredProjectName": "P"}),
                    json!({"dataName": "New", "upgradesFromName": "Old"}),
                ],
            ),
        ],
        json!({"TIDriveTemplate.Class.Electromagnetic": "Elektromagnetisch"}),
    );
    let view = ds.overview();
    let texts = Texts::load(&ds, "en").unwrap();
    let project = |n| id(&ds, model::PROJECT, n);
    let hidden = HashSet::from([id(&ds, DRIVE, "Hiddenx1"), project("Alt"), id(&ds, model::HAB_MODULE, "Old")]);
    let visible = |id| !hidden.contains(&id);
    let t = view.equipment(&texts, EquipmentCategory::Drive, &visible);
    assert_eq!(names(&t.select(&Default::default())), ["Shownx1", "Secretx1"]);
    assert_eq!(t.rows[1].unlock, EquipmentUnlock::Concealed);
    assert_eq!(t.rows[1].unlock.project(), None);
    let facets = t.facets();
    let facet = |key| facets.iter().find(|f| f.key == key).unwrap();
    assert_eq!(
        facet("driveClass").options,
        [FacetOption {
            value: "Electromagnetic".into(),
            label: "Elektromagnetisch".into(),
            count: 2
        }]
    );
    assert_eq!(facet("propellant").options.len(), 1);
    assert_eq!(
        facet("unlock").options.iter().map(|o| (o.value.as_str(), o.count)).collect::<Vec<_>>(),
        [("route", 1), ("concealed", 1)]
    );
    assert!(facets.iter().all(|f| !f.label.is_empty()));

    let modules = view.equipment(&texts, EquipmentCategory::HabModule, &visible);
    assert_eq!(names(&modules.select(&Default::default())), ["New"]);
    assert_eq!(modules.rows[0].upgrades_from, None);

    assert_eq!(view.equipment_unlocked_by(project("P"), &visible), [id(&ds, DRIVE, "Shownx1")]);
    assert!(view.equipment_unlocked_by(project("Alt"), &visible).is_empty());
}

#[test]
fn filters_and_columns() {
    let ds = data(
        &[(
            DRIVE,
            vec![
                drive("A", 1, json!({})),
                drive("B", 1, json!({"propellant": "Water"})),
                drive("C", 1, json!({"propellant": "Metals"})),
            ],
        )],
        json!({"TIDriveTemplate.displayName.Ax1": "Moteur à Grille x1"}),
    );
    let t = table(&ds, EquipmentCategory::Drive);
    let select = |f: EquipmentFilter| names(&t.select(&f));
    // Either value of one facet, but every facet.
    let either = EquipmentFilter::default().with("propellant", "Water").with("propellant", "Hydrogen");
    assert_eq!(select(either.clone()), ["Ax1", "Bx1"]);
    assert_eq!(select(either.with("driveClass", "Chemical")), [""; 0]);
    let text = EquipmentFilter {
        text: "a grille".into(),
        ..Default::default()
    };
    assert_eq!(select(text), ["Ax1"]);

    for category in EquipmentCategory::ALL {
        assert_eq!(EquipmentCategory::of(category.kind()), Some(category));
        let columns = category.columns();
        let keys: HashSet<_> = columns.iter().map(|c| c.key).collect();
        assert_eq!(keys.len(), columns.len(), "duplicate column in {category:?}");
        assert!(columns.iter().all(|c| !c.label.is_empty()));
    }
}
