//! Equipment to compare (`get_equipment`) and to plan research for (`preview_goals`). The typed
//! tables and unlock rules are `ti_data::equipment`'s; the campaign's side is in `plan::goals`.
//!
//! Spoilers are left out before anything is matched or counted.

pub mod dto;

use std::cmp::Ordering;
use std::collections::HashSet;

use tauri::State;
use ti_data::equipment::{self as data, EquipmentFilter, FacetValue};
use ti_data::{EntityId, Texts, View};

use crate::dto::{Campaign, PlanStatus, ScopeArgs};
use crate::error::{CmdError, CmdResult};
use crate::plan::{CampaignPlan, Distances};
use crate::refs::entity_ref;
use crate::scope;
use crate::state::{AppState, Backend};
use dto::*;

/// A page of a category's comparison table, in a campaign or without one.
#[tauri::command]
pub async fn get_equipment(state: State<'_, AppState>, lang: String, context: EquipmentContext, query: EquipmentQuery) -> CmdResult<EquipmentPage> {
    crate::run_in_language(state, lang.clone(), move |b| table(b, &lang, context, &query)).await
}

/// What adding goals (research, or equipment standing for its project) and picks to `campaign`
/// would change, with the edited campaign. Nothing is saved.
#[tauri::command]
pub async fn preview_goals(state: State<'_, AppState>, lang: String, campaign: Campaign, request: GoalRequest) -> CmdResult<GoalPreview> {
    crate::run_in_language(state, lang.clone(), move |b| CampaignPlan::open(b, &lang, &campaign)?.preview(&request)).await
}

fn table(b: &Backend, lang: &str, context: EquipmentContext, query: &EquipmentQuery) -> CmdResult<EquipmentPage> {
    match context {
        EquipmentContext::Sandbox { scenario, faction } => {
            let lang = lang.to_string();
            let view = b.ds.view(scope::resolve(
                &b.ds,
                &ScopeArgs {
                    scenario,
                    faction,
                    lang: lang.clone(),
                },
            )?);
            page(&view, &*b.texts(&lang)?, &*b.spoilers(&view)?, None, query)
        }
        EquipmentContext::Campaign { campaign } => {
            let plan = CampaignPlan::open(b, lang, &campaign)?;
            page(plan.view(), plan.texts(), plan.spoilers(), Some(&plan), query)
        }
    }
}

/// Facet of a campaign's rows: where their research stands.
const RESEARCH: &str = "research";

