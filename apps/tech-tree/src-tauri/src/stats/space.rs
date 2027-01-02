//! Space detail panels; physics and mining calculations live in ti-data.
use super::*;
use ti_data::space::{self as game, Resource, System};

pub(super) fn stats(view: &View<'_>, texts: &Texts, id: EntityId, spoilers: &HashSet<EntityId>) -> Option<EntityStats> {
    let record = view.record(id)?;
    let map = record.as_object()?;
    let mut b = Builder::new(view, texts, spoilers);
    let template = view.dataset().entity(id).template.as_ref();
    match template {
        game::SPACE_BODY => {
            let system = System::load(view);
            let body = system.body(&view.dataset().entity(id).data_name)?;
            let d = &body.data;
            if let Some(v) = map.get("objectType") {
                b.field(&f("objectType", "", Fmt::TagEnum("TISpaceBodyTemplate.ObjectType."), ""), v, map);
            }
            if let Some(value) = map.get("atmosphere").and_then(Value::as_str).filter(|s| !s.is_empty()) {
                b.stats
                    .tags
                    .push(format!("Atmosphere: {}", b.enum_text("TISpaceBodyTemplate.Atmosphere.", value)));
            }
            let size = match d.max_hab_size {
                1 => "Outpost",
                2 => "Settlement",
                3 => "Colony",
                _ => "",
            };
            let size = if size.is_empty() {
                d.max_hab_size.to_string()
            } else {
                b.texts
                    .get(&format!("UI.Habs.Tier{}Base", d.max_hab_size))
                    .map(plain)
                    .unwrap_or_else(|| size.into())
            };
            b.text("Habitation", "maxHabSize", "Max hab size", size);
            b.space_number("Habitation", "habSites", "Hab sites", d.hab_sites.len() as f64, "");
            b.text("Habitation", "solarMultiplier", "Solar power", pct(system.solar_multiplier(body, None)));
            for r in Resource::ALL {
                if let Some(rating) = system.body_rating(body, r) {
                    b.space_resource("Resources", r, humanize(rating.name()), None);
                }
            }
            b.link_names("Hab sites", game::HAB_SITE, &d.hab_sites);
            if d.dimension_x_km.is_some() {
                b.text(
                    "Physical",
                    "dimensionX_km",
                    "Dimensions",
                    format!("{} × {} × {} km", num(d.dimension_x()), num(d.dimension_y()), num(d.dimension_z())),
                );
            } else if d.mean_radius() > 0.0 {
                b.space_number("Physical", "meanRadius_km", "Diameter", d.mean_radius() * 2.0, " km");
            }
            if let Some(mass) = d.mass_kg {
                b.text("Physical", "mass_kg", "Mass", mass_kg(mass));
            }
            b.space_number("Physical", "density_gcm3", "Density", d.density(), " g/cm³");
            // Without size or mass the game's fallbacks (0 km, ε kg) would show as measured zeros.
            if d.mean_radius() > 0.0 && d.mass_kg.is_some_and(|m| m > 0.0) {
                b.text("Physical", "surfaceGravity_g", "Surface gravity", format!("{:.2} g", d.surface_gravity_g()));
                b.space_number("Physical", "escapeVelocity_kps", "Escape velocity", d.escape_velocity_mps() / 1000.0, " km/s");
            }
            if let Some(hours) = system.rotation_period_hours(body) {
                b.text(
                    "Physical",
                    "rotationPeriod_strHours",
                    "Rotation period",
                    duration(hours, 72.0, 24.0, "hour", "day"),
                );
            }
            if d.rotation_period_hours.as_deref() == Some("Lock") {
                b.text("Physical", "tidallyLocked", "Tidally locked", "Yes".into());
            }
            if let Some(tilt) = d.tilt_deg {
                b.space_number("Physical", "tilt_Deg", "Axial tilt", (tilt * 100.0).round() / 100.0, "°");
            }
            if let Some(parent) = system.parent(body) {
                b.text("Orbit", "barycenterName", "Parent", view.name(texts, parent.id));
                b.link("Parent body", vec![parent.id]);
                if let Some(axis) = d.semi_major_axis_m() {
                    let sun = parent.data.object_type == game::BodyType::Star;
                    b.space_number(
                        "Orbit",
                        "semiMajorAxis",
                        "Semi-major axis",
                        axis / if sun { game::AU_M } else { 1000.0 },
                        if sun { " AU" } else { " km" },
                    );
                }
            }
            if let Some(seconds) = system.orbital_period_s(body) {
                b.text(
                    "Orbit",
                    "orbitalPeriod",
                    "Orbital period",
                    duration(seconds / 86400.0, game::JULIAN_YEAR_S / 86400.0, game::JULIAN_YEAR_S / 86400.0, "day", "year"),
                );
            }
            b.space_number("Orbit", "eccentricity", "Eccentricity", d.eccentricity(), "");
            if let Some(v) = d.inclination_deg {
                b.space_number("Orbit", "inclination_Deg", "Inclination", (v * 100.0).round() / 100.0, "°");
            }
            b.link(
                "Moons",
                system
                    .bodies
                    .iter()
                    .filter(|m| system.parent(m).is_some_and(|p| p.id == id))
                    .map(|m| m.id)
                    .collect(),
            );
            b.link_names("Orbits", game::ORBIT, &d.orbits);
            b.link(
                "Lagrange points",
                system
                    .lagrange_points
                    .iter()
                    .filter(|(_, p)| p.related_object == d.data_name)
                    .map(|(id, _)| *id)
                    .collect(),
            );
            if let Some(name) = record.get("effectToExplore").and_then(Value::as_str) {
                b.link_names("Explore effect", model::EFFECT, [name]);
            }
        }
        game::HAB_SITE => {
            let site: game::HabSite = model::parse(record);
            let system = System::load(view);
            if let Some(profile_id) = view.find(game::MINING_PROFILE, &site.mining_profile) {
                b.stats.tags.push(view.name(texts, profile_id));
                b.link("Mining profile", vec![profile_id]);
                if let (Some(body), Some(profile_record)) = (system.body(&site.parent_body), view.record(profile_id)) {
                    let profile = game::MiningProfile::from_record(profile_record);
                    let mining = system.site_mining(body, &profile);
                    for r in Resource::ALL {
                        let out = mining.output_month(r);
                        let rating = game::SiteRating::rate(
                            out.expected / game::DAYS_PER_MONTH,
                            profile.get(r).width,
                            out.min / game::DAYS_PER_MONTH,
                            system.global_cap_per_day(r),
                            false,
                        );
                        b.space_resource(
                            "Expected output / month",
                            r,
                            amount(out.expected),
                            Some(format!("{} · {}–{}", humanize(rating.name()), amount(out.min), amount(out.max))),
                        );
                    }
                }
            }
            if let Some(body) = system.body(&site.parent_body) {
                b.text("Location", "parentBodyName", "Body", view.name(texts, body.id));
                b.text("Location", "solarMultiplier", "Solar power", pct(system.solar_multiplier(body, Some(&site))));
                b.link("Body", vec![body.id]);
            }
            for (key, label, v) in [("latitude", "Latitude", site.latitude), ("longitude", "Longitude", site.longitude)] {
                match v {
                    Some(v) => b.space_number("Location", key, label, (v * 100.0).round() / 100.0, "°"),
                    None => b.text("Location", key, label, "Random".into()),
                }
            }
        }
        game::NAVIGABLE => {
            let point: game::LagrangePoint = model::parse(record);
            let system = System::load(view);
            b.space_number("Habitation", "maxHabSize", "Max hab tier", point.max_hab_size as f64, "");
            b.text("Location", "lagrangeValue", "Lagrange point", point.lagrange_value);
            if let Some(body) = system.body(&point.related_object) {
                b.text("Location", "relatedObject", "Body", view.name(texts, body.id));
                b.link("Body", vec![body.id]);
                if let Some(parent) = system.parent(body) {
                    b.text("Location", "barycenterName", "Parent", view.name(texts, parent.id));
                    b.link("Parent body", vec![parent.id]);
                }
            }
        }
        game::ORBIT => {
            let orbit: game::Orbit = model::parse(record);
            b.space_number("Orbit", "stationCapacity", "Station capacity", orbit.station_capacity as f64, "");
            b.space_number("Orbit", "irradiatedMultiplier", "Irradiation multiplier", orbit.irradiated_multiplier, "×");
            for spec in [
                f("eccentricity", "Eccentricity", Fmt::Num(""), "Orbit").always(),
                f("inclination_Deg", "Inclination", Fmt::Num("°"), "Orbit").always(),
            ] {
                if let Some(v) = map.get(spec.field) {
                    b.field(&spec, v, map);
                }
            }
            if let Some(parent) = view.find(game::SPACE_BODY, &orbit.barycenter_name) {
                b.text("Orbit", "barycenterName", "Parent", view.name(texts, parent));
                b.link("Parent body", vec![parent]);
            }
        }
        game::MINING_PROFILE => {
            let profile = game::MiningProfile::from_record(record);
            for r in Resource::ALL {
                let p = profile.get(r);
                b.space_resource(
                    "Mining profile / month",
                    r,
                    format!("{} / {} / {} / {}", num(p.mean), num(p.width), num(p.min), num(p.jump)),
                    Some("Mean / width / min / jump".into()),
                );
            }
            if profile.modify_by_size {
                b.stats.notes.push("Output scales with body size and density.".into());
            }
            b.link(
                "Hab sites",
                view.entities(game::HAB_SITE)
                    .filter(|&site| view.record(site).is_some_and(|r| r["miningProfileName"] == profile.data_name))
                    .collect(),
            );
        }
        _ => return None,
    }
    Some(b.stats)
}

