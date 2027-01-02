//! Typed columns per equipment category. The formulas are the game's own (class and member are
//! named where a value is derived), so strings it ignores, such as `"req power"`, are not used.

use serde_json::Value;

use super::EquipmentCategory;

/// A comparison value. Only [`Cell::Value`] takes part in sorting.
#[derive(Debug, Clone, Copy, PartialEq)]
pub enum Cell {
    /// Known, in the column's unit. A known zero is a value.
    Value(f64),
    /// The column applies, but the data lacks something it needs.
    Missing,
    /// The column makes no sense for this item.
    NotApplicable,
}

impl Cell {
    pub fn value(self) -> Option<f64> {
        match self {
            Cell::Value(v) => Some(v),
            _ => None,
        }
    }

    fn of(value: Option<f64>) -> Cell {
        value.filter(|v| v.is_finite()).map_or(Cell::Missing, Cell::Value)
    }
}

/// Canonical unit of a column. Values are never rescaled for display here.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum Unit {
    /// A plain count or rating.
    None,
    /// 0..1, usually shown as a percentage.
    Fraction,
    Multiplier,
    Newton,
    KmPerSecond,
    Gigawatt,
    Megawatt,
    Gigajoule,
    Megajoule,
    GigajoulePerTonne,
    Tonne,
    TonnePerGigawatt,
    Kilogram,
    Centimetre,
    Kilometre,
    Nanometre,
    Radian,
    Milliradian,
    Second,
    Minute,
    Day,
    PerMonth,
    ArmorPoints,
    StandardGravity,
    DegreesPerSecond,
}

impl Unit {
    pub fn symbol(self) -> &'static str {
        match self {
            Unit::None | Unit::Fraction => "",
            Unit::Multiplier => "×",
            Unit::Newton => "N",
            Unit::KmPerSecond => "km/s",
            Unit::Gigawatt => "GW",
            Unit::Megawatt => "MW",
            Unit::Gigajoule => "GJ",
            Unit::Megajoule => "MJ",
            Unit::GigajoulePerTonne => "GJ/t",
            Unit::Tonne => "t",
            Unit::TonnePerGigawatt => "t/GW",
            Unit::Kilogram => "kg",
            Unit::Centimetre => "cm",
            Unit::Kilometre => "km",
            Unit::Nanometre => "nm",
            Unit::Radian => "rad",
            Unit::Milliradian => "mrad",
            Unit::Second => "s",
            Unit::Minute => "min",
            Unit::Day => "days",
            Unit::PerMonth => "/month",
            Unit::ArmorPoints => "points",
            Unit::StandardGravity => "g",
            Unit::DegreesPerSecond => "°/s",
        }
    }
}

/// Which direction is an advantage, all else equal.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum Better {
    Higher,
    Lower,
    /// A trade-off, or not established. Don't highlight a "best" value.
    Neutral,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Column {
    /// Stable within its category.
    pub key: &'static str,
    /// English label; translate by `key`.
    pub label: &'static str,
    pub unit: Unit,
    pub better: Better,
    /// What the value is based on, where the label could mislead.
    pub note: Option<&'static str>,
}

