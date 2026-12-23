//! Payloads of `get_equipment` and `preview_goals`. Like `crate::dto` they are exported to
//! `src/lib/generated/`; `src/lib/equipment.ts` re-exports them.

use std::collections::{BTreeMap, BTreeSet};

use serde::{Deserialize, Serialize};
use ti_data::equipment;

#[cfg(test)]
use crate::dto::EntityKey;
use crate::dto::{Campaign, EntityRef, PlanChange, PlanChoice, PlanPick, PlanStatus, PlanStep};

/// A field-less enum of `ti_data::equipment` for the frontend.
macro_rules! mirror {
    ($(#[$meta:meta])* $name:ident { $($variant:ident),+ $(,)? }) => {
        $(#[$meta])*
        #[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
        #[cfg_attr(test, derive(ts_rs::TS))]
        #[cfg_attr(test, ts(export, export_to = "../../src/lib/generated/"))]
        #[serde(rename_all = "camelCase")]
        pub enum $name { $($variant),+ }

        impl From<mirrored::$name> for $name {
            fn from(value: mirrored::$name) -> Self {
                match value { $(mirrored::$name::$variant => Self::$variant),+ }
            }
        }
    };
}

mod mirrored {
    pub use ti_data::equipment::{Better as EquipmentBetter, EquipmentCategory, UnavailableReason, Unit as EquipmentUnit};
}

mirror! {
    /// One comparison table. Weapon classes are separate: their damage has different bases.
    EquipmentCategory {
        Drive, PowerPlant, Radiator, Battery, Armor, Laser, MagneticGun, Gun, Missile, ParticleWeapon, PlasmaWeapon, HabModule,
    }
}

impl From<EquipmentCategory> for equipment::EquipmentCategory {
    fn from(category: EquipmentCategory) -> Self {
        let mut all = equipment::EquipmentCategory::ALL.into_iter();
        all.find(|c| EquipmentCategory::from(*c) == category).expect("every category is listed")
    }
}

mirror! {
    /// Canonical unit of a column's values. `fraction` is 0..1, `none` a plain number.
    EquipmentUnit {
        None, Fraction, Multiplier, Newton, KmPerSecond, Gigawatt, Megawatt, Gigajoule, Megajoule, GigajoulePerTonne, Tonne,
        TonnePerGigawatt, Kilogram, Centimetre, Kilometre, Nanometre, Radian, Milliradian, Second, Minute, Day, PerMonth,
        ArmorPoints, StandardGravity, DegreesPerSecond,
    }
}

mirror! {
    /// Which direction is an advantage, all else equal. `neutral`: don't highlight a best value.
    EquipmentBetter { Higher, Lower, Neutral }
}

mirror! {
    /// Why a known unlock can't be had in this scope: the project belongs to other factions; the
    /// item is alien and the faction isn't, or the reverse; the game hands the project out instead
    /// of having it researched; or a prerequisite can never be completed.
    UnavailableReason { OtherFaction, OtherSide, NotResearchable, Unobtainable }
}

/// Where to look at equipment.
#[derive(Debug, Clone, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[cfg_attr(test, ts(export, export_to = "../../src/lib/generated/"))]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum EquipmentContext {
    /// No campaign: rows carry no research state or cost.
    Sandbox { scenario: Option<String>, faction: Option<String> },
    /// The campaign's own scenario and faction, with its research state and plan. A campaign
    /// without an imported save plans at normal speed from what was marked by hand.
    Campaign { campaign: Box<Campaign> },
}

/// What to list. Hidden items are left out first; every count is of what remains.
#[derive(Debug, Clone, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[cfg_attr(test, ts(export, export_to = "../../src/lib/generated/"))]
#[serde(rename_all = "camelCase")]
pub struct EquipmentQuery {
    pub category: EquipmentCategory,
    /// Show gameplay spoilers.
    #[serde(default)]
    pub spoilers: bool,
    /// Only these items (any thruster variant of a drive), for pins. Empty = all.
    #[serde(default)]
    #[cfg_attr(test, ts(as = "Vec<EntityKey>"))]
    pub keys: Vec<String>,
    /// Part of the name, ignoring case and diacritics.
    #[serde(default)]
    pub text: String,
    /// Facet key → accepted values (any of them; empty = any). All facets listed must match.
    #[serde(default)]
    pub facets: BTreeMap<String, BTreeSet<String>>,
    /// Drives: the thruster count to show and sort by (`None`: each drive's smallest).
    #[serde(default)]
    pub thrusters: Option<u32>,
    /// A column key, `name`, or in a campaign `researchCost` or `researchSteps` (`None`: the
    /// game's order). Rows without a value come last in both directions.
    #[serde(default)]
    pub sort: Option<String>,
    #[serde(default)]
    pub descending: bool,
    #[serde(default)]
    pub offset: usize,
    /// `None` = all remaining rows.
    #[serde(default)]
    pub limit: Option<usize>,
}

#[derive(Debug, Clone, Serialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[cfg_attr(test, ts(export, export_to = "../../src/lib/generated/"))]
#[serde(rename_all = "camelCase")]
pub struct EquipmentPage {
    pub category: EquipmentCategory,
    pub columns: Vec<EquipmentColumn>,
    pub rows: Vec<EquipmentRow>,
    /// Rows matching the query, on all pages. The sort covers all of them.
    pub total: usize,
    /// Items of the category that may be shown, whatever the query.
    pub visible: usize,
    pub facets: Vec<EquipmentFacet>,
}

#[derive(Debug, Clone, Serialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[cfg_attr(test, ts(export, export_to = "../../src/lib/generated/"))]
#[serde(rename_all = "camelCase")]
pub struct EquipmentColumn {
    /// Stable within the category.
    pub key: String,
    /// English.
    pub label: String,
    pub unit: EquipmentUnit,
    /// Symbol of `unit` (empty for plain numbers and fractions).
    pub symbol: String,
    pub better: EquipmentBetter,
    /// What the value is based on, where the label could mislead.
    pub note: Option<String>,
}

/// A raw number in its column's unit (0 is a known zero), or why there is none.
#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[cfg_attr(test, ts(export, export_to = "../../src/lib/generated/"))]
#[serde(untagged)]
pub enum EquipmentCell {
    Value(f64),
    Gap(EquipmentGap),
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[cfg_attr(test, ts(export, export_to = "../../src/lib/generated/"))]
#[serde(rename_all = "camelCase")]
pub enum EquipmentGap {
    /// The column applies, but the data lacks something it needs.
    Missing,
    /// The column makes no sense for the item, or the drive has no such thruster count.
    NotApplicable,
}

impl From<equipment::Cell> for EquipmentCell {
    fn from(cell: equipment::Cell) -> Self {
        match cell {
            equipment::Cell::Value(v) => Self::Value(v),
            equipment::Cell::Missing => Self::Gap(EquipmentGap::Missing),
            equipment::Cell::NotApplicable => Self::Gap(EquipmentGap::NotApplicable),
        }
    }
}

/// The options of one property. Each count is of the rows that match the rest of the query, so
/// options don't vanish by selecting another one.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[cfg_attr(test, ts(export, export_to = "../../src/lib/generated/"))]
#[serde(rename_all = "camelCase")]
pub struct EquipmentFacet {
    pub key: String,
    /// English.
    pub label: String,
    pub options: Vec<EquipmentFacetOption>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[cfg_attr(test, ts(export, export_to = "../../src/lib/generated/"))]
#[serde(rename_all = "camelCase")]
pub struct EquipmentFacetOption {
    pub value: String,
    pub label: String,
    pub count: usize,
}

/// A property of one item, such as its class. It can have several values of a facet.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[cfg_attr(test, ts(export, export_to = "../../src/lib/generated/"))]
#[serde(rename_all = "camelCase")]
pub struct EquipmentFacetValue {
    pub facet: String,
    pub value: String,
    pub label: String,
}

#[derive(Debug, Clone, Serialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[cfg_attr(test, ts(export, export_to = "../../src/lib/generated/"))]
#[serde(rename_all = "camelCase")]
pub struct EquipmentRow {
    /// The item; for a drive its variant with the fewest thrusters. `key` is stable for pins.
    pub entity: EntityRef,
    /// Name to show: a drive's without its thruster count.
    pub name: String,
    pub unlock: EquipmentUnlock,
    /// In a campaign, for items with a research route or a project completed already.
    pub research: Option<EquipmentResearch>,
    pub facets: Vec<EquipmentFacetValue>,
    /// Parallel to `EquipmentPage::columns`, at the query's thruster count.
    pub cells: Vec<EquipmentCell>,
    /// Drives only: every variant, fewest thrusters first.
    pub variants: Vec<EquipmentVariant>,
    /// Hab modules: the module this one is an upgrade of. Not an unlock condition.
    pub upgrades_from: Option<EntityRef>,
}

#[derive(Debug, Clone, Serialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[cfg_attr(test, ts(export, export_to = "../../src/lib/generated/"))]
#[serde(rename_all = "camelCase")]
pub struct EquipmentVariant {
    pub thrusters: u32,
    #[cfg_attr(test, ts(as = "EntityKey"))]
    pub key: String,
    pub name: String,
    pub cells: Vec<EquipmentCell>,
}

/// How an item becomes buildable, apart from yards, resources and other parts. Only `route` can
/// be planned for.
#[derive(Debug, Clone, Serialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[cfg_attr(test, ts(export, export_to = "../../src/lib/generated/"))]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum EquipmentUnlock {
    /// No research needed.
    Starting,
    /// Completing `project` unlocks it. `alternatives`: some requirement on the way can be met in
    /// more than one way (in a campaign, `EquipmentResearch::choices` counts those still open).
    Route { project: EntityRef, alternatives: bool },
    /// Known, but not to be had in this scope.
    Unavailable { project: Option<EntityRef>, reason: UnavailableReason },
    /// Nobody can build it.
    NotBuildable,
    /// The data doesn't settle it. Not the same as "no research needed".
    Unknown { reason: UnknownUnlockReason },
    /// Hidden by the spoiler setting.
    Concealed,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[cfg_attr(test, ts(export, export_to = "../../src/lib/generated/"))]
#[serde(rename_all = "camelCase")]
pub enum UnknownUnlockReason {
    /// The item names a project that is not in the data.
    MissingProject,
    /// Its project is not in the item's scenario.
    NotInScenario,
    InvalidField,
    /// A region or base defense weapon, which the game assigns by itself.
    DefenseMount,
}

impl From<&equipment::UnknownReason> for UnknownUnlockReason {
    fn from(reason: &equipment::UnknownReason) -> Self {
        use equipment::UnknownReason::*;
        match reason {
            MissingProject(_) => Self::MissingProject,
            NotInScenario(_) => Self::NotInScenario,
            InvalidField => Self::InvalidField,
            DefenseMount => Self::DefenseMount,
        }
    }
}

/// How far a campaign is from an item's project.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[cfg_attr(test, ts(export, export_to = "../../src/lib/generated/"))]
#[serde(rename_all = "camelCase")]
pub struct EquipmentResearch {
    pub state: EquipmentResearchState,
    /// Status of the project itself.
    pub status: PlanStatus,
    /// The project is a goal of the campaign.
    pub goal: bool,
    /// Steps the current plan lacks if the project were its last goal, each counted once.
    pub steps: usize,
    /// Remaining points of those steps: global techs and faction projects apart.
    pub cost: PlanChange,
    /// "Any of" requirements among those steps that Auto decides for now.
    pub choices: usize,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[cfg_attr(test, ts(export, export_to = "../../src/lib/generated/"))]
#[serde(rename_all = "camelCase")]
pub enum EquipmentResearchState {
    Complete,
    /// Not completed, but a step of the current plan: costs nothing on top of it.
    Planned,
    /// Would add steps to the plan.
    Additional,
}

/// Goals and picks to try on a campaign.
#[derive(Debug, Clone, Default, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[cfg_attr(test, ts(export, export_to = "../../src/lib/generated/"))]
#[serde(rename_all = "camelCase")]
pub struct GoalRequest {
    /// Techs, projects, or equipment (which stands for its project), in goal order.
    #[cfg_attr(test, ts(as = "Vec<EntityKey>"))]
    pub targets: Vec<String>,
    /// Added to the campaign's picks, replacing those for the same requirement.
    #[serde(default)]
    pub picks: Vec<PlanPick>,
    /// The player accepts Auto's option for the requirements left undecided.
    #[serde(default)]
    pub accept_auto: bool,
    /// Show gameplay spoilers.
    #[serde(default)]
    pub spoilers: bool,
}

/// What adding goals to a campaign would change. The campaign itself is not touched.
#[derive(Debug, Clone, Serialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[cfg_attr(test, ts(export, export_to = "../../src/lib/generated/"))]
#[serde(rename_all = "camelCase")]
pub struct GoalPreview {
    /// Parallel to the request's targets.
    pub targets: Vec<GoalTarget>,
    /// The campaign with all new goals (after its own) and picks, to save as one edit. `None` while
    /// `blocked`.
    pub candidate: Option<Campaign>,
    pub blocked: Option<GoalBlock>,
    /// Steps the current plan lacks, in research order.
    pub added: Vec<PlanStep>,
    /// Steps of the current plan that new picks make unnecessary.
    pub removed: Vec<PlanStep>,
    /// Steps on the way to the targets that the current plan has already.
    pub planned: Vec<EntityRef>,
    /// Completed research that the way to the targets builds on directly.
    pub complete: Vec<EntityRef>,
    /// "Any of" requirements on the way to the targets or among the added steps.
    pub choices: Vec<RouteChoice>,
    /// Change of the plan's remaining points: the added steps less the removed ones.
    pub change: PlanChange,
    /// Remaining points of the whole plan with the change.
    pub tech_cost: f64,
    pub project_cost: f64,
    /// Added steps left out of `added` because the spoiler setting hides them (they are in the
    /// costs).
    pub concealed: usize,
}

#[derive(Debug, Clone, Serialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[cfg_attr(test, ts(export, export_to = "../../src/lib/generated/"))]
#[serde(rename_all = "camelCase")]
pub struct GoalTarget {
    pub entity: EntityRef,
    /// The research it stands for, if that may be told.
    pub goal: Option<EntityRef>,
    pub state: GoalTargetState,
    /// How equipment is unlocked (`None` for research).
    pub unlock: Option<EquipmentUnlock>,
    /// Drives: what else the ship needs.
    pub power_plant: Option<PowerPlantNeed>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[cfg_attr(test, ts(export, export_to = "../../src/lib/generated/"))]
#[serde(rename_all = "camelCase")]
pub enum GoalTargetState {
    /// A new goal whose research the plan lacks.
    Add,
    /// A new goal that is a step of the plan already.
    Planned,
    /// A goal already: nothing to add.
    Goal,
    /// Researched already: nothing to add.
    Complete,
    /// Equipment available from the start: nothing to add.
    NoResearch,
    /// Can't be researched or built in this campaign.
    Unavailable,
    /// No verified unlock, or one the spoiler setting hides. Offer the wiki page instead.
    Unknown,
}

/// Why there is no candidate to save.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[cfg_attr(test, ts(export, export_to = "../../src/lib/generated/"))]
#[serde(rename_all = "camelCase")]
pub enum GoalBlock {
    /// A target is `unavailable` or `unknown`.
    Target,
    /// Every target is a goal, completed or needs no research, and no pick changes.
    Nothing,
    /// A choice is `undecided`: pick an option, or accept Auto's.
    Choice,
}

#[derive(Debug, Clone, Serialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[cfg_attr(test, ts(export, export_to = "../../src/lib/generated/"))]
#[serde(rename_all = "camelCase")]
pub struct RouteChoice {
    /// As in the plan with the change.
    pub choice: PlanChoice,
    /// Belongs to an added step and has no pick.
    pub undecided: bool,
}

/// A drive needs a power plant of a fitting class and output. Buildable only with its own research.
#[derive(Debug, Clone, Serialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[cfg_attr(test, ts(export, export_to = "../../src/lib/generated/"))]
#[serde(rename_all = "camelCase")]
pub struct PowerPlantNeed {
    /// The class the drive asks for, as in the `requiredPowerPlant` facet.
    pub class: String,
    pub label: String,
    /// Plants that can run it (`None`: its demand is not known).
    pub plants: Option<Vec<EquipmentOption>>,
}

#[derive(Debug, Clone, Serialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[cfg_attr(test, ts(export, export_to = "../../src/lib/generated/"))]
#[serde(rename_all = "camelCase")]
pub struct EquipmentOption {
    pub entity: EntityRef,
    pub unlock: EquipmentUnlock,
    /// On top of the previewed plan.
    pub research: Option<EquipmentResearch>,
}