fn page(view: &View<'_>, texts: &Texts, spoilers: &HashSet<EntityId>, plan: Option<&CampaignPlan<'_>>, query: &EquipmentQuery) -> CmdResult<EquipmentPage> {
    let shown = |id: EntityId| query.spoilers || !spoilers.contains(&id);
    let mut table = view.equipment(texts, query.category.into(), &shown);
    let visible = table.rows.len();
    if !query.keys.is_empty() {
        table
            .rows
            .retain(|r| query.keys.iter().any(|k| *k == r.key || r.variants.iter().any(|v| v.key == *k)));
    }
    let mut distances = plan.map(CampaignPlan::distances);
    let research: Vec<Option<EquipmentResearch>> = table.rows.iter().map(|r| distances.as_mut().and_then(|d| distance(d, &r.unlock))).collect();
    if plan.is_some() {
        for (row, research) in table.rows.iter_mut().zip(&research) {
            let (value, label) = research_facet(&row.unlock, research.as_ref());
            row.facets.push(FacetValue {
                facet: RESEARCH,
                value: value.into(),
                label: label.into(),
            });
        }
    }
    let research_of = |row: &data::EquipmentRow| table.rows.iter().position(|r| r.id == row.id).and_then(|i| research[i].as_ref());

    let filter = EquipmentFilter {
        text: query.text.trim().to_string(),
        facets: query.facets.clone(),
    };
    let mut rows = table.select(&filter);
    if let Some(key) = &query.sort {
        let known = match key.as_str() {
            "name" => {
                rows.sort_by_cached_key(|r| r.name.to_lowercase());
                if query.descending {
                    rows.reverse();
                }
                true
            }
            "researchCost" | "researchSteps" if plan.is_some() => {
                let value = |row: &data::EquipmentRow| match (research_of(row), &row.unlock) {
                    (Some(r), _) if key == "researchCost" => Some(r.cost.tech + r.cost.project),
                    (Some(r), _) => Some(r.steps as f64),
                    (None, data::EquipmentUnlock::Starting) => Some(0.0),
                    _ => None,
                };
                rows.sort_by_cached_key(|r| SortKey(value(r), query.descending));
                true
            }
            column => {
                let order = if query.descending {
                    data::SortOrder::Descending
                } else {
                    data::SortOrder::Ascending
                };
                table.sort(&mut rows, column, order, query.thrusters)
            }
        };
        if !known {
            return Err(CmdError::msg(format!("Can't sort this table by {key:?}")));
        }
    }

    let entity = |id| entity_ref(view, texts, id, spoilers);
    let cells = |cells: &[data::Cell]| cells.iter().map(|c| EquipmentCell::from(*c)).collect::<Vec<_>>();
    let row = |r: &&data::EquipmentRow| EquipmentRow {
        entity: entity(r.id),
        name: r.name.clone(),
        unlock: unlock_dto(view, texts, spoilers, query.spoilers, &r.unlock),
        research: research_of(r).cloned(),
        facets: r
            .facets
            .iter()
            .map(|f| EquipmentFacetValue {
                facet: f.facet.into(),
                value: f.value.clone(),
                label: f.label.clone(),
            })
            .collect(),
        cells: match r.cells_at(query.thrusters) {
            Some(c) => cells(c),
            None => vec![EquipmentCell::Gap(EquipmentGap::NotApplicable); table.columns.len()],
        },
        variants: r
            .variants
            .iter()
            .map(|v| EquipmentVariant {
                thrusters: v.thrusters,
                key: v.key.clone(),
                name: v.name.clone(),
                cells: cells(&v.cells),
            })
            .collect(),
        upgrades_from: r.upgrades_from.map(entity),
    };
    Ok(EquipmentPage {
        category: query.category,
        columns: table
            .columns
            .iter()
            .map(|c| EquipmentColumn {
                key: c.key.into(),
                label: c.label.into(),
                unit: c.unit.into(),
                symbol: c.unit.symbol().into(),
                better: c.better.into(),
                note: c.note.map(str::to_string),
            })
            .collect(),
        total: rows.len(),
        visible,
        facets: facets(&table, &filter),
        rows: rows.iter().skip(query.offset).take(query.limit.unwrap_or(usize::MAX)).map(row).collect(),
    })
}

/// Orders known values either way, and unknown ones last.
#[derive(PartialEq)]
struct SortKey(Option<f64>, bool);

impl Eq for SortKey {}

impl PartialOrd for SortKey {
    fn partial_cmp(&self, other: &Self) -> Option<Ordering> {
        Some(self.cmp(other))
    }
}

impl Ord for SortKey {
    fn cmp(&self, other: &Self) -> Ordering {
        match (self.0, other.0) {
            (Some(a), Some(b)) if self.1 => b.total_cmp(&a),
            (Some(a), Some(b)) => a.total_cmp(&b),
            (a, b) => b.is_some().cmp(&a.is_some()),
        }
    }
}

/// Every option among the table's rows, counted over the rows matching the other facets.
fn facets(table: &data::EquipmentTable, filter: &EquipmentFilter) -> Vec<EquipmentFacet> {
    let mut all = table.facets();
    all.iter_mut()
        .map(|facet| {
            let mut others = filter.clone();
            others.facets.remove(facet.key);
            let matching = table.select(&others);
            EquipmentFacet {
                key: facet.key.into(),
                label: if facet.key == RESEARCH { "Research status" } else { facet.label }.into(),
                options: std::mem::take(&mut facet.options)
                    .into_iter()
                    .map(|o| EquipmentFacetOption {
                        count: matching.iter().filter(|r| r.has(facet.key, &o.value)).count(),
                        value: o.value,
                        label: o.label,
                    })
                    .collect(),
            }
        })
        .collect()
}

fn research_facet(unlock: &data::EquipmentUnlock, research: Option<&EquipmentResearch>) -> (&'static str, &'static str) {
    let Some(research) = research else { return unlock.id() };
    match (research.state, research.status) {
        (EquipmentResearchState::Complete, _) => ("complete", "Researched"),
        (EquipmentResearchState::Planned, _) => ("planned", "In the plan"),
        (_, PlanStatus::Available) => ("available", "Available to research"),
        (_, PlanStatus::NotUnlocked) => ("notUnlocked", "Not unlocked yet"),
        _ => ("locked", "Needs other research"),
    }
}

