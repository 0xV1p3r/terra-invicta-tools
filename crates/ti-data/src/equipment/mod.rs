//! Equipment to compare and research: typed rows per category, and what unlocks each item.
//!
//! ```no_run
//! # let ds = ti_data::DataRoot::open("data")?.latest()?;
//! # let texts = ti_data::Texts::load(&ds, "en")?;
//! use ti_data::equipment::{EquipmentCategory, EquipmentFilter, SortOrder};
//! let view = ds.overview();
//! let spoilers = std::collections::HashSet::<ti_data::EntityId>::new();
//! let table = view.equipment(&texts, EquipmentCategory::Drive, &|id| !spoilers.contains(&id));
//! let mut rows = table.select(&EquipmentFilter::default().with("driveClass", "Fusion_Thermal"));
//! table.sort(&mut rows, "thrust", SortOrder::Descending, Some(6));
//! # Ok::<(), ti_data::Error>(())
//! ```
//!
//! Visibility comes first: whatever the caller's `visible` rejects never reaches a row, a facet
//! option or a count. Pass a check based on the scope *without* its faction, or items that are
//! hidden through a project of another faction lose that link.

mod columns;
#[cfg(test)]
mod tests;
mod unlock;

use std::cmp::Ordering;
use std::collections::{BTreeMap, BTreeSet, HashMap};

use serde_json::Value;

pub use columns::{Better, Cell, Column, Unit, parse_grouped_number};
pub use unlock::{EquipmentUnlock, UnavailableReason, UnknownReason};

use crate::dataset::EntityId;
use crate::model::{self, Kind, PartKind};
use crate::search::normalize;
use crate::text::{Texts, humanize, to_plain};
use crate::view::View;

/// One comparison table. Weapon classes are separate: their damage has different bases.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, PartialOrd, Ord)]
pub enum EquipmentCategory {
    Drive,
    PowerPlant,
    Radiator,
    Battery,
    Armor,
    Laser,
    MagneticGun,
    Gun,
    Missile,
    ParticleWeapon,
    PlasmaWeapon,
    HabModule,
}

impl EquipmentCategory {
    pub const ALL: [EquipmentCategory; 12] = [
        EquipmentCategory::Drive,
        EquipmentCategory::PowerPlant,
        EquipmentCategory::Radiator,
        EquipmentCategory::Battery,
        EquipmentCategory::Armor,
        EquipmentCategory::Laser,
        EquipmentCategory::MagneticGun,
        EquipmentCategory::Gun,
        EquipmentCategory::Missile,
        EquipmentCategory::ParticleWeapon,
        EquipmentCategory::PlasmaWeapon,
        EquipmentCategory::HabModule,
    ];

    pub fn of(kind: Kind) -> Option<EquipmentCategory> {
        EquipmentCategory::ALL.into_iter().find(|c| c.kind() == kind)
    }

    pub fn kind(self) -> Kind {
        Kind::ShipPart(match self {
            EquipmentCategory::Drive => PartKind::Drive,
            EquipmentCategory::PowerPlant => PartKind::PowerPlant,
            EquipmentCategory::Radiator => PartKind::Radiator,
            EquipmentCategory::Battery => PartKind::Battery,
            EquipmentCategory::Armor => PartKind::Armor,
            EquipmentCategory::Laser => PartKind::Laser,
            EquipmentCategory::MagneticGun => PartKind::MagneticGun,
            EquipmentCategory::Gun => PartKind::Gun,
            EquipmentCategory::Missile => PartKind::Missile,
            EquipmentCategory::ParticleWeapon => PartKind::ParticleWeapon,
            EquipmentCategory::PlasmaWeapon => PartKind::PlasmaWeapon,
            EquipmentCategory::HabModule => return Kind::HabModule,
        })
    }

    pub fn template(self) -> &'static str {
        match self.kind() {
            Kind::ShipPart(part) => part.template(),
            _ => model::HAB_MODULE,
        }
    }

    pub fn is_weapon(self) -> bool {
        matches!(self.kind(), Kind::ShipPart(part) if part.is_weapon())
    }

    /// The category's columns, in display order. A table's cells are parallel to them.
    pub fn columns(self) -> Vec<Column> {
        columns::specs(self).map(|s| s.column).collect()
    }
}

