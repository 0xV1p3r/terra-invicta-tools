//! A game save's research state, read the way the game counts it.
//!
//! [`SaveResearch`] turns a [`ti_save::Save`] into completion counts, points in unfinished
//! research, unlocked projects and what is known of the others, keyed by [`entity_key`] so a
//! campaign can persist it and rebuild [`Progress`](crate::Progress) per loaded dataset. Names the game data lacks (mods,
//! other game versions) keep their keys; resolving them is the caller's concern.

use std::collections::BTreeMap;

use ti_save::Save;

use crate::dataset::{EntityId, entity_key};
use crate::discovery::Discovery;
use crate::model;
use crate::view::View;

/// Research points put into research that is not finished.
#[derive(Debug, Clone, PartialEq)]
pub struct SavePoints {
    pub key: String,
    pub points: f64,
    /// Being researched (a tech slot or an enabled project slot), not paused.
    pub active: bool,
}

/// One save's research state in the save's scenario and faction.
#[derive(Debug, Clone, PartialEq)]
pub struct SaveResearch {
    /// Completed research → times completed (at least 1).
    pub completed: BTreeMap<String, u32>,
    /// Tech slots, then project slots.
    pub points: Vec<SavePoints>,
    /// Projects unlocked for the faction (the game's authority on project availability).
    pub unlocked: Vec<String>,
    /// What the save records about projects that are not unlocked.
    pub discovery: Discovery,
    /// Campaign research speed, see [`research_speed`].
    pub research_speed: f64,
}

impl SaveResearch {
    /// `save`'s research state; `view` is the save's scenario and faction.
    ///
    /// Game rules: an end-game tech counts the save's completions of its category; a repeatable
    /// project is listed once per completion; one-time projects another faction completed count
    /// as completed (they satisfy prerequisites); tech slots are always being researched.
    pub fn new(view: &View<'_>, save: &Save) -> Self {
        let tech = |name: &str| entity_key(model::TECH, name);
        let project = |name: &str| entity_key(model::PROJECT, name);

        let mut completed = BTreeMap::new();
        for name in &save.finished_techs {
            let repeats = research(view, model::TECH, name)
                .filter(|&id| view.is_end_game_tech(id))
                .and_then(|id| view.record(id)?.get("techCategory")?.as_str())
                .and_then(|cat| save.end_game_completions.as_ref()?.get(cat).copied())
                .unwrap_or(1);
            completed.insert(tech(name), repeats.max(1));
        }
        let others = save.finished_one_time_projects.iter().filter(|n| !save.finished_projects.contains(n));
        for name in save.finished_projects.iter().chain(others) {
            *completed.entry(project(name)).or_default() += 1;
        }

        let techs = save.tech_slots.iter().map(|t| SavePoints {
            key: tech(&t.tech),
            points: t.accumulated,
            active: true,
        });
        let projects = save.project_slots.iter().map(|p| SavePoints {
            key: project(&p.project),
            points: p.accumulated,
            active: p.active,
        });
        Self {
            completed,
            points: techs.chain(projects).collect(),
            unlocked: save.available_projects.iter().map(|n| project(n)).collect(),
            discovery: Discovery {
                pending: save.pending_projects.as_ref().map(|names| names.iter().map(|n| project(n)).collect()),
                missed: save.missed_projects.as_ref().map(|names| names.iter().map(|n| project(n)).collect()),
                shown: save.shows_triggered_projects,
            },
            research_speed: research_speed(save.research_speed),
        }
    }
}

/// Slowest research speed taken from a save; anything slower (or not a number) is unusable and
/// counts as the normal speed, so remaining costs stay finite.
const MIN_RESEARCH_SPEED: f64 = 1e-3;

/// Campaign research speed (costs are divided by it) from the save's multiplier: 1 when absent
/// or unusable (not finite, or below `MIN_RESEARCH_SPEED`).
pub fn research_speed(multiplier: Option<f64>) -> f64 {
    multiplier.filter(|m| m.is_finite() && *m >= MIN_RESEARCH_SPEED).unwrap_or(1.0)
}

/// `template`'s `name` when it is research of the view.
fn research(view: &View<'_>, template: &str, name: &str) -> Option<EntityId> {
    view.dataset().find(template, name).filter(|&id| view.research_graph().contains(id))
}

#[cfg(test)]
mod tests {
    use serde_json::json;
    use ti_save::{ProjectSlot, TechSlot};

    use super::*;
    use crate::scenario::META;
    use crate::test_support::{dataset, scenario};