/// The campaign's distance to what unlocks an item, if research does or did.
fn distance(distances: &mut Distances<'_, '_>, unlock: &data::EquipmentUnlock) -> Option<EquipmentResearch> {
    match unlock {
        data::EquipmentUnlock::Route { project, .. } => distances.get(*project),
        // Handed out, or taken from another faction. Alien items stay out of reach all the same.
        data::EquipmentUnlock::Unavailable {
            project: Some(project),
            reason,
        } if *reason != data::UnavailableReason::OtherSide => distances.get(*project).filter(|d| d.state == EquipmentResearchState::Complete),
        _ => None,
    }
}

/// `unlock` for the frontend, without naming a project that `show` hides.
pub fn unlock_dto(view: &View<'_>, texts: &Texts, spoilers: &HashSet<EntityId>, show: bool, unlock: &data::EquipmentUnlock) -> EquipmentUnlock {
    if !show && unlock.project().is_some_and(|p| spoilers.contains(&p)) {
        return EquipmentUnlock::Concealed;
    }
    let entity = |id| entity_ref(view, texts, id, spoilers);
    match unlock {
        data::EquipmentUnlock::Starting => EquipmentUnlock::Starting,
        data::EquipmentUnlock::Route { project, alternatives } => EquipmentUnlock::Route {
            project: entity(*project),
            alternatives: *alternatives,
        },
        data::EquipmentUnlock::Unavailable { project, reason } => EquipmentUnlock::Unavailable {
            project: project.map(entity),
            reason: (*reason).into(),
        },
        data::EquipmentUnlock::NotBuildable => EquipmentUnlock::NotBuildable,
        // Its details (a project name) stay here: they can't be checked for spoilers.
        data::EquipmentUnlock::Unknown(reason) => EquipmentUnlock::Unknown { reason: reason.into() },
        data::EquipmentUnlock::Concealed => EquipmentUnlock::Concealed,
    }
}

/// The power plants that can run `drive`, with their distance from `distances`' plan. `None` if it
/// is no drive or names no plant class.
pub fn power_plant_need(
    view: &View<'_>,
    texts: &Texts,
    spoilers: &HashSet<EntityId>,
    show: bool,
    drive: EntityId,
    distances: &mut Distances<'_, '_>,
) -> Option<PowerPlantNeed> {
    const FACET: &str = "requiredPowerPlant";
    if data::EquipmentCategory::of(view.kind(drive)) != Some(data::EquipmentCategory::Drive) {
        return None;
    }
    let class = view.record(drive)?.get(FACET)?.as_str()?.to_string();
    let label = texts.get(&format!("TIPowerPlantTemplate.PowerPlantRequirement.{class}"));
    let plants = view.drive_power_plants(drive, &|id| show || !spoilers.contains(&id)).map(|plants| {
        plants
            .into_iter()
            .filter_map(|id| {
                let unlock = view.equipment_unlock(id)?;
                let dto = unlock_dto(view, texts, spoilers, show, &unlock);
                Some(EquipmentOption {
                    entity: entity_ref(view, texts, id, spoilers),
                    research: if matches!(dto, EquipmentUnlock::Concealed) {
                        None
                    } else {
                        distance(distances, &unlock)
                    },
                    unlock: dto,
                })
            })
            .collect()
    });
    Some(PowerPlantNeed {
        label: label.map_or_else(|| ti_data::text::humanize(&class), ti_data::text::to_plain),
        class,
        plants,
    })
}

#[cfg(test)]
pub(crate) mod tests {
    use std::collections::{BTreeMap, BTreeSet};
    use std::sync::Arc;

    use serde_json::{Value, json};
    use ti_data::scenario::META;
    use ti_data::test_support::{dataset, scenario};
    use ti_data::{Dataset, model};

    use super::*;
    use crate::commands::tests::backend;
    use crate::dto::Completion;
    use crate::refs;

    /// A campaign of faction F in scenario S.
    pub fn campaign(goals: &[&str]) -> Campaign {
        Campaign {
            id: "c1".into(),
            name: "Test".into(),
            scenario: "S".into(),
            faction: "F".into(),
            goals: goals.iter().map(|g| g.to_string()).collect(),
            ..Campaign::default()
        }
    }