/// A property to filter by. An item can have several values of one facet.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct FacetValue {
    /// Stable facet key, such as `driveClass`.
    pub facet: &'static str,
    /// Stable identifier from the data.
    pub value: String,
    /// Localized where the game has a string, else English.
    pub label: String,
}

/// The options of one facet among some rows, in order of appearance.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Facet {
    pub key: &'static str,
    /// English label; translate by `key`.
    pub label: &'static str,
    pub options: Vec<FacetOption>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct FacetOption {
    pub value: String,
    pub label: String,
    /// Rows having it.
    pub count: usize,
}

/// A drive with a certain number of thrusters.
#[derive(Debug, Clone)]
pub struct ThrusterVariant {
    pub thrusters: u32,
    pub id: EntityId,
    pub key: String,
    pub name: String,
    pub cells: Vec<Cell>,
}

#[derive(Debug, Clone)]
pub struct EquipmentRow {
    /// The item; for a drive family its variant with the fewest thrusters (`x1`).
    pub id: EntityId,
    /// Stable [`entity key`](crate::entity_key) of `id`, for selections and pins.
    pub key: String,
    /// Localized; a drive family's name has no thruster count.
    pub name: String,
    pub unlock: EquipmentUnlock,
    pub facets: Vec<FacetValue>,
    /// Values of `id`, parallel to [`EquipmentTable::columns`].
    pub cells: Vec<Cell>,
    /// Drives only: every variant in this scope, `id` included, fewest thrusters first.
    pub variants: Vec<ThrusterVariant>,
    /// Hab modules: the visible module this one is an upgrade of. Not an unlock condition.
    pub upgrades_from: Option<EntityId>,
}

impl EquipmentRow {
    /// The cells to compare at `thrusters`, or `None` if the drive has no such variant. Without a
    /// count, and for everything but drives, the row's own cells.
    pub fn cells_at(&self, thrusters: Option<u32>) -> Option<&[Cell]> {
        match thrusters {
            Some(n) if !self.variants.is_empty() => self.variants.iter().find(|v| v.thrusters == n).map(|v| &*v.cells),
            _ => Some(&self.cells),
        }
    }

    pub fn has(&self, facet: &str, value: &str) -> bool {
        self.facets.iter().any(|f| f.facet == facet && f.value == value)
    }
}

/// All visible items of a category in one scope.
#[derive(Debug, Clone)]
pub struct EquipmentTable {
    pub category: EquipmentCategory,
    pub columns: Vec<Column>,
    /// In the game's load order.
    pub rows: Vec<EquipmentRow>,
}

/// Rows must match the text and, for every facet listed, at least one of its values.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct EquipmentFilter {
    /// Part of the name, ignoring case and diacritics.
    pub text: String,
    pub facets: BTreeMap<String, BTreeSet<String>>,
}

impl EquipmentFilter {
    /// Also accept `value` of `facet`.
    pub fn with(mut self, facet: &str, value: &str) -> Self {
        self.facets.entry(facet.into()).or_default().insert(value.into());
        self
    }