    fn ds() -> crate::Dataset {
        dataset(
            &[
                (META, vec![scenario("S", 1, &[], None)]),
                (
                    model::TECH,
                    vec![
                        json!({"dataName": "T", "researchCost": 10.0, "techCategory": "Energy"}),
                        json!({"dataName": "E1", "researchCost": 10.0, "endGameTech": true, "techCategory": "Energy"}),
                        json!({"dataName": "E2", "researchCost": 10.0, "endGameTech": true, "techCategory": "Materials"}),
                    ],
                ),
                (
                    model::PROJECT,
                    vec![
                        json!({"dataName": "R", "researchCost": 10.0, "repeatable": true}),
                        json!({"dataName": "Once", "researchCost": 10.0}),
                        json!({"dataName": "Theirs", "researchCost": 10.0}),
                    ],
                ),
            ],
            json!({}),
        )
    }

    fn strings(names: &[&str]) -> Vec<String> {
        names.iter().map(|s| s.to_string()).collect()
    }

    #[test]
    fn completions_follow_the_games_counting() {
        let ds = ds();
        let save = Save {
            finished_techs: strings(&["T", "E1", "E2", "Modded"]),
            finished_projects: strings(&["R", "Once", "R", "R"]),
            finished_one_time_projects: strings(&["Once", "Theirs"]),
            end_game_completions: Some(BTreeMap::from([("Energy".into(), 3), ("Materials".into(), 0)])),
            ..Save::default()
        };
        let r = SaveResearch::new(&ds.overview(), &save);
        let completed: Vec<(&str, u32)> = r.completed.iter().map(|(k, n)| (k.as_str(), *n)).collect();
        assert_eq!(
            completed,
            [
                // other factions' one-time projects count once; ours are not counted twice
                ("TIProjectTemplate:Once", 1),
                ("TIProjectTemplate:R", 3),
                ("TIProjectTemplate:Theirs", 1),
                // end-game techs take their category's count (at least 1); others count once,
                // even when the game data lacks them
                ("TITechTemplate:E1", 3),
                ("TITechTemplate:E2", 1),
                ("TITechTemplate:Modded", 1),
                ("TITechTemplate:T", 1),
            ]
        );

        // old saves have no per-category counts
        let r = SaveResearch::new(
            &ds.overview(),
            &Save {
                end_game_completions: None,
                ..save
            },
        );
        assert_eq!(r.completed["TITechTemplate:E1"], 1);
    }

    #[test]
    fn points_unlocked_and_speed() {
        let ds = ds();
        let save = Save {
            tech_slots: vec![TechSlot {
                tech: "T".into(),
                accumulated: 4.5,
            }],
            project_slots: vec![ProjectSlot {
                project: "Once".into(),
                accumulated: 2.0,
                slot: 6,
                active: false,
            }],
            available_projects: strings(&["R", "Once"]),
            research_speed: Some(2.0),
            ..Save::default()
        };
        let r = SaveResearch::new(&ds.overview(), &save);
        assert_eq!(
            r.points,
            [
                SavePoints {
                    key: "TITechTemplate:T".into(),
                    points: 4.5,
                    active: true
                },
                SavePoints {
                    key: "TIProjectTemplate:Once".into(),
                    points: 2.0,
                    active: false
                },
            ]
        );
        assert_eq!(r.unlocked, ["TIProjectTemplate:R", "TIProjectTemplate:Once"]);
        assert_eq!(r.research_speed, 2.0);
        assert_eq!(r.discovery, Discovery::default(), "the save has neither list");
        let r = SaveResearch::new(
            &ds.overview(),
            &Save {
                pending_projects: Some(strings(&["Theirs", "Modded"])),
                missed_projects: Some(vec![]),
                shows_triggered_projects: Some(false),
                ..save
            },
        );
        let pending = ["TIProjectTemplate:Modded", "TIProjectTemplate:Theirs"].map(String::from).into();
        assert_eq!(
            r.discovery,
            Discovery {
                pending: Some(pending),
                missed: Some(Default::default()),
                shown: Some(false),
            }
        );

        assert_eq!(research_speed(None), 1.0);
        for unusable in [0.0, -3.0, f64::NAN, f64::INFINITY, f64::MIN_POSITIVE] {
            assert_eq!(research_speed(Some(unusable)), 1.0, "{unusable}");
        }
        assert_eq!(research_speed(Some(0.5)), 0.5);
        // The largest cost stays finite at the slowest usable speed.
        assert!((f64::from(u32::MAX) / research_speed(Some(MIN_RESEARCH_SPEED))).is_finite());
    }
}