enum Get {
    /// Raw number; absent means missing.
    Field(&'static str),
    /// Raw number; absent means the default of the game's field.
    Default(&'static str, f64),
    Calc(fn(&Value) -> Cell),
    /// Monthly upkeep of a resource, crew included.
    Upkeep(&'static str),
    /// `techBonuses[]` of a research category.
    TechBonus(&'static str),
}

pub(super) struct Spec {
    pub column: Column,
    get: Get,
}

const fn spec(key: &'static str, label: &'static str, unit: Unit, better: Better, get: Get) -> Spec {
    Spec {
        column: Column {
            key,
            label,
            unit,
            better,
            note: None,
        },
        get,
    }
}

impl Spec {
    const fn note(mut self, note: &'static str) -> Spec {
        self.column.note = Some(note);
        self
    }

    pub fn cell(&self, r: &Value) -> Cell {
        match self.get {
            Get::Field(f) => Cell::of(num(r, f)),
            Get::Default(f, default) => Cell::of(num_or(r, f, default)),
            Get::Calc(f) => f(r),
            Get::Upkeep(resource) => Cell::of(upkeep(r, resource)),
            Get::TechBonus(category) => Cell::of(tech_bonus(r, category)),
        }
    }
}

/// Parse a number as the data files write them in strings: plain (`"0.290"`) or with thousands
/// separators in the right places (`"1,440.000"`). Anything else, such as `"1,44"`, is `None`.
pub fn parse_grouped_number(text: &str) -> Option<f64> {
    let text = text.trim();
    let digits = text.strip_prefix('-').unwrap_or(text);
    let (integer, fraction) = match digits.split_once('.') {
        Some((i, f)) => (i, Some(f)),
        None => (digits, None),
    };
    let numeric = |s: &str| !s.is_empty() && s.bytes().all(|b| b.is_ascii_digit());
    if fraction.is_some_and(|f| !numeric(f)) {
        return None;
    }
    let mut groups = integer.split(',');
    let first = groups.next()?;
    let grouped = integer.contains(',');
    if !numeric(first) || (grouped && first.len() > 3) || !groups.all(|g| g.len() == 3 && numeric(g)) {
        return None;
    }
    text.replace(',', "").parse().ok()
}

fn num(r: &Value, field: &str) -> Option<f64> {
    let v = r.get(field)?;
    v.as_f64().or_else(|| parse_grouped_number(v.as_str()?))
}

/// `default` only for an absent field: an unreadable one stays missing.
fn num_or(r: &Value, field: &str, default: f64) -> Option<f64> {
    match r.get(field) {
        None | Some(Value::Null) => Some(default),
        Some(_) => num(r, field),
    }
}

fn positive(r: &Value, field: &str) -> Option<f64> {
    num(r, field).filter(|v| *v > 0.0)
}

fn text<'r>(r: &'r Value, field: &str) -> Option<&'r str> {
    r.get(field).and_then(Value::as_str)
}

// ---- drives ----------------------------------------------------------------

/// `TIDriveTemplate.thrustPower_GW`. `thrust_N` is already the total of the record's thrusters.
fn thrust_power(r: &Value) -> Option<f64> {
    Some(num(r, "thrust_N")? * num(r, "EV_kps")? / 2e6)
}

/// `TIDriveTemplate.selfPowered`: drives that take nothing from the power plant.
fn self_powered(r: &Value) -> Option<bool> {
    match text(r, "driveClassification")? {
        "Chemical" | "Fission_Pulse" | "NuclearSaltWater" | "Fusion_Pulse" => Some(true),
        "Electrothermal" | "Electromagnetic" | "Electrostatic" | "Fission_Thermal" | "Fusion_Thermal" | "Antimatter" => Some(false),
        _ => None,
    }
}

/// `TIDriveTemplate.powerRequirement_GW`.
pub(super) fn required_power(r: &Value) -> Option<f64> {
    if self_powered(r)? {
        Some(0.0)
    } else {
        Some(thrust_power(r)? / positive(r, "efficiency")?)
    }
}

/// `TIDriveTemplate.openCycleCooling`: `Calc` is open for pulse drives and from 3 kg/s per thruster.
pub(super) fn open_cycle(r: &Value) -> Option<bool> {
    match text(r, "cooling")? {
        "Open" => Some(true),
        "Closed" => Some(false),
        "Calc" => {
            if matches!(text(r, "driveClassification")?, "Fission_Pulse" | "Fusion_Pulse") {
                return Some(true);
            }
            let flow = num(r, "thrust_N")? / positive(r, "thrusters")? / (positive(r, "EV_kps")? * 1000.0);
            Some(flow >= 3.0)
        }
        _ => None,
    }
}

const DRIVE: &[Spec] = &[
    spec("thrust", "Thrust", Unit::Newton, Better::Higher, Get::Field("thrust_N")).note("Total of all thrusters"),
    spec("exhaustVelocity", "Exhaust velocity", Unit::KmPerSecond, Better::Higher, Get::Field("EV_kps")),
    spec(
        "requiredPower",
        "Required power",
        Unit::Gigawatt,
        Better::Neutral,
        Get::Calc(|r| Cell::of(required_power(r))),
    )
    .note("For all thrusters. Chemical, pulse and nuclear salt water drives power themselves"),
    spec(
        "thrustPower",
        "Thrust power",
        Unit::Gigawatt,
        Better::Neutral,
        Get::Calc(|r| Cell::of(thrust_power(r))),
    ),
    spec("efficiency", "Efficiency", Unit::Fraction, Better::Higher, Get::Field("efficiency")),
    spec("combatThrust", "Combat thrust", Unit::Multiplier, Better::Higher, Get::Field("thrustCap")),
    // TIDriveTemplate.buildMass_tons
    spec(
        "mass",
        "Drive mass",
        Unit::Tonne,
        Better::Neutral,
        Get::Calc(|r| Cell::of((|| Some(num(r, "flatMass_tons")? + thrust_power(r)? * num(r, "specificPower_kgMW")?))())),
    )
    .note("0 means the drive adds no mass of its own; its power plant still does"),
];

// ---- power, heat and armor ---------------------------------------------------

const CREW: Spec = spec("crew", "Crew", Unit::None, Better::Neutral, Get::Default("crew", 0.0));

const POWER_PLANT: &[Spec] = &[
    spec(
        "specificMass",
        "Mass per power",
        Unit::TonnePerGigawatt,
        Better::Lower,
        Get::Field("specificPower_tGW"),
    )
    .note("The plant is sized to the ship's demand, at least 1 t"),
    spec("efficiency", "Efficiency", Unit::Fraction, Better::Higher, Get::Field("efficiency")),
    spec("maxOutput", "Max output to drive", Unit::Gigawatt, Better::Higher, Get::Field("maxOutput_GW")).note("A limit, not the installed size"),
    CREW,
];

const RADIATOR: &[Spec] = &[
    // TIRadiatorTemplate.tonsPerGW
    spec(
        "specificMass",
        "Mass per waste heat",
        Unit::TonnePerGigawatt,
        Better::Lower,
        Get::Calc(|r| Cell::of(positive(r, "specificPower_2s_KWkg").map(|p| 1000.0 / p))),
    ),
    spec(
        "vulnerability",
        "Vulnerability when deployed",
        Unit::None,
        Better::Lower,
        Get::Field("vulnerability"),
    ),
    CREW,
];

const BATTERY: &[Spec] = &[
    spec("capacity", "Capacity", Unit::Gigajoule, Better::Higher, Get::Field("energyCapacity_GJ")),
    spec("rechargeRate", "Recharge rate", Unit::Gigawatt, Better::Higher, Get::Field("rechargeRate_GJs")),
    spec(
        "timeToFull",
        "Time to full charge",
        Unit::Minute,
        Better::Lower,
        Get::Calc(|r| Cell::of((|| Some(num(r, "energyCapacity_GJ")? / positive(r, "rechargeRate_GJs")? / 60.0))())),
    ),
    spec("mass", "Mass", Unit::Tonne, Better::Lower, Get::Field("mass_tons")),
    spec(
        "energyDensity",
        "Capacity per mass",
        Unit::GigajoulePerTonne,
        Better::Higher,
        Get::Calc(|r| Cell::of((|| Some(num(r, "energyCapacity_GJ")? / positive(r, "mass_tons")?))())),
    ),
    spec("hitPoints", "Hit points", Unit::None, Better::Higher, Get::Field("hp")),
    CREW,
];

/// `TIShipArmorTemplate`: one point absorbs 20 MJ on a 0.005 m² plate.
const ARMOR_POINT_MJ: f64 = 20.0;
const ARMOR_PLATE_M2: f64 = 0.005;

fn armor_point_kg(r: &Value) -> Option<f64> {
    Some(ARMOR_POINT_MJ / positive(r, "heatofVaporization_MJkg")?)
}

/// `TIShipArmorTemplate.plate_thickness_m`, in cm.
fn armor_point_cm(r: &Value) -> Option<f64> {
    Some(armor_point_kg(r)? / positive(r, "density_kgm3")? / ARMOR_PLATE_M2 * 100.0)
}

fn specialties<'r>(r: &'r Value, name: &'static str) -> impl Iterator<Item = Option<f64>> + 'r {
    let list = r.get("specialties").and_then(Value::as_array);
    list.into_iter()
        .flatten()
        .filter(move |s| text(s, "armorSpecialty") == Some(name))
        .map(|s| num(s, "value"))
}

/// Points that halve X-ray or baryonic damage: the tooltip's number, else what combat uses
/// (half-value thickness over the thickness of a point).
fn halving_points(r: &Value, specialty: &'static str, half_value: &str) -> Cell {
    let listed = specialties(r, specialty).next().flatten();
    Cell::of(listed.or_else(|| Some(num(r, half_value)? / armor_point_cm(r)?)))
}

/// `GetSpecialtyModifiers` multiplies incoming damage by the listed value, so 0.75 is a
/// resistance of 25 %, and an absent specialty is a known 0.
fn resistance(r: &Value, specialty: &'static str) -> Cell {
    Cell::of(specialties(r, specialty).try_fold(1.0, |m, v| Some(m * v?)).map(|m| 1.0 - m))
}

const ARMOR: &[Spec] = &[
    spec(
        "massPerPoint",
        "Mass per point and spot",
        Unit::Kilogram,
        Better::Lower,
        Get::Calc(|r| Cell::of(armor_point_kg(r))),
    )
    .note("For a 50 cm² spot absorbing 20 MJ. The mass on a ship depends on the hull"),
    spec(
        "thicknessPerPoint",
        "Thickness per point",
        Unit::Centimetre,
        Better::Lower,
        Get::Calc(|r| Cell::of(armor_point_cm(r))),
    ),
    spec(
        "xRayHalving",
        "Points to halve X-ray damage",
        Unit::ArmorPoints,
        Better::Lower,
        Get::Calc(|r| halving_points(r, "XRayResistance", "xRayHalfValue_cm")),
    ),
    spec(
        "baryonicHalving",
        "Points to halve baryonic damage",
        Unit::ArmorPoints,
        Better::Lower,
        Get::Calc(|r| halving_points(r, "BaryonicResistance", "baryonicHalfValue_cm")),
    ),
    spec(
        "chippingResistance",
        "Chipping resistance",
        Unit::Fraction,
        Better::Higher,
        Get::Calc(|r| resistance(r, "ChippingResistance")),
    ),
    spec(
        "kineticResistance",
        "Kinetic resistance",
        Unit::Fraction,
        Better::Higher,
        Get::Calc(|r| resistance(r, "KineticsResistance")),
    ),
    spec(
        "laserResistance",
        "Laser resistance",
        Unit::Fraction,
        Better::Higher,
        Get::Calc(|r| resistance(r, "LaserResistance")),
    ),
];

// ---- weapons -----------------------------------------------------------------

/// ½·m·v² in MJ from kg and km/s.
fn kinetic_energy(r: &Value, velocity: &str) -> Option<f64> {
    Some(0.5 * num(r, "warheadMass_kg")? * num(r, velocity)?.powi(2))
}

/// `TIMissileTemplate.BaseDamageAtRange_MJ`.
fn missile_damage(r: &Value) -> Option<f64> {
    let kinetic = match text(r, "warheadClass")? {
        "Penetrator" | "Fragmentation" => kinetic_energy(r, "deltaV_kps")?,
        "Explosive" => 0.1 * kinetic_energy(r, "deltaV_kps")?,
        // The blast is all there is, so it must be listed.
        "Nuclear" | "ShapedNuclear" | "Antimatter" => return num(r, "flatDamage_MJ"),
        _ => return None,
    };
    Some(num_or(r, "flatDamage_MJ", 0.0)? + kinetic)
}

/// `TIShipWeaponTemplate.averageCooldown_s`.
fn shot_interval(r: &Value) -> Option<f64> {
    let (shots, cooldown) = (num_or(r, "salvo_shots", 1.0)?, num(r, "cooldown_s")?);
    if shots > 1.0 {
        Some((cooldown + num_or(r, "intraSalvoCooldown_s", 0.0)? * (shots - 1.0)) / shots)
    } else {
        Some(cooldown)
    }
}

/// `TIProjectileWeaponTemplate.buildMass_tons` without magazine modules.
fn loaded_mass(r: &Value) -> Option<f64> {
    Some(num(r, "baseWeaponMass_tons")? + num(r, "magazine")? * num(r, "ammoMass_kg")? / 1000.0)
}

const fn damage(get: Get) -> Spec {
    spec("damage", "Damage", Unit::Megajoule, Better::Higher, get)
}

const WEAPON: &[Spec] = &[
    spec(
        "targetingRange",
        "Targeting range",
        Unit::Kilometre,
        Better::Higher,
        Get::Field("targetingRange_km"),
    ),
    spec("salvo", "Shots per salvo", Unit::None, Better::Neutral, Get::Default("salvo_shots", 1.0)),
    spec("cooldown", "Cooldown", Unit::Second, Better::Lower, Get::Field("cooldown_s")).note("Between salvos for weapons that fire several shots"),
    spec(
        "shotInterval",
        "Average time per shot",
        Unit::Second,
        Better::Lower,
        Get::Calc(|r| Cell::of(shot_interval(r))),
    ),
    CREW,
];

const BEAM_MASS: Spec = spec("mass", "Mass", Unit::Tonne, Better::Lower, Get::Field("baseWeaponMass_tons"));
const LOADED_MASS: Spec = spec("mass", "Mass", Unit::Tonne, Better::Lower, Get::Calc(|r| Cell::of(loaded_mass(r)))).note("With a full magazine");
const MAGAZINE: Spec = spec("magazine", "Magazine", Unit::None, Better::Higher, Get::Field("magazine"));
/// The share of the damage that wears armor down instead of penetrating.
const CHIPPING: Spec = spec("chipping", "Chipping share", Unit::Fraction, Better::Neutral, Get::Field("flatChipping"))
    .note("Share of the damage that chips armor instead of hitting directly");
const EFFICIENCY: Spec = spec("efficiency", "Efficiency", Unit::Fraction, Better::Higher, Get::Field("efficiency"));
const BEAM_DAMAGE: Spec = damage(Get::Field("shotPower_MJ")).note("Energy leaving the weapon. The effect at range also depends on the beam");
const MUZZLE_DAMAGE: Spec = damage(Get::Calc(|r| Cell::of(kinetic_energy(r, "muzzleVelocity_kps")))).note("At muzzle velocity against a target at rest");
const MUZZLE_VELOCITY: Spec = spec(
    "muzzleVelocity",
    "Muzzle velocity",
    Unit::KmPerSecond,
    Better::Higher,
    Get::Field("muzzleVelocity_kps"),
);

const LASER: &[Spec] = &[
    BEAM_DAMAGE,
    BEAM_MASS,
    EFFICIENCY,
    spec("wavelength", "Wavelength", Unit::Nanometre, Better::Neutral, Get::Field("wavelength_nm")),
    spec(
        "mirrorRadius",
        "Mirror radius",
        Unit::Centimetre,
        Better::Neutral,
        Get::Field("mirrorRadius_cm"),
    ),
    spec("beamQuality", "Beam quality (M²)", Unit::None, Better::Lower, Get::Field("beam_quality")),
    spec("jitter", "Jitter", Unit::Radian, Better::Lower, Get::Field("jitter_Rad")),
];

/// A field that only one `dispersionModel` uses.
fn dispersion(r: &Value, model: &str, field: &str) -> Cell {
    match text(r, "dispersionModel") {
        Some(m) if m == model => Cell::of(num(r, field)),
        Some("Charged" | "Neutral") => Cell::NotApplicable,
        _ => Cell::Missing,
    }
}

const PARTICLE: &[Spec] = &[
    BEAM_DAMAGE,
    BEAM_MASS,
    EFFICIENCY,
    spec("heatDamage", "Heat damage", Unit::Multiplier, Better::Neutral, Get::Field("heatFraction")),
    spec("xRayDamage", "X-ray damage", Unit::Multiplier, Better::Neutral, Get::Field("xRayFraction")),
    spec(
        "baryonicDamage",
        "Baryonic damage",
        Unit::Multiplier,
        Better::Neutral,
        Get::Field("baryonFraction"),
    ),
    spec(
        "emittance",
        "Emittance",
        Unit::Milliradian,
        Better::Lower,
        Get::Calc(|r| dispersion(r, "Neutral", "emittance_mrad")),
    ),
    spec(
        "doublingRange",
        "Spot doubling range",
        Unit::Kilometre,
        Better::Higher,
        Get::Calc(|r| dispersion(r, "Charged", "doublingRange_km")),
    ),
];

const GUN: &[Spec] = &[MUZZLE_DAMAGE, LOADED_MASS, MUZZLE_VELOCITY, MAGAZINE, CHIPPING];
const MAGNETIC: &[Spec] = &[MUZZLE_DAMAGE, LOADED_MASS, MUZZLE_VELOCITY, MAGAZINE, CHIPPING, EFFICIENCY];
const PLASMA: &[Spec] = &[
    MUZZLE_DAMAGE,
    LOADED_MASS,
    MUZZLE_VELOCITY,
    MAGAZINE,
    CHIPPING,
    EFFICIENCY,
    spec(
        "chargingEnergy",
        "Charging energy",
        Unit::Gigajoule,
        Better::Lower,
        Get::Field("chargingEnergy_GJ"),
    ),
];
const MISSILE: &[Spec] = &[
    damage(Get::Calc(|r| Cell::of(missile_damage(r)))).note("Warhead plus impact at full delta-v. The real impact speed varies"),
    LOADED_MASS,
    spec("deltaV", "Delta-v", Unit::KmPerSecond, Better::Higher, Get::Field("deltaV_kps")),
    spec(
        "acceleration",
        "Acceleration",
        Unit::StandardGravity,
        Better::Higher,
        Get::Field("acceleration_g"),
    ),
    spec("turnRate", "Turn rate", Unit::DegreesPerSecond, Better::Higher, Get::Field("rotation_degps")),
    MAGAZINE,
    CHIPPING,
];

// ---- hab modules -------------------------------------------------------------

/// `TIHabModuleTemplate.MonthlySupportCost` without mine size or helium-3 effects, with the
/// `TIGlobalConfig` defaults for crew.
fn upkeep(r: &Value, resource: &str) -> Option<f64> {
    const CREW_SALARY_YEAR: f64 = 0.1;
    /// 3.5 t of water and of volatiles, at 0.1 units per ton.
    const CREW_SUPPLIES_YEAR: f64 = 0.35;
    let materials = match r.get("supportMaterials_month") {
        None | Some(Value::Null) => 0.0,
        Some(m) => num_or(m, resource, 0.0)?,
    };
    let stable = r
        .get("specialRules")
        .and_then(Value::as_array)
        .is_some_and(|rules| rules.iter().any(|x| x == "Stability"));
    let unpaid = stable || r.get("alienModule").and_then(Value::as_bool).unwrap_or(false);
    let per_crew = match resource {
        "money" if !unpaid => CREW_SALARY_YEAR,
        "water" | "volatiles" => CREW_SUPPLIES_YEAR,
        _ => return Some(materials),
    };
    Some(materials + num_or(r, "crew", 0.0)? * per_crew / 12.0)
}

fn tech_bonus(r: &Value, category: &str) -> Option<f64> {
    let bonuses = r.get("techBonuses").and_then(Value::as_array);
    bonuses
        .into_iter()
        .flatten()
        .filter(|b| text(b, "category") == Some(category))
        .try_fold(0.0, |sum, b| Some(sum + num(b, "bonus")?))
}

const fn income(key: &'static str, label: &'static str, field: &'static str) -> Spec {
    spec(key, label, Unit::PerMonth, Better::Higher, Get::Default(field, 0.0))
}

const fn support(key: &'static str, label: &'static str, resource: &'static str) -> Spec {
    spec(key, label, Unit::PerMonth, Better::Lower, Get::Upkeep(resource))
}

const fn research(key: &'static str, label: &'static str, category: &'static str) -> Spec {
    spec(key, label, Unit::Fraction, Better::Higher, Get::TechBonus(category)).note("Several modules may add up to less than their sum")
}

const HAB_MODULE: &[Spec] = &[
    spec("power", "Power", Unit::Megawatt, Better::Higher, Get::Default("power", 0.0)).note("Negative consumes. Solar output varies with the site"),
    spec(
        "missionControl",
        "Mission control",
        Unit::None,
        Better::Higher,
        Get::Default("missionControl", 0.0),
    )
    .note("Negative consumes"),
    spec(
        "controlPointCapacity",
        "Control point capacity",
        Unit::None,
        Better::Higher,
        Get::Default("controlPointCapacity", 0.0),
    ),
    spec("mass", "Base mass", Unit::Tonne, Better::Lower, Get::Field("baseMass_tons")).note("The real mass can depend on the site"),
    spec("buildTime", "Build time", Unit::Day, Better::Lower, Get::Field("buildTime_Days")),
    CREW,
    spec(
        "constructionTime",
        "Construction time",
        Unit::Multiplier,
        Better::Lower,
        Get::Default("constructionTimeModifier", 1.0),
    )
    .note("1 has no effect"),
    spec(
        "miningOutput",
        "Mining output",
        Unit::Multiplier,
        Better::Higher,
        Get::Calc(|r| {
            if r.get("mine").and_then(Value::as_bool).unwrap_or(false) {
                Cell::of(num(r, "miningModifier"))
            } else {
                Cell::NotApplicable
            }
        }),
    ),
    spec("projectSlots", "Project slots", Unit::None, Better::Higher, Get::Default("incomeProjects", 0.0)),
    income("incomeMoney", "Money", "incomeMoney_month"),
    income("incomeInfluence", "Influence", "incomeInfluence_month"),
    income("incomeOps", "Operations", "incomeOps_month"),
    income("incomeBoost", "Boost", "incomeBoost_month"),
    income("incomeResearch", "Research", "incomeResearch_month"),
    income("incomeWater", "Water", "incomeWater_month"),
    income("incomeVolatiles", "Volatiles", "incomeVolatiles_month"),
    income("incomeMetals", "Metals", "incomeMetals_month"),
    income("incomeNobles", "Noble metals", "incomeNobles_month"),
    income("incomeFissiles", "Fissiles", "incomeFissiles_month"),
    income("incomeAntimatter", "Antimatter", "incomeAntimatter_month"),
    income("incomeExotics", "Exotics", "incomeExotics_month"),
    support("upkeepMoney", "Money upkeep", "money"),
    support("upkeepBoost", "Boost upkeep", "boost"),
    support("upkeepWater", "Water upkeep", "water"),
    support("upkeepVolatiles", "Volatiles upkeep", "volatiles"),
    support("upkeepMetals", "Metals upkeep", "metals"),
    support("upkeepNobles", "Noble metals upkeep", "nobleMetals"),
    support("upkeepFissiles", "Fissiles upkeep", "fissiles"),
    support("upkeepAntimatter", "Antimatter upkeep", "antimatter"),
    support("upkeepExotics", "Exotics upkeep", "exotics"),
    research("researchEnergy", "Energy research", "Energy"),
    research("researchInformation", "Information science research", "InformationScience"),
    research("researchLife", "Life science research", "LifeScience"),
    research("researchMaterials", "Materials research", "Materials"),
    research("researchMilitary", "Military science research", "MilitaryScience"),
    research("researchSocial", "Social science research", "SocialScience"),
    research("researchSpace", "Space science research", "SpaceScience"),
    research("researchXenology", "Xenology research", "Xenology"),
];

pub(super) fn specs(category: EquipmentCategory) -> impl Iterator<Item = &'static Spec> {
    use EquipmentCategory::*;
    let own = match category {
        Drive => DRIVE,
        PowerPlant => POWER_PLANT,
        Radiator => RADIATOR,
        Battery => BATTERY,
        Armor => ARMOR,
        Laser => LASER,
        MagneticGun => MAGNETIC,
        Gun => GUN,
        Missile => MISSILE,
        ParticleWeapon => PARTICLE,
        PlasmaWeapon => PLASMA,
        HabModule => HAB_MODULE,
    };
    let shared = if category.is_weapon() { WEAPON } else { &[] };
    own.iter().chain(shared)
}
