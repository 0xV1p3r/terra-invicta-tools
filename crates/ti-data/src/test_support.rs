//! In-memory datasets for unit tests.

use std::collections::HashMap;

use serde_json::{Value, json};

use crate::dataset::{Dataset, EntityId};
use crate::error::{Error, Result};
use crate::source::DataSource;

struct MemSource(HashMap<String, Vec<u8>>);

impl DataSource for MemSource {
    fn read(&self, rel: &str) -> Result<Vec<u8>> {
        self.0.get(rel).cloned().ok_or_else(|| Error::Io {
            path: rel.into(),
            source: std::io::Error::new(std::io::ErrorKind::NotFound, rel.to_string()),
        })
    }

    fn list(&self, dir: &str) -> Result<Vec<String>> {
        let prefix = format!("{dir}/");
        let mut out: Vec<String> = self
            .0
            .keys()
            .filter(|k| k.strip_prefix(&prefix).is_some_and(|rest| !rest.contains('/')))
            .cloned()
            .collect();
        out.sort();
        Ok(out)
    }
}

/// Scenario meta template with the given tags (listed in the menu, in argument order).
pub fn scenario(name: &str, priority: i64, tags: &[&str], postfix: Option<&str>) -> Value {
    json!({
        "dataName": name,
        "newCampaignOptionCategory": "Scenario",
        "isNewCampaignOption": true,
        "listPriority": priority,
        "scenarioTags": tags,
        "scenarioLocalizationPostfix": postfix,
        "templateNames": [],
    })
}

/// A one-layer (base game) dataset. `templates` are loaded in the given order;
/// `strings` is the English localization table.
pub fn dataset(templates: &[(&str, Vec<Value>)], strings: Value) -> Dataset {
    try_dataset(&[("base", templates)], strings).expect("test dataset loads")
}

pub type TestLayer<'a> = (&'a str, &'a [(&'a str, Vec<Value>)]);