    pub fn matches(&self, row: &EquipmentRow) -> bool {
        normalize(&row.name).contains(&normalize(&self.text))
            && self
                .facets
                .iter()
                .all(|(facet, values)| values.is_empty() || values.iter().any(|v| row.has(facet, v)))
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum SortOrder {
    Ascending,
    Descending,
}

impl EquipmentTable {
    pub fn column(&self, key: &str) -> Option<usize> {
        self.columns.iter().position(|c| c.key == key)
    }

    /// `None` for an unknown column. A drive without that thruster count is not applicable.
    pub fn cell(&self, row: &EquipmentRow, column: &str, thrusters: Option<u32>) -> Option<Cell> {
        let i = self.column(column)?;
        Some(row.cells_at(thrusters).map_or(Cell::NotApplicable, |cells| cells[i]))
    }

    pub fn select(&self, filter: &EquipmentFilter) -> Vec<&EquipmentRow> {
        self.rows.iter().filter(|r| filter.matches(r)).collect()
    }

    /// Stable sort on the raw values. Rows without a value come last in both directions.
    /// `false`, and no change, for an unknown column.
    pub fn sort(&self, rows: &mut [&EquipmentRow], column: &str, order: SortOrder, thrusters: Option<u32>) -> bool {
        if self.column(column).is_none() {
            return false;
        }
        let value = |r: &EquipmentRow| self.cell(r, column, thrusters).and_then(Cell::value);
        rows.sort_by(|a, b| match (value(a), value(b)) {
            (Some(a), Some(b)) if order == SortOrder::Ascending => a.total_cmp(&b),
            (Some(a), Some(b)) => b.total_cmp(&a),
            (a, b) => b.is_some().cmp(&a.is_some()),
        });
        true
    }

    /// The filter options of all rows.
    pub fn facets(&self) -> Vec<Facet> {
        facets(self.rows.iter())
    }
}

/// The filter options and counts of `rows`, for example those left by another filter.
pub fn facets<'r>(rows: impl IntoIterator<Item = &'r EquipmentRow>) -> Vec<Facet> {
    let mut out: Vec<Facet> = Vec::new();
    for value in rows.into_iter().flat_map(|r| &r.facets) {
        let i = out.iter().position(|f| f.key == value.facet).unwrap_or_else(|| {
            out.push(Facet {
                key: value.facet,
                label: facet_label(value.facet),
                options: Vec::new(),
            });
            out.len() - 1
        });
        let options = &mut out[i].options;
        match options.iter_mut().find(|o| o.value == value.value) {
            Some(o) => o.count += 1,
            None => options.push(FacetOption {
                value: value.value.clone(),
                label: value.label.clone(),
                count: 1,
            }),
        }
    }
    out
}

fn facet_label(key: &str) -> &'static str {
    match key {
        "unlock" => "Research",
        "driveClass" => "Class",
        "propellant" => "Propellant",
        "requiredPowerPlant" => "Power plant",
        "cooling" => "Cooling",
        "powerPlantClass" => "Class",
        "radiatorType" => "Type",
        "slot" => "Slot",
        "mount" => "Mount",
        "mode" => "Mode",
        "warhead" => "Warhead",
        "dispersion" => "Beam",
        "function" => "Function",
        "tier" => "Tier",
        "habType" => "Location",
        "specialRule" => "Special rule",
        _ => "",
    }
}

/// Whether a power plant of class `plant` can run a drive asking for `required`
/// (`TIDriveTemplate.IsCompatible`; the output must also suffice, see [`View::drive_power_plants`]).
pub fn power_plant_class_fits(required: &str, plant: &str) -> bool {
    match required {
        "Any_General" => true,
        "Any_Magnetic_Confinement_Fusion" => matches!(
            plant,
            "Any_Magnetic_Confinement_Fusion" | "Hybrid_Confinement_Fusion" | "Toroid_Magnetic_Confinement_Fusion" | "Mirrored_Magnetic_Confinement_Fusion"
        ),
        "Solid_Core_Fission" | "Liquid_Core_Fission" if plant == "Molten_Salt_Core_Fission" => true,
        _ => required == plant,
    }
}

/// The variants of a drive differ in the last character of their name (`GridDrivex1`…`x6`).
fn thruster_family(name: &str, record: &Value) -> Option<(String, u32)> {
    let n = name.chars().last()?.to_digit(10).filter(|n| (1..=6).contains(n))?;
    let family = name[..name.len() - 1].strip_suffix('x')?;
    (record.get("thrusters").and_then(Value::as_u64) == Some(u64::from(n))).then(|| (family.to_string(), n))
}

/// Visible items of a category in load order, leaving out what nobody can pick. Drive variants
/// sharing a name and a project form one entry, fewest thrusters first; others stand alone.
fn families(view: &View<'_>, category: EquipmentCategory, visible: &dyn Fn(EntityId) -> bool) -> Vec<Vec<EntityId>> {
    let mut out: Vec<Vec<(u32, EntityId)>> = Vec::new();
    let mut index: HashMap<(String, Option<&Value>), usize> = HashMap::new();
    for id in view.entities(category.template()).filter(|id| visible(*id)) {
        let Some(record) = view.record(id).filter(|r| !unlock::is_unlisted(r)) else {
            continue;
        };
        let family = (category == EquipmentCategory::Drive)
            .then(|| thruster_family(&view.dataset().entity(id).data_name, record))
            .flatten();
        let Some((family, n)) = family else {
            out.push(vec![(0, id)]);
            continue;
        };
        let i = *index.entry((family, record.get("requiredProjectName"))).or_insert(out.len());
        if i == out.len() {
            out.push(Vec::new());
        }
        out[i].push((n, id));
    }
    out.into_iter()
        .map(|mut family| {
            family.sort_by_key(|(n, _)| *n);
            family.into_iter().map(|(_, id)| id).collect()
        })
        .collect()
}