impl Builder<'_, '_> {
    fn space_number(&mut self, group: &str, field: &str, label: &str, value: f64, unit: &str) {
        if value.is_finite() {
            self.text(group, field, label, format!("{}{unit}", num(value)));
        }
    }

    fn space_resource(&mut self, group: &str, resource: Resource, value: String, detail: Option<String>) {
        let key = if resource == Resource::Nobles { "nobleMetals" } else { resource.key() };
        let (label, icon) = self.material(key);
        self.push(
            group,
            Stat {
                detail,
                icon,
                ..stat(label, value, resource.key())
            },
        );
    }
}

fn duration(value: f64, threshold: f64, divisor: f64, small: &str, large: &str) -> String {
    let (value, unit) = if value.abs() >= threshold { (value / divisor, large) } else { (value, small) };
    let displayed = num((value * 10.0).round() / 10.0);
    format!("{displayed} {unit}{}", if displayed == "1" { "" } else { "s" })
}

fn mass_kg(mass: f64) -> String {
    let scientific = format!("{mass:.2e}");
    let (mantissa, exponent) = scientific.split_once('e').unwrap();
    let superscript: String = exponent
        .chars()
        .map(|c| match c {
            '-' => '⁻',
            '0' => '⁰',
            '1' => '¹',
            '2' => '²',
            '3' => '³',
            '4' => '⁴',
            '5' => '⁵',
            '6' => '⁶',
            '7' => '⁷',
            '8' => '⁸',
            '9' => '⁹',
            _ => c,
        })
        .collect();
    format!("{mantissa} × 10{superscript} kg")
}