/// A dataset with one layer per `(id, templates)` (the first is the base game), or the load error.
pub fn try_dataset(layers: &[TestLayer<'_>], strings: Value) -> Result<Dataset> {
    let mut files = HashMap::new();
    let mut put = |path: String, v: &Value| files.insert(path, serde_json::to_vec(v).unwrap());
    let manifest_layers: Vec<Value> = layers
        .iter()
        .enumerate()
        .map(|(i, (layer, templates))| {
            let names: Vec<&str> = templates.iter().map(|(t, _)| *t).collect();
            let kind = if i == 0 { "base" } else { "dlc" };
            json!({"id": layer, "kind": kind, "dlc": null, "folder": null, "templates": names})
        })
        .collect();
    put(
        "manifest.json".into(),
        &json!({
            "formatVersion": crate::manifest::FORMAT_VERSION,
            "extractor": {"name": "test", "version": "0"},
            "extractedAt": "",
            "game": {"appId": "0", "buildId": "test", "lastUpdated": null},
            "layers": manifest_layers,
            "languages": ["en"],
            "hasAssets": false,
        }),
    );
    put("schema.json".into(), &json!({"refFields": []}));
    put("locale/en/strings.json".into(), &strings);
    for (layer, templates) in layers {
        for (t, records) in *templates {
            put(format!("templates/{layer}/{t}.json"), &Value::Array(records.clone()));
        }
    }
    Dataset::from_source(Box::new(MemSource(files)))
}

pub fn id(ds: &Dataset, template: &str, name: &str) -> EntityId {
    ds.find(template, name).unwrap_or_else(|| panic!("no {template} {name}"))
}

/// A small research graph and two saves of one campaign on it, for planner tests here and in the
/// app. Every "any of" is its own corner of the graph, so tests can pick goals independently.
pub mod planning {
    use serde_json::{Value, json};
    use ti_save::{ProjectSlot, Save, TechSlot};

    use crate::dataset::Dataset;
    use crate::model;
    use crate::scenario::META;

    pub const SCENARIO: &str = "S";
    pub const FACTION: &str = "F";

    /// Completed in both saves.
    pub const BASE: &str = "TITechTemplate:Base";
    /// 5,000 RP.
    pub const A: &str = "TITechTemplate:A";
    /// 8,000 RP, 7,500 of them put in.
    pub const B: &str = "TITechTemplate:B";
    /// 1,000 RP, needs A or B.
    pub const G: &str = "TITechTemplate:G";
    /// 4,000 RP. Completed in the second save.
    pub const X: &str = "TITechTemplate:X";
    /// 1,000 RP, needs X.
    pub const NEEDS_X: &str = "TITechTemplate:NeedsX";
    /// 2,000 RP.
    pub const C: &str = "TITechTemplate:C";
    /// 500 RP, needs X.
    pub const D: &str = "TITechTemplate:D";
    /// 1,000 RP, needs C or D.
    pub const C_OR_D: &str = "TITechTemplate:COrD";
    /// 800 RP.
    pub const SOLO: &str = "TITechTemplate:Solo";
    /// 300 RP, needed by both prerequisites (100 RP each) of [`JOIN`].
    pub const SHARED: &str = "TITechTemplate:Shared";
    pub const LEFT: &str = "TITechTemplate:Left";
    pub const RIGHT: &str = "TITechTemplate:Right";
    /// 100 RP; 600 with everything it needs, 900 if [`SHARED`] were charged twice.
    pub const JOIN: &str = "TITechTemplate:Join";
    /// 1,000 RP, needs Solo or Join.
    pub const SOLO_OR_JOIN: &str = "TITechTemplate:SoloOrJoin";
    /// 600 RP, needs Base. Unlocked and being researched only in the second save.
    pub const LAB: &str = "TIProjectTemplate:Lab";
    /// 1,000 RP, needs Lab.
    pub const SHIP: &str = "TIProjectTemplate:Ship";
    /// 10 RP per completion, needs Base. Repeatable, unlocked in both saves.
    pub const REPEAT: &str = "TIProjectTemplate:Repeat";

    pub fn dataset() -> Dataset {
        let r = |name: &str, cost: f64, prereqs: &[&str]| json!({"dataName": name, "researchCost": cost, "prereqs": prereqs});
        let any = |name: &str, first: &str, second: &str| json!({"dataName": name, "researchCost": 1000.0, "prereqs": [first], "altPrereq0": second});
        let repeat = json!({"dataName": "Repeat", "researchCost": 10.0, "prereqs": ["Base"], "repeatable": true});
        super::dataset(
            &[
                (META, vec![super::scenario(SCENARIO, 1, &[], None)]),
                (
                    model::TECH,
                    vec![
                        r("Base", 100.0, &[]),
                        r("A", 5000.0, &[]),
                        r("B", 8000.0, &[]),
                        any("G", "A", "B"),
                        r("X", 4000.0, &[]),
                        r("NeedsX", 1000.0, &["X"]),
                        r("C", 2000.0, &[]),
                        r("D", 500.0, &["X"]),
                        any("COrD", "C", "D"),
                        r("Solo", 800.0, &[]),
                        r("Shared", 300.0, &[]),
                        r("Left", 100.0, &["Shared"]),
                        r("Right", 100.0, &["Shared"]),
                        r("Join", 100.0, &["Left", "Right"]),
                        any("SoloOrJoin", "Solo", "Join"),
                    ],
                ),
                (
                    model::PROJECT,
                    vec![r("Lab", 600.0, &["Base"]), r("Ship", 1000.0, &["Lab"]), repeat],
                ),
                (model::FACTION, vec![json!({"dataName": FACTION})]),
            ],
            Value::Object(Default::default()),
        )
    }

    fn save(techs: &[&str], slots: &[(&str, f64)], available: &[&str]) -> Save {
        let strings = |names: &[&str]| names.iter().map(|n| n.to_string()).collect();
        Save {
            faction: FACTION.into(),
            scenario: SCENARIO.into(),
            research_speed: Some(1.0),
            finished_techs: strings(techs),
            available_projects: strings(available),
            tech_slots: slots
                .iter()
                .map(|&(tech, accumulated)| TechSlot {
                    tech: tech.into(),
                    accumulated,
                })
                .collect(),
            ..Save::default()
        }
    }

    /// The first save: B nearly finished, Lab still waiting to be discovered.
    pub fn first_save() -> Save {
        save(&["Base"], &[("B", 7500.0)], &["Repeat"])
    }

    /// Later in the same campaign: X completed, A closer to done than B, Lab unlocked and begun.
    pub fn second_save() -> Save {
        Save {
            project_slots: vec![ProjectSlot {
                project: "Lab".into(),
                accumulated: 150.0,
                slot: 3,
                active: true,
            }],
            ..save(&["Base", "X"], &[("A", 4900.0), ("B", 7500.0)], &["Repeat", "Lab"])
        }
    }
}