/// `Grid Drive x1` → `Grid Drive`; some languages write `×` or no space.
fn family_name(name: &str) -> &str {
    name.strip_suffix(|c: char| c.is_ascii_digit())
        .map(str::trim_end)
        .and_then(|n| n.strip_suffix(['x', '×', 'х']))
        .map(str::trim_end)
        .filter(|n| !n.is_empty())
        .unwrap_or(name)
}

fn row_facets(texts: &Texts, category: EquipmentCategory, r: &Value, unlock: &EquipmentUnlock) -> Vec<FacetValue> {
    let mut out = Vec::new();
    let mut add = |facet, value: &str, label: String| {
        out.push(FacetValue {
            facet,
            value: value.into(),
            label,
        });
    };
    let text = |key| r.get(key).and_then(Value::as_str);
    let flag = |key| r.get(key).and_then(Value::as_bool).unwrap_or(false);
    let number = |key| r.get(key).and_then(Value::as_f64).unwrap_or(0.0);
    // (facet, field, prefix of the game's strings)
    let enums: &[(&'static str, &str, &str)] = match category {
        EquipmentCategory::Drive => &[
            ("driveClass", "driveClassification", "TIDriveTemplate.Class."),
            ("propellant", "propellant", "TIDriveTemplate."),
            ("requiredPowerPlant", "requiredPowerPlant", "TIPowerPlantTemplate.PowerPlantRequirement."),
        ],
        EquipmentCategory::PowerPlant => &[("powerPlantClass", "powerPlantClass", "TIPowerPlantTemplate.PowerPlantRequirement.")],
        EquipmentCategory::Radiator => &[("radiatorType", "radiatorType", "")],
        EquipmentCategory::Missile => &[("warhead", "warheadClass", "TIMissileTemplate.WarheadType.")],
        EquipmentCategory::ParticleWeapon => &[("dispersion", "dispersionModel", "")],
        _ => &[],
    };
    for &(facet, field, prefix) in enums {
        if let Some(value) = text(field) {
            let localized = (!prefix.is_empty()).then(|| texts.get(&format!("{prefix}{value}"))).flatten();
            add(facet, value, localized.map(to_plain).unwrap_or_else(|| humanize(value)));
        }
    }
    if category == EquipmentCategory::Drive
        && let Some(open) = columns::open_cycle(r)
    {
        let (value, label) = if open { ("open", "Open cycle") } else { ("closed", "Closed cycle") };
        add("cooling", value, label.into());
    }
    if category.is_weapon() {
        if let Some(mount) = text("mount") {
            // TIShipWeaponTemplate.noseWeapon, hullWeapon, fighterOnlyWeapon
            let slot = match mount {
                "HalfNose" | "HalfHull" => Some(("fighter", "Fighter")),
                "OneNose" | "TwoNoseHoriz" | "TwoNoseVert" | "ThreeNoseAngle" | "FourNose" => Some(("nose", "Nose")),
                "OneHull" | "TwoHullHoriz" | "TwoHullVert" | "ThreeHullHoriz" | "FourHull" => Some(("hull", "Hull")),
                _ => None,
            };
            if let Some((value, label)) = slot {
                add("slot", value, label.into());
            }
            add("mount", mount, humanize(mount));
        }
        for (field, value, label) in [("attackMode", "attack", "Attack"), ("defenseMode", "defense", "Defense")] {
            if flag(field) {
                add("mode", value, label.into());
            }
        }
    }
    if category == EquipmentCategory::HabModule {
        let has_bonus = r.get("techBonuses").and_then(Value::as_array).is_some_and(|b| !b.is_empty());
        for (is, value, label) in [
            (flag("coreModule"), "core", "Core"),
            (number("power") > 0.0, "power", "Power"),
            (flag("mine"), "mining", "Mining"),
            (has_bonus || number("incomeResearch_month") > 0.0, "research", "Research"),
            (number("missionControl") > 0.0, "missionControl", "Mission control"),
            (flag("spaceCombatModule"), "defense", "Defense"),
            (flag("allowsShipConstruction"), "shipyard", "Shipyard"),
            (flag("allowsResupply"), "resupply", "Resupply"),
            // Absent means 1, like in the game.
            (
                r.get("constructionTimeModifier").and_then(Value::as_f64).is_some_and(|m| m < 1.0),
                "construction",
                "Construction",
            ),
        ] {
            if is {
                add("function", value, label.into());
            }
        }
        if let Some(tier) = r.get("tier").and_then(Value::as_u64) {
            add("tier", &tier.to_string(), format!("Tier {tier}"));
        }
        if let Some(hab_type) = text("habType") {
            let label = match hab_type {
                "Any" => "Station or base".into(),
                t => humanize(t),
            };
            add("habType", hab_type, label);
        }
        for rule in r.get("specialRules").and_then(Value::as_array).into_iter().flatten().filter_map(Value::as_str) {
            add("specialRule", rule, humanize(rule));
        }
    }
    let (value, label) = unlock.id();
    add("unlock", value, label.into());
    out
}

impl View<'_> {
    /// The comparison table of a category. Items that `visible` rejects are left out before
    /// anything is derived from them, as are items nobody can pick (wrecks and the lasers of
    /// region and base defenses; [`View::equipment_unlock`] still answers for those).
    pub fn equipment(&self, texts: &Texts, category: EquipmentCategory, visible: &dyn Fn(EntityId) -> bool) -> EquipmentTable {
        let specs: Vec<_> = columns::specs(category).collect();
        let cells = |id| {
            let record = self.record(id).unwrap_or(&Value::Null);
            specs.iter().map(|s| s.cell(record)).collect::<Vec<_>>()
        };
        let row = |family: Vec<EntityId>| {
            let id = family[0];
            let record = self.record(id)?;
            let unlock = match self.equipment_unlock(id)? {
                u if u.project().is_some_and(|p| !visible(p)) => EquipmentUnlock::Concealed,
                // Carries the hidden project's id as well.
                EquipmentUnlock::Unknown(UnknownReason::NotInScenario(p)) if !visible(p) => EquipmentUnlock::Concealed,
                u => u,
            };
            let entity = self.dataset().entity(id);
            let name = self.name(texts, id);
            let is_family = category == EquipmentCategory::Drive && thruster_family(&entity.data_name, record).is_some();
            let variants = family
                .iter()
                .filter(|_| category == EquipmentCategory::Drive)
                .filter_map(|&v| {
                    Some(ThrusterVariant {
                        thrusters: self.record(v)?.get("thrusters")?.as_u64()?.try_into().ok()?,
                        id: v,
                        key: self.dataset().entity(v).key(),
                        name: self.name(texts, v),
                        cells: cells(v),
                    })
                })
                .collect();
            Some(EquipmentRow {
                id,
                key: entity.key(),
                name: if is_family { family_name(&name).to_string() } else { name },
                facets: row_facets(texts, category, record, &unlock),
                unlock,
                cells: cells(id),
                variants,
                upgrades_from: record
                    .get("upgradesFromName")
                    .and_then(Value::as_str)
                    .and_then(|n| self.find(model::HAB_MODULE, n))
                    .filter(|m| visible(*m)),
            })
        };
        EquipmentTable {
            category,
            columns: specs.iter().map(|s| s.column).collect(),
            rows: families(self, category, visible).into_iter().filter_map(row).collect(),
        }
    }

    /// Visible power plants that can run `drive` (a variant with its thruster count): class and
    /// maximum output fit. `None` if `drive` isn't a drive here or its demand can't be determined.
    pub fn drive_power_plants(&self, drive: EntityId, visible: &dyn Fn(EntityId) -> bool) -> Option<Vec<EntityId>> {
        if self.kind(drive) != Kind::ShipPart(PartKind::Drive) {
            return None;
        }
        let record = self.record(drive)?;
        let required = record.get("requiredPowerPlant").and_then(Value::as_str)?;
        // The game computes both sides in f32; allow for the rounding.
        let demand = columns::required_power(record)? * (1.0 - 1e-6);
        let fits = |plant: &EntityId| {
            let Some(r) = self.record(*plant) else { return false };
            let class = r.get("powerPlantClass").and_then(Value::as_str);
            let output = r.get("maxOutput_GW").and_then(Value::as_f64);
            class.is_some_and(|c| power_plant_class_fits(required, c)) && output.is_some_and(|o| o.total_cmp(&demand) != Ordering::Less)
        };
        let plants = self.entities(PartKind::PowerPlant.template());
        Some(plants.filter(|p| visible(*p)).filter(fits).collect())
    }
}