    /// `campaign` on synthetic data, with the entities of these keys as spoilers.
    pub fn open<'d>(ds: &'d Dataset, campaign: &Campaign, spoilers: &[&str]) -> CampaignPlan<'d> {
        let args = ScopeArgs {
            scenario: Some(campaign.scenario.clone()),
            faction: Some(campaign.faction.clone()),
            lang: "en".into(),
        };
        let view = ds.view(scope::resolve(ds, &args).unwrap());
        let spoilers = spoilers.iter().map(|k| refs::parse_key(&view, k).unwrap()).collect();
        CampaignPlan::for_test(view, Arc::new(Texts::load(ds, "en").unwrap()), Arc::new(spoilers), campaign)
    }

    fn query(category: EquipmentCategory) -> EquipmentQuery {
        serde_json::from_value(json!({ "category": category })).unwrap()
    }

    fn data() -> Dataset {
        let project = |name: &str, cost: f64| json!({"dataName": name, "researchCost": cost});
        let drive = |name: &str, n: u32, class: &str, thrust: Value, project: &str| json!({"dataName": format!("{name}x{n}"), "thrusters": n, "thrust_N": thrust, "EV_kps": 40, "driveClassification": class, "requiredProjectName": project});
        dataset(
            &[
                (META, vec![scenario("S", 1, &[], None)]),
                (
                    model::PROJECT,
                    vec![project("P", 10.0), project("Q", 5.0), project("Done", 1.0), project("Alien", 1.0)],
                ),
                (model::FACTION, vec![json!({"dataName": "F"})]),
                (
                    "TIDriveTemplate",
                    vec![
                        drive("Free", 1, "Chemical", json!(0), ""),
                        drive("Pair", 1, "Chemical", json!(5), "P"),
                        drive("Pair", 2, "Chemical", json!(10), "P"),
                        drive("Quiet", 1, "Antimatter", json!(null), "Q"),
                        drive("Old", 1, "Antimatter", json!(7), "Done"),
                        drive("Hush", 1, "Antimatter", json!(9), "Alien"),
                        drive("Alien", 1, "Warp", json!(99), "Alien"),
                    ],
                ),
            ],
            json!({}),
        )
    }

    const HIDDEN: &[&str] = &["TIDriveTemplate:Alienx1", "TIProjectTemplate:Alien"];

    fn names(p: &EquipmentPage) -> Vec<&str> {
        p.rows.iter().map(|r| r.entity.data_name.as_str()).collect()
    }

    fn counts<'p>(p: &'p EquipmentPage, facet: &str) -> Vec<(&'p str, usize)> {
        let facet = p.facets.iter().find(|f| f.key == facet).unwrap();
        facet.options.iter().map(|o| (o.value.as_str(), o.count)).collect()
    }

    fn started() -> Campaign {
        let mut c = campaign(&["TIProjectTemplate:P"]);
        c.completed = vec![Completion {
            key: "TIProjectTemplate:Done".into(),
            count: 1,
        }];
        c
    }

    fn run(ds: &Dataset, query: &EquipmentQuery) -> CmdResult<EquipmentPage> {
        let plan = open(ds, &started(), HIDDEN);
        page(plan.view(), plan.texts(), plan.spoilers(), Some(&plan), query)
    }

    #[test]
    fn hidden_items_are_neither_listed_nor_counted() {
        let ds = data();
        let mut q = query(EquipmentCategory::Drive);
        let p = run(&ds, &q).unwrap();
        assert_eq!((p.total, p.visible, p.rows.len()), (5, 5, 5));
        assert_eq!(counts(&p, "driveClass"), [("Chemical", 2), ("Antimatter", 3)]);
        // Hush may be seen, its project may not
        let hush = p.rows.iter().find(|r| r.name == "Hush").unwrap();
        assert!(matches!(hush.unlock, EquipmentUnlock::Concealed) && hush.research.is_none());
        assert!(!serde_json::to_string(&p).unwrap().contains("Alien"));
        q.keys = vec![HIDDEN[0].into(), "TIDriveTemplate:Pairx2".into()];
        let p = run(&ds, &q).unwrap();
        assert_eq!((names(&p), p.total, p.visible), (vec!["Pairx1"], 1, 5));

        let mut q = query(EquipmentCategory::Drive);
        q.spoilers = true;
        let p = run(&ds, &q).unwrap();
        assert_eq!((p.total, p.visible), (6, 6));
        assert!(p.rows.iter().all(|r| !matches!(r.unlock, EquipmentUnlock::Concealed)));
    }

    #[test]
    fn filters_pages_and_facet_counts() {
        let ds = data();
        let mut q = query(EquipmentCategory::Drive);
        q.facets = BTreeMap::from([("driveClass".into(), BTreeSet::from(["Antimatter".into()]))]);
        q.limit = Some(1);
        q.offset = 1;
        let p = run(&ds, &q).unwrap();
        assert_eq!((names(&p), p.total, p.visible), (vec!["Oldx1"], 3, 5));
        // the facet's own options keep their counts, others follow the selection
        assert_eq!(counts(&p, "driveClass"), [("Chemical", 2), ("Antimatter", 3)]);
        assert_eq!(
            counts(&p, "research"),
            [("starting", 0), ("planned", 0), ("available", 1), ("complete", 1), ("concealed", 1)]
        );
        q.text = " OLD ".into();
        q.offset = 0;
        assert_eq!(names(&run(&ds, &q).unwrap()), ["Oldx1"]);
    }

    #[test]
    fn sorts_on_values_with_gaps_last() {
        let ds = data();
        let sorted = |sort: &str, descending: bool, thrusters: Option<u32>| {
            let q = EquipmentQuery {
                sort: Some(sort.into()),
                descending,
                thrusters,
                ..query(EquipmentCategory::Drive)
            };
            run(&ds, &q)
        };
        let order = |sort, descending| names(&sorted(sort, descending, None).unwrap()).join(" ");
        assert_eq!(order("thrust", false), "Freex1 Pairx1 Oldx1 Hushx1 Quietx1");
        assert_eq!(order("thrust", true), "Hushx1 Oldx1 Pairx1 Freex1 Quietx1");
        assert_eq!(order("researchCost", false), "Freex1 Pairx1 Oldx1 Quietx1 Hushx1");
        assert_eq!(order("researchCost", true), "Quietx1 Freex1 Pairx1 Oldx1 Hushx1");
        assert_eq!(order("name", true), "Quietx1 Pairx1 Oldx1 Hushx1 Freex1");
        assert!(sorted("nope", false, None).is_err());

        let p = sorted("thrust", false, Some(2)).unwrap();
        assert_eq!(p.rows[0].cells[0], EquipmentCell::Value(10.0));
        assert_eq!(p.rows[1].cells[0], EquipmentCell::Gap(EquipmentGap::NotApplicable));
        assert_eq!(
            serde_json::to_value([
                EquipmentCell::Value(0.0),
                EquipmentCell::Gap(EquipmentGap::Missing),
                EquipmentCell::Gap(EquipmentGap::NotApplicable)
            ])
            .unwrap(),
            json!([0.0, "missing", "notApplicable"])
        );
    }

    #[test]
    fn a_sandbox_makes_no_campaign_claims() {
        let ds = data();
        let view = ds.overview();
        let texts = Texts::load(&ds, "en").unwrap();
        let mut q = query(EquipmentCategory::Drive);
        let p = page(&view, &texts, &HashSet::new(), None, &q).unwrap();
        assert!(p.rows.iter().all(|r| r.research.is_none()));
        assert!(p.facets.iter().all(|f| f.key != "research"));
        q.sort = Some("researchCost".into());
        assert!(page(&view, &texts, &HashSet::new(), None, &q).is_err());
    }

    #[test]
    fn every_category_on_real_data() {
        let Some(b) = backend() else { return };
        let campaign = Campaign {
            scenario: "2026Scenario".into(),
            faction: "ResistCouncil".into(),
            goals: vec!["TITechTemplate:NuclearFusioninSpace".into()],
            ..Campaign::default()
        };
        for category in data::EquipmentCategory::ALL {
            let q = query(category.into());
            let sandbox = EquipmentContext::Sandbox {
                scenario: Some("2026Scenario".into()),
                faction: Some("ResistCouncil".into()),
            };
            let plain = table(&b, "en", sandbox, &q).unwrap();
            let mut q = EquipmentQuery {
                sort: Some("researchCost".into()),
                ..q
            };
            let context = EquipmentContext::Campaign {
                campaign: Box::new(campaign.clone()),
            };
            let started = std::time::Instant::now();
            let p = table(&b, "en", context.clone(), &q).unwrap();
            eprintln!("{category:?}: {} rows in {:?}", p.total, started.elapsed());
            assert!(p.total > 0 && p.total == plain.total && p.rows.len() == p.visible, "{category:?}");
            for r in &p.rows {
                assert_eq!(r.cells.len(), p.columns.len());
                assert!(!r.entity.spoiler && !r.name.is_empty());
                assert_eq!(r.research.is_some(), matches!(r.unlock, EquipmentUnlock::Route { .. }), "{}", r.entity.key);
            }
            q.spoilers = true;
            assert!(table(&b, "en", context, &q).unwrap().total >= p.total);
        }
    }
}
