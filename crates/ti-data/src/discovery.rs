//! What a save tells about projects it has not unlocked, and whether the game tells the player.
//!
//! Once a project's requirements are met the game rolls for it: a success makes it pending (it
//! unlocks some day, by chance), a failure puts it on the missed list, from which it can be rolled
//! again. Neither is a promise or an exclusion, and a project in no list is simply unknown. See
//! `docs/research/save-files.md`, "Unlock evidence and what the game shows".

use std::collections::BTreeSet;

use serde_json::Value;

use crate::dataset::EntityId;
use crate::graph::Traversal;
use crate::view::View;

/// Why a project is not unlocked, as far as the player may know.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Evidence {
    /// Waiting to unlock.
    Pending,
    /// The last roll failed. The game can roll again.
    Missed,
    /// Not recorded, or not shown in the game.
    Unknown,
}

/// The unlock lists of a save, by entity key. `None` = not recorded, which differs from a list
/// that is empty.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Discovery {
    pub pending: Option<BTreeSet<String>>,
    pub missed: Option<BTreeSet<String>>,
    /// The campaign option to show these lists to the player.
    pub shown: Option<bool>,
}

impl Discovery {
    /// What the lists say about a project that is not unlocked: unknown unless the campaign is
    /// known to show them. In both lists it is pending, as in the game. The game may still hide
    /// the project itself: see [`hidden_in_game`].
    pub fn evidence(&self, key: &str) -> Evidence {
        let listed = |list: &Option<BTreeSet<String>>| list.as_ref().is_some_and(|l| l.contains(key));
        if self.shown != Some(true) {
            Evidence::Unknown
        } else if listed(&self.pending) {
            Evidence::Pending
        } else if listed(&self.missed) {
            Evidence::Missed
        } else {
            Evidence::Unknown
        }
    }

    /// Any list was recorded, shown or not.
    pub fn is_recorded(&self) -> bool {
        self.pending.is_some() || self.missed.is_some()
    }

    /// Both lists are known and shown, so an absence from them is a fact.
    pub(crate) fn comparable(&self) -> bool {
        self.shown == Some(true) && self.pending.is_some() && self.missed.is_some()
    }

    pub(crate) fn keys(&self) -> impl Iterator<Item = &String> {
        self.pending.iter().chain(&self.missed).flatten()
    }
}

/// Whether the game may be hiding a project that is not unlocked (`TIProjectTemplate.ShouldHide`):
/// alien research, projects behind a milestone or objective, and all that builds on such a project
/// before it is `open` (unlocked or completed). Milestones and objectives are not read from saves,
/// and an alternative requirement does not lift the doubt, so this hides rather too much.
pub fn hidden_in_game(view: &View<'_>, id: EntityId, open: impl Fn(EntityId) -> bool) -> bool {
    let graph = view.research_graph();
    !graph.contains(id)
        || story_gated(view, id)
        || graph
            .ancestors(id, Traversal::default())
            .nodes
            .into_iter()
            .any(|a| story_gated(view, a) && !open(a))
}

fn story_gated(view: &View<'_>, id: EntityId) -> bool {
    let Some(record) = view.record(id) else { return true };
    let text = |field: &str| record.get(field).and_then(Value::as_str).unwrap_or_default();
    text("techCategory") == "Xenology"
        || !matches!(text("requiredMilestone"), "" | "None")
        || ["requiredObjectiveName", "altRequiredObjectiveName"].iter().any(|f| !text(f).is_empty())
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::*;
    use crate::model;
    use crate::scenario::META;
    use crate::test_support::{dataset, scenario};

    #[test]
    fn evidence_needs_the_campaign_option() {
        let set = |keys: &[&str]| Some(keys.iter().map(|k| k.to_string()).collect());
        let mut d = Discovery {
            pending: set(&["P", "Both"]),
            missed: set(&["M", "Both"]),
            shown: Some(true),
        };
        let all = |d: &Discovery| ["P", "M", "Both", "Other"].map(|k| d.evidence(k));
        use Evidence::{Missed, Pending, Unknown};
        assert_eq!(all(&d), [Pending, Missed, Pending, Unknown]);
        for shown in [None, Some(false)] {
            d.shown = shown;
            assert_eq!(all(&d), [Unknown; 4]);
            assert!(d.is_recorded() && !d.comparable());
        }
        assert!(!Discovery::default().is_recorded());
    }

    #[test]
    fn hides_what_the_game_may_hide() {
        let p = |name: &str, prereqs: &[&str], field: &str, value: &str| json!({"dataName": name, "researchCost": 1.0, "prereqs": prereqs, field: value});
        let ds = dataset(
            &[
                (META, vec![scenario("S", 1, &[], None)]),
                (model::TECH, vec![json!({"dataName": "T", "researchCost": 1.0})]),
                (
                    model::PROJECT,
                    vec![
                        p("Plain", &["T"], "requiredMilestone", "None"),
                        p("Alien", &["T"], "techCategory", "Xenology"),
                        p("Milestone", &["T"], "requiredMilestone", "AccessAlienTech"),
                        p("Objective", &["T"], "requiredObjectiveName", "CaptureAHydra"),
                        p("Next", &["Alien"], "techCategory", "Materials"),
                        p("Later", &["Next"], "techCategory", "Materials"),
                        p("Either", &["Plain"], "altPrereq0", "Alien"),
                    ],
                ),
            ],
            json!({}),
        );
        let view = ds.overview();
        let id = |name: &str| view.find(model::PROJECT, name).unwrap();
        let hidden = |name: &str, open: &[&str]| hidden_in_game(&view, id(name), |x| open.iter().any(|n| id(n) == x));
        assert!(!hidden("Plain", &[]));
        for name in ["Alien", "Milestone", "Objective", "Next", "Later", "Either"] {
            assert!(hidden(name, &["Plain"]), "{name}");
        }
        for name in ["Next", "Later", "Either"] {
            assert!(!hidden(name, &["Alien"]), "{name}");
        }
    }
}
