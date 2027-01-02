//! What makes a ship part or hab module buildable.
//!
//! Game rule (`TIShipPartTemplate.FactionCanBuild`, `TIHabModuleTemplate.FactionCanBuild`): the
//! faction has completed the item's own `requiredProjectName`; an item without one is buildable
//! from the start. On top of that:
//!
//! * hab modules with `noBuild` are never buildable, and `alienModule` must match the faction;
//! * the alien faction can't build ship parts that have no project;
//! * region and base defense lasers are never chosen by a player. The game picks one from the
//!   faction's laser effects (`TILaserWeaponTemplate.GetBestHeavyDefenseLaser`).
//!
//! No other reference is an unlock. In particular `unlocksProjectName` points the other way.

use serde_json::Value;

use super::EquipmentCategory;
use crate::dataset::EntityId;
use crate::graph::Traversal;
use crate::model::{self, Kind};
use crate::view::View;

/// How an item becomes buildable. Campaign progress ("already completed", "already planned") is
/// not part of this: compare [`EquipmentUnlock::Route`]'s project with the plan.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum EquipmentUnlock {
    /// Buildable from the start: the item names no project.
    Starting,
    /// Completing `project` unlocks it. This says nothing about yards, resources or slots.
    Route {
        project: EntityId,
        /// The project or something it builds on can be reached in more than one way. Whether a
        /// choice is still open depends on the campaign, see [`Plan::choices`](crate::Plan::choices).
        alternatives: bool,
    },
    /// The unlock is known, but can't be had in this scope.
    Unavailable { project: Option<EntityId>, reason: UnavailableReason },
    /// Nobody can build it: wrecks and other `noBuild` modules.
    NotBuildable,
    /// The data doesn't settle it. Never treat this as "no research needed".
    Unknown(UnknownReason),
    /// Known, but the caller's visibility check hides the project (table rows only).
    Concealed,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum UnavailableReason {
    /// The project belongs to other factions (`factionPrereq`).
    OtherFaction,
    /// Alien equipment for a human faction, or the reverse.
    OtherSide,
    /// The project is not researched but handed out (negative `researchCost`).
    NotResearchable,
    /// Some prerequisite can never be completed in this scope.
    Unobtainable,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum UnknownReason {
    /// `requiredProjectName` names no project of the dataset.
    MissingProject(String),
    /// The project exists, but not in a scenario together with the item.
    NotInScenario(EntityId),
    /// `requiredProjectName` is not a string.
    InvalidField,
    /// A region or base defense weapon, which the game assigns by itself.
    DefenseMount,
}

impl EquipmentUnlock {
    /// The project behind the unlock, also when it can't be researched in this scope.
    pub fn project(&self) -> Option<EntityId> {
        match self {
            EquipmentUnlock::Route { project, .. } => Some(*project),
            EquipmentUnlock::Unavailable { project, .. } => *project,
            _ => None,
        }
    }

    /// The project to offer as a research goal: only for a verified route.
    pub fn goal(&self) -> Option<EntityId> {
        match self {
            EquipmentUnlock::Route { project, .. } => Some(*project),
            _ => None,
        }
    }

    /// Stable identifier and English label, as used by the `unlock` facet.
    pub fn id(&self) -> (&'static str, &'static str) {
        match self {
            EquipmentUnlock::Starting => ("starting", "No research needed"),
            EquipmentUnlock::Route { .. } => ("route", "Research needed"),
            EquipmentUnlock::Unavailable { .. } => ("unavailable", "Unavailable"),
            EquipmentUnlock::NotBuildable => ("notBuildable", "Not buildable"),
            EquipmentUnlock::Unknown(_) => ("unknown", "Unknown"),
            EquipmentUnlock::Concealed => ("concealed", "Not shown"),
        }
    }
}

pub(super) fn is_defense_mount(record: &Value) -> bool {
    matches!(
        record.get("mount").and_then(Value::as_str),
        Some("RegionDefense" | "T1BaseDefense" | "T2BaseDefense" | "T3BaseDefense")
    )
}

fn flag(record: &Value, key: &str) -> bool {
    record.get(key).and_then(Value::as_bool).unwrap_or(false)
}

/// Items nobody picks from a list: wrecks and the like, and automatic defense lasers.
pub(super) fn is_unlisted(record: &Value) -> bool {
    flag(record, "noBuild") || flag(record, "destroyed") || is_defense_mount(record)
}

impl View<'_> {
    /// How `id` is unlocked in this scope. `None` if it doesn't exist here or has no
    /// [`EquipmentCategory`]. Ignores visibility: check that before showing the project.
    pub fn equipment_unlock(&self, id: EntityId) -> Option<EquipmentUnlock> {
        use EquipmentUnlock::*;
        EquipmentCategory::of(self.kind(id))?;
        let record = self.record(id)?;
        let is_module = self.kind(id) == Kind::HabModule;
        if is_module && (flag(record, "noBuild") || flag(record, "destroyed")) {
            return Some(NotBuildable);
        }
        if is_defense_mount(record) {
            return Some(Unknown(UnknownReason::DefenseMount));
        }
        let name = match record.get("requiredProjectName") {
            None | Some(Value::Null) => "",
            Some(Value::String(s)) => s,
            Some(_) => return Some(Unknown(UnknownReason::InvalidField)),
        };
        let alien_faction = self.scope().faction.map(|f| self.record(f).is_some_and(|r| flag(r, "isAlien")));
        let other_side = alien_faction.is_some_and(|alien| {
            if is_module {
                flag(record, "alienModule") != alien
            } else {
                alien && name.is_empty()
            }
        });
        if name.is_empty() {
            return Some(if other_side {
                Unavailable {
                    project: None,
                    reason: UnavailableReason::OtherSide,
                }
            } else {
                Starting
            });
        }
        // The game looks up a project here, never a tech of the same name.
        let ds = self.dataset();
        let Some(project) = ds.find(model::PROJECT, name) else {
            return Some(Unknown(UnknownReason::MissingProject(name.into())));
        };
        // In the overview, some scenario must use this record of the item and have the project.
        let used = |s| {
            ds.selected_variant(s, id)
                .zip(self.variant(id))
                .is_some_and(|(a, b)| a.load_order == b.load_order)
        };
        let together = ds.presence(project).iter().any(used);
        let Some(project_record) = self.record(project).filter(|_| together) else {
            return Some(Unknown(UnknownReason::NotInScenario(project)));
        };
        let unavailable = |reason| {
            Some(Unavailable {
                project: Some(project),
                reason,
            })
        };
        if !self.contains(project) {
            return unavailable(UnavailableReason::OtherFaction);
        }
        if other_side {
            return unavailable(UnavailableReason::OtherSide);
        }
        if project_record.get("researchCost").and_then(Value::as_f64).is_some_and(|c| c < 0.0) {
            return unavailable(UnavailableReason::NotResearchable);
        }
        let graph = self.research_graph();
        if !graph.is_obtainable(project) {
            return unavailable(UnavailableReason::Unobtainable);
        }
        let alternatives = graph
            .ancestors(project, Traversal::default())
            .nodes
            .iter()
            .flat_map(|n| graph.requirements(*n))
            .any(|g| g.options.iter().filter(|o| graph.is_obtainable(**o)).count() > 1);
        Some(Route { project, alternatives })
    }

    /// Everything of the [equipment categories](EquipmentCategory) that `project` unlocks, one
    /// entry per drive family. Items that `visible` rejects are left out; if it rejects the
    /// project itself, nothing is returned.
    pub fn equipment_unlocked_by(&self, project: EntityId, visible: &dyn Fn(EntityId) -> bool) -> Vec<EntityId> {
        if !visible(project) {
            return Vec::new();
        }
        let mut out = Vec::new();
        for category in EquipmentCategory::ALL {
            for family in super::families(self, category, visible) {
                if self.equipment_unlock(family[0]).is_some_and(|u| u.project() == Some(project)) {
                    out.push(family[0]);
                }
            }
        }
        out
    }
}
