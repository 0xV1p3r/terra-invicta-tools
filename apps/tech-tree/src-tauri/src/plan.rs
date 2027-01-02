//! A campaign's research plan: its scope, its state resolved against that scope, and every
//! query the planner commands need ([`CampaignPlan`]).

mod goals;

pub use goals::Distances;

use std::collections::{BTreeMap, BTreeSet, HashMap, HashSet};
use std::sync::Arc;

use ti_data::{Choice, Discovery, EntityId, Picks, Plan, Planner, Progress, Status, Texts, View, model};

use crate::commands::{GraphLayout, build_graph};
use crate::discovery;
use crate::dto::{
    Campaign, Completion, DiscoveryEvidence, PlanChange, PlanChoice, PlanNext, PlanOption, PlanResult, PlanStatus, PlanStep, ScopeArgs, TreeGraph, Unmarked,
};
use crate::error::{CmdError, CmdResult};
use crate::refs::{self, entity_ref};
use crate::scope;
use crate::state::Backend;

/// One campaign planned in its scenario and faction. Built once per command; every answer
/// (statuses, plan, path, marking) comes from the same resolved state. Marking and un-marking
/// return the edited campaign and keep it consistent: nothing stays completed without its
/// requirements.
pub struct CampaignPlan<'d> {
    view: View<'d>,
    texts: Arc<Texts>,
    spoilers: Arc<HashSet<EntityId>>,
    state: Resolved,
    campaign: Campaign,
}

/// The campaign's state resolved against its scope.
struct Resolved {
    progress: Progress,
    goals: Vec<EntityId>,
    picks: Picks,
    /// From an imported save: points put in by research.
    points: HashMap<EntityId, f64>,
    /// From an imported save: being researched.
    active: HashSet<EntityId>,
    /// From an imported save: the projects it has unlocked.
    unlocked: Option<HashSet<EntityId>>,
    /// From an imported save: what it records about the other projects.
    discovery: Discovery,
    research_speed: f64,
    unknown: Vec<String>,
}

impl<'d> CampaignPlan<'d> {
    /// `campaign` in its scenario and faction, with texts in `lang`.
    pub fn open(b: &'d Backend, lang: &str, campaign: &Campaign) -> CmdResult<Self> {
        let args = ScopeArgs {
            scenario: Some(campaign.scenario.clone()),
            faction: Some(campaign.faction.clone()),
            lang: lang.to_string(),
        };
        let view = b.ds.view(scope::resolve(&b.ds, &args)?);
        let spoilers = b.spoilers(&view)?;
        Ok(Self::new(view, b.texts(lang)?, spoilers, campaign))
    }

    fn new(view: View<'d>, texts: Arc<Texts>, spoilers: Arc<HashSet<EntityId>>, campaign: &Campaign) -> Self {
        let state = resolve(&view, campaign);
        Self {
            view,
            texts,
            spoilers,
            state,
            campaign: campaign.clone(),
        }
    }

    /// Plans at the campaign's research speed, less the points the imported save put in.
    fn planner(&self) -> Planner<'_, 'd> {
        Planner::new(&self.view, &self.state.progress).with_investment(self.state.research_speed, self.state.points.clone())
    }

    /// The planner's status, with projects the imported save has not unlocked set apart.
    fn status(&self, planner: &Planner<'_, 'd>, id: EntityId) -> PlanStatus {
        match planner.status(id) {
            Status::Done => PlanStatus::Done,
            Status::Available if self.view.kind(id) == model::Kind::Project && self.state.unlocked.as_ref().is_some_and(|u| !u.contains(&id)) => {
                PlanStatus::NotUnlocked
            }
            Status::Available => PlanStatus::Available,
            Status::Locked => PlanStatus::Locked,
            Status::Unobtainable => PlanStatus::Unobtainable,
        }
    }

    /// Why the projects with status [`PlanStatus::NotUnlocked`] are not unlocked, where that may
    /// be told.
    fn discovery(&self, status: &BTreeMap<String, PlanStatus>) -> BTreeMap<String, DiscoveryEvidence> {
        let r = &self.state;
        let open = |id| r.progress.is_done(id) || r.unlocked.as_ref().is_some_and(|u| u.contains(&id));
        status
            .iter()
            .filter(|(_, status)| **status == PlanStatus::NotUnlocked)
            .map(|(key, _)| (key.clone(), r.discovery.evidence(key).into()))
            .filter(|(key, evidence)| *evidence != DiscoveryEvidence::Unknown && discovery::tellable(&self.view, &self.spoilers, key, open))
            .collect()
    }

    /// Status of every tech and project and the plan for the goals.
    pub fn result(&self) -> PlanResult {
        let (view, texts, spoilers, r) = (&self.view, &*self.texts, &*self.spoilers, &self.state);
        let planner = self.planner();
        let graph = view.research_graph();
        let status: BTreeMap<String, PlanStatus> = graph.nodes().iter().map(|&id| (refs::key(view, id), self.status(&planner, id))).collect();
        let plan = planner.plan(&r.goals, &r.picks);
        let cost = self.cost(&planner, &plan);
        let steps: Vec<PlanStep> = plan
            .steps
            .iter()
            .map(|&id| PlanStep {
                entity: entity_ref(view, texts, id, spoilers),
                cost: planner.remaining(id),
                progress: r.points.get(&id).copied().unwrap_or(0.0),
                active: r.active.contains(&id),
            })
            .collect();
        let mut next: Vec<PlanNext> = plan
            .steps
            .iter()
            .zip(plan.unblocks())
            .filter(|(id, _)| self.status(&planner, **id) == PlanStatus::Available)
            .map(|(&id, unblocks)| PlanNext {
                key: refs::key(view, id),
                unblocks,
                dependent: plan.next_dependent(id).map(|d| refs::key(view, d)),
            })
            .collect();
        // Stable sort preserves research order for ties.
        next.sort_by_key(|n| std::cmp::Reverse(n.unblocks));
        let choices = plan
            .choices
            .iter()
            .map(|c| PlanChoice {
                node: entity_ref(view, texts, c.node, spoilers),
                group: c.group,
                options: c
                    .options
                    .iter()
                    .map(|&(option, estimate)| PlanOption {
                        entity: entity_ref(view, texts, option, spoilers),
                        estimate,
                        change: self.change(&planner, c, option, cost),
                    })
                    .collect(),
                chosen: refs::key(view, c.chosen),
                picked: c.picked,
                auto: refs::key(view, c.auto),
            })
            .collect();
        PlanResult {
            discovery: self.discovery(&status),
            status,
            steps,
            next,
            choices,
            tech_cost: cost.tech,
            project_cost: cost.project,
            research_speed: r.research_speed,
            unreachable: plan.unreachable.iter().map(|&id| entity_ref(view, texts, id, spoilers)).collect(),
            unknown: r.unknown.clone(),
            spoilers: self.spoiler_research(),
        }
    }

    /// Keys of the techs and projects that are spoilers, sorted.
    fn spoiler_research(&self) -> Vec<String> {
        let mut keys: Vec<String> = self
            .spoilers
            .iter()
            .filter(|&&id| matches!(self.view.kind(id), model::Kind::Tech | model::Kind::Project))
            .map(|&id| refs::key(&self.view, id))
            .collect();
        keys.sort_unstable();
        keys
    }

    /// Points left for a plan's steps, by who pays them.
    fn cost(&self, planner: &Planner<'_, 'd>, plan: &Plan) -> PlanChange {
        let mut cost = PlanChange { tech: 0.0, project: 0.0 };
        for &id in &plan.steps {
            match self.view.kind(id) {
                model::Kind::Tech => cost.tech += planner.remaining(id),
                _ => cost.project += planner.remaining(id),
            }
        }
        cost
    }

    /// How the plan's cost (`current`) changes by picking `option` for `choice`: the whole plan is
    /// worked out again with that pick, so Auto may decide other choices differently too.
    fn change(&self, planner: &Planner<'_, 'd>, choice: &Choice, option: EntityId, current: PlanChange) -> Option<PlanChange> {
        if option == choice.chosen {
            return None;
        }
        let mut picks = self.state.picks.clone();
        picks.insert((choice.node, choice.group), option);
        let plan = planner.plan(&self.state.goals, &picks);
        let same = |c: &&Choice| (c.node, c.group) == (choice.node, choice.group);
        if plan.choices.iter().find(same).is_some_and(|c| c.chosen != option) {
            return None;
        }
        let cost = self.cost(planner, &plan);
        Some(PlanChange {
            tech: cost.tech - current.tech,
            project: cost.project - current.project,
        })
    }

    /// The plan's path as a tree of its own: the research still needed for the goals (the plan's
    /// steps) and the requirements they are planned to meet (not options the plan passed over, even
    /// if they are steps for another reason), laid out left to right. `total_cost` is the plan's
    /// remaining cost, as in [`CampaignPlan::result`].
    pub fn graph(&self, merge_edges: bool) -> TreeGraph {
        let planner = self.planner();
        let plan = planner.plan(&self.state.goals, &self.state.picks);
        let nodes: BTreeSet<EntityId> = plan.steps.iter().copied().collect();
        let edges: BTreeSet<_> = self
            .view
            .research_graph()
            .full()
            .edges
            .into_iter()
            .filter(|e| plan.needs(e.to).contains(&e.from))
            .collect();
        let layout = GraphLayout { bands: false, merge_edges };
        let mut tree = build_graph(&self.view, &self.texts, &nodes, &edges, None, layout, false);
        tree.total_cost = plan.steps.iter().map(|&id| planner.remaining(id)).sum();
        tree
    }

    fn id(&self, key: &str) -> CmdResult<EntityId> {
        research(&self.view, key).ok_or_else(|| CmdError::msg(format!("{key} is not research of this campaign")))
    }

    /// Keys to mark completed for "researched up to here": `key` and what it still needs (`key`
    /// last), by the route the plan takes.
    pub fn up_to(&self, key: &str) -> CmdResult<Vec<String>> {
        let id = self.id(key)?;
        Ok(self
            .planner()
            .up_to(id, &self.state.goals, &self.state.picks)
            .into_iter()
            .map(|id| refs::key(&self.view, id))
            .collect())
    }

    /// The campaign with `key` marked completed (unchanged if it already is). Without
    /// `with_prereqs` every requirement must be completed already; with it, everything `key`
    /// still needs is marked too.
    pub fn mark(&self, key: &str, with_prereqs: bool) -> CmdResult<Campaign> {
        let id = self.id(key)?;
        let keys = match self.planner().status(id) {
            Status::Done => Vec::new(),
            Status::Available => vec![refs::key(&self.view, id)],
            Status::Locked if with_prereqs => self.up_to(key)?,
            Status::Locked => return Err(CmdError::msg(format!("{key} needs research that is not marked yet"))),
            Status::Unobtainable => return Err(CmdError::msg(format!("{key} can't be researched in this campaign"))),
        };
        let mut campaign = self.campaign.clone();
        for key in keys {
            if !campaign.completed.iter().any(|c| c.key == key) {
                campaign.completed.push(Completion { key, count: 1 });
            }
        }
        Ok(campaign)
    }

    /// The campaign with `key` completed `count` times (at least once: [`CampaignPlan::unmark`]
    /// un-marks). Research not completed yet must have every requirement completed, as for
    /// [`CampaignPlan::mark`]; only research that repeats is completed more than once.
    pub fn set_count(&self, key: &str, count: u32) -> CmdResult<Campaign> {
        let id = self.id(key)?;
        if count == 0 {
            return Err(CmdError::msg(format!("un-mark {key} instead of completing it 0 times")));
        }
        if count > 1 && !self.view.repeats(id) {
            return Err(CmdError::msg(format!("{key} can only be completed once")));
        }
        let mut campaign = self.mark(key, false)?;
        let mut first = true;
        campaign.completed.retain_mut(|c| {
            if research(&self.view, &c.key) != Some(id) {
                return true;
            }
            c.count = count;
            std::mem::replace(&mut first, false)
        });
        Ok(campaign)
    }

    /// The campaign with `key` no longer completed, nor the completed research that loses a
    /// requirement through it, if that research is `confirmed` (in any order). Otherwise the
    /// campaign is left alone and [`Unmarked::Confirm`] names what would be un-marked now: the
    /// cascade is worked out on this campaign, which may have changed since it was confirmed.
    pub fn unmark(&self, key: &str, confirmed: &[String]) -> CmdResult<Unmarked> {
        let id = self.id(key)?;
        let mut drop = self.planner().dependents_lost(id);
        let lost: Vec<String> = drop.iter().map(|&id| refs::key(&self.view, id)).collect();
        if lost.iter().collect::<BTreeSet<_>>() != confirmed.iter().collect() {
            return Ok(Unmarked::Confirm { lost });
        }
        drop.insert(id);
        let mut campaign = self.campaign.clone();
        campaign.completed.retain(|c| research(&self.view, &c.key).is_none_or(|id| !drop.contains(&id)));
        Ok(Unmarked::Done { campaign: Box::new(campaign) })
    }
}

/// A research key of the view's graph, or `None`.
fn research(view: &View<'_>, key: &str) -> Option<EntityId> {
    let id = refs::parse_key(view, key).ok()?;
    view.research_graph().contains(id).then_some(id)
}

fn resolve(view: &View<'_>, campaign: &Campaign) -> Resolved {
    let mut unknown = Vec::new();
    let mut lookup = |key: &str| {
        let id = research(view, key);
        if id.is_none() && !unknown.iter().any(|k| k == key) {
            unknown.push(key.to_string());
        }
        id
    };
    let mut progress = Progress::new();
    for c in &campaign.completed {
        if let Some(id) = lookup(&c.key) {
            progress.set(id, c.count.max(progress.count(id)));
        }
    }
    let goals = campaign.goals.iter().filter_map(|k| lookup(k)).collect();
    let mut picks = Picks::new();
    for p in &campaign.picks {
        if let (Some(node), Some(option)) = (lookup(&p.node), lookup(&p.option)) {
            picks.insert((node, p.group), option);
        }
    }
    let save = campaign.save.as_ref();
    let (mut points, mut active) = (HashMap::new(), HashSet::new());
    for p in save.into_iter().flat_map(|s| &s.progress) {
        if let Some(id) = lookup(&p.key) {
            points.insert(id, p.points);
            if p.active {
                active.insert(id);
            }
        }
    }
    // Unlocked projects the game data lacks are only noise: not reported.
    let unlocked = save.map(|s| s.available.iter().filter_map(|k| research(view, k)).collect());
    Resolved {
        progress,
        goals,
        picks,
        points,
        active,
        unlocked,
        discovery: save.map(discovery::of_link).unwrap_or_default(),
        research_speed: ti_data::research_speed(save.map(|s| s.research_speed)),
        unknown,
    }
}

#[cfg(test)]
mod tests {
    use serde_json::json;
    use ti_data::SaveResearch;
    use ti_data::Scope;
    use ti_data::scenario::META;
    use ti_data::test_support::{dataset, planning, scenario};

    use super::*;
    use crate::commands::tests::backend;
    use crate::dto::{PlanPick, SaveLink, SaveProgress};

    fn tech(name: &str, cost: f64, prereqs: &[&str]) -> serde_json::Value {
        json!({"dataName": name, "researchCost": cost, "prereqs": prereqs})
    }

    /// A → B → G, A → C; R is a repeatable project needing A.
    fn small() -> ti_data::Dataset {
        dataset(
            &[
                (META, vec![scenario("S", 1, &[], None)]),
                (
                    model::TECH,
                    vec![
                        tech("A", 100.0, &[]),
                        tech("B", 200.0, &["A"]),
                        tech("C", 50.0, &["A"]),
                        tech("G", 400.0, &["B"]),
                    ],
                ),
                (
                    model::PROJECT,
                    vec![json!({"dataName": "R", "researchCost": 10.0, "prereqs": ["A"], "repeatable": true})],
                ),
                (model::FACTION, vec![json!({"dataName": "F"})]),
            ],
            json!({}),
        )
    }

    const A: &str = "TITechTemplate:A";
    const B: &str = "TITechTemplate:B";
    const C: &str = "TITechTemplate:C";
    const G: &str = "TITechTemplate:G";
    const R: &str = "TIProjectTemplate:R";

    fn plan<'d>(ds: &'d ti_data::Dataset, campaign: &Campaign) -> CampaignPlan<'d> {
        let faction = ds.find(model::FACTION, "F").unwrap();
        let view = ds.view(Scope::scenario(ds.scenarios()[0].idx).with_faction(faction));
        let texts = Arc::new(Texts::load(ds, "en").unwrap());
        CampaignPlan::new(view, texts, Arc::default(), campaign)
    }

    fn completed(keys: &[(&str, u32)]) -> Vec<Completion> {
        keys.iter().map(|&(key, count)| Completion { key: key.into(), count }).collect()
    }

    fn campaign() -> Campaign {
        Campaign {
            name: "Test".into(),
            scenario: "S".into(),
            faction: "F".into(),
            goals: vec![G.into(), R.into()],
            ..Campaign::default()
        }
    }

    #[test]
    fn remaining_cost_applies_speed_and_points_in_plan_and_path() {
        let ds = small();
        let mut c = campaign();
        c.completed = completed(&[(A, 1)]);
        c.save = Some(SaveLink {
            research_speed: 2.0,
            progress: vec![SaveProgress {
                key: B.into(),
                points: 30.0,
                active: true,
            }],
            available: vec![],
            ..SaveLink::default()
        });
        let p = plan(&ds, &c);
        let result = p.result();
        let costs: Vec<(&str, f64)> = result.steps.iter().map(|s| (s.entity.key.as_str(), s.cost)).collect();
        // B: 200 / 2 − 30; G: 400 / 2; R: 10 / 2
        assert_eq!(costs, [(B, 70.0), (G, 200.0), (R, 5.0)]);
        assert_eq!((result.tech_cost, result.project_cost), (270.0, 5.0));
        // the save has not unlocked R
        assert_eq!(result.status[R], PlanStatus::NotUnlocked);
        assert_eq!(result.status[C], PlanStatus::Available);
        assert_eq!(
            result.next,
            [PlanNext {
                key: B.into(),
                unblocks: 1,
                dependent: Some(G.into())
            }]
        );

        let graph = p.graph(true);
        assert_eq!(graph.total_cost, result.tech_cost + result.project_cost);
        let mut keys: Vec<&str> = graph.nodes.iter().map(|n| n.key.as_str()).collect();
        keys.sort_unstable();
        assert_eq!(keys, [R, B, G]);
    }

    #[test]
    fn up_to_lost_and_unknown_keys() {
        let ds = small();
        let mut c = campaign();
        c.picks = vec![PlanPick {
            node: "TITechTemplate:Gone".into(),
            group: 0,
            option: A.into(),
        }];
        let p = plan(&ds, &c);
        assert_eq!(p.up_to(G).unwrap(), [A, B, G]);
        assert!(p.up_to("TITechTemplate:Gone").is_err());
        assert_eq!(p.result().unknown, ["TITechTemplate:Gone"]);

        c.completed = completed(&[(A, 1), (B, 1), (C, 1)]);
        let p = plan(&ds, &c);
        assert_eq!(lost(&p, A), [B, C]);
        assert!(lost(&p, C).is_empty());
    }

    fn keys(c: &Campaign) -> Vec<(&str, u32)> {
        c.completed.iter().map(|c| (c.key.as_str(), c.count)).collect()
    }

    #[test]
    fn mark_keeps_requirements_and_unmark_cascades() {
        let ds = small();
        let mut c = campaign();
        c.completed = completed(&[("TITechTemplate:Gone", 1)]);
        // G is locked: alone it is refused, with prerequisites its chain comes along
        assert!(plan(&ds, &c).mark(G, false).is_err());
        let marked = plan(&ds, &c).mark(G, true).unwrap();
        assert_eq!(keys(&marked), [("TITechTemplate:Gone", 1), (A, 1), (B, 1), (G, 1)]);
        let marked = plan(&ds, &marked).mark(R, false).unwrap();
        assert_eq!(plan(&ds, &marked).mark(R, true).unwrap(), marked, "already done");

        // un-marking A drops everything that needs it; unknown keys stay
        let mut repeated = marked.clone();
        repeated.completed.last_mut().unwrap().count = 3;
        let p = plan(&ds, &repeated);
        assert_eq!(lost(&p, A), [B, G, R]);
        assert_eq!(keys(&unmarked(p.unmark(A, &strings(&[R, G, B])))), [("TITechTemplate:Gone", 1)]);
        assert_eq!(keys(&unmarked(p.unmark(G, &[]))), [("TITechTemplate:Gone", 1), (A, 1), (B, 1), (R, 3)]);
        assert!(p.unmark("TITechTemplate:Gone", &[]).is_err());
    }

    /// What un-marking `key` un-marks with it.
    fn lost(p: &CampaignPlan<'_>, key: &str) -> Vec<String> {
        match p.unmark(key, &[]).unwrap() {
            Unmarked::Done { .. } => Vec::new(),
            Unmarked::Confirm { lost } => lost,
        }
    }

    fn strings(keys: &[&str]) -> Vec<String> {
        keys.iter().map(|k| k.to_string()).collect()
    }

    fn unmarked(u: CmdResult<Unmarked>) -> Campaign {
        match u.unwrap() {
            Unmarked::Done { campaign } => *campaign,
            Unmarked::Confirm { lost } => panic!("asked to confirm {lost:?}"),
        }
    }

    #[test]
    fn unmark_asks_again_when_the_cascade_is_not_the_confirmed_one() {
        let ds = small();
        let mut c = campaign();
        c.completed = completed(&[(A, 1), (B, 1)]);
        let p = plan(&ds, &c);
        // confirmed nothing, or B and C: un-marking A would un-mark B
        let confirm = Unmarked::Confirm { lost: strings(&[B]) };
        assert_eq!(p.unmark(A, &[]).unwrap(), confirm);
        assert_eq!(p.unmark(A, &strings(&[B, C])).unwrap(), confirm);
        // C was marked since B alone was confirmed
        c.completed = completed(&[(A, 1), (B, 1), (C, 1)]);
        let p = plan(&ds, &c);
        assert_eq!(p.unmark(A, &strings(&[B])).unwrap(), Unmarked::Confirm { lost: strings(&[B, C]) });
        assert!(keys(&unmarked(p.unmark(A, &strings(&[C, B])))).is_empty());
    }

    #[test]
    fn set_count_checks_requirements_and_repeats() {
        let ds = small();
        let mut c = campaign();
        // R needs A: not completed yet, it can't be counted either
        assert!(plan(&ds, &c).set_count(R, 2).is_err());
        c.completed = completed(&[(A, 1)]);
        let p = plan(&ds, &c);
        let counted = p.set_count(R, 3).unwrap();
        assert_eq!(keys(&counted), [(A, 1), (R, 3)]);
        // A is not repeatable, and 0 is un-marking
        assert!(p.set_count(A, 2).is_err());
        assert_eq!(p.set_count(A, 1).unwrap(), c);
        assert!(p.set_count(R, 0).is_err());
        // a count replaces every entry of the key
        let mut twice = counted.clone();
        twice.completed.push(Completion { key: R.into(), count: 1 });
        assert_eq!(keys(&plan(&ds, &twice).set_count(R, 2).unwrap()), [(A, 1), (R, 2)]);
    }

    /// The [`planning`] campaign as imported from `save`.
    fn imported(ds: &ti_data::Dataset, save: &ti_save::Save, goals: &[&str]) -> Campaign {
        let faction = ds.find(model::FACTION, planning::FACTION).unwrap();
        let view = ds.view(Scope::scenario(ds.scenarios()[0].idx).with_faction(faction));
        let research = SaveResearch::new(&view, save);
        Campaign {
            completed: research.completed.into_iter().map(|(key, count)| Completion { key, count }).collect(),
            goals: strings(goals),
            save: Some(SaveLink {
                research_speed: research.research_speed,
                progress: research
                    .points
                    .into_iter()
                    .map(|p| SaveProgress {
                        key: p.key,
                        points: p.points,
                        active: p.active,
                    })
                    .collect(),
                available: research.unlocked,
                pending: research.discovery.pending.map(Vec::from_iter),
                missed: research.discovery.missed.map(Vec::from_iter),
                shows_discovery: research.discovery.shown,
                ..SaveLink::default()
            }),
            ..campaign()
        }
    }

    /// Steps with what each still costs, in order.
    fn costs(r: &PlanResult) -> Vec<(&str, f64)> {
        r.steps.iter().map(|s| (s.entity.key.as_str(), s.cost)).collect()
    }

    #[test]
    fn excess_investment_costs_nothing_more() {
        let ds = planning::dataset();
        let mut save = planning::first_save();
        save.research_speed = Some(2.0);
        save.tech_slots[0].accumulated = 200.0;
        // 8,000 / 2 − 200
        assert_eq!(costs(&plan(&ds, &imported(&ds, &save, &[planning::B])).result()), [(planning::B, 3800.0)]);
        save.tech_slots[0].accumulated = 4001.0;
        let result = plan(&ds, &imported(&ds, &save, &[planning::B])).result();
        assert_eq!(costs(&result), [(planning::B, 0.0)]);
        assert_eq!(result.tech_cost, 0.0);
    }

    #[test]
    fn a_project_the_save_has_not_unlocked_blocks_but_is_not_next() {
        let ds = planning::dataset();
        let goals = [planning::SHIP];
        let result = plan(&ds, &imported(&ds, &planning::first_save(), &goals)).result();
        assert_eq!(costs(&result), [(planning::LAB, 600.0), (planning::SHIP, 1000.0)]);
        assert_eq!(result.status[planning::LAB], PlanStatus::NotUnlocked);
        assert!(result.next.is_empty());

        let result = plan(&ds, &imported(&ds, &planning::second_save(), &goals)).result();
        assert_eq!(costs(&result), [(planning::LAB, 450.0), (planning::SHIP, 1000.0)]);
        assert_eq!(result.status[planning::LAB], PlanStatus::Available);
        assert_eq!(result.next.len(), 1);
        assert!(result.steps[0].active);
    }

    #[test]
    fn a_project_is_explained_while_it_waits_and_recommended_once_available() {
        use planning::LAB;
        let ds = planning::dataset();
        let open = |save: &ti_save::Save| {
            let c = imported(&ds, save, &[planning::SHIP]);
            // as reopened from disk
            let c: Campaign = serde_json::from_str(&serde_json::to_string(&c).unwrap()).unwrap();
            let r = plan(&ds, &c).result();
            (
                r.status[LAB],
                r.discovery.get(LAB).copied(),
                r.next.iter().map(|n| n.key.clone()).collect::<Vec<_>>(),
            )
        };
        let lists = |pending: &[&str], missed: &[&str], shown: Option<bool>| ti_save::Save {
            pending_projects: Some(strings(pending)),
            missed_projects: Some(strings(missed)),
            shows_triggered_projects: shown,
            ..planning::first_save()
        };
        let waiting = |evidence| (PlanStatus::NotUnlocked, evidence, vec![]);
        use DiscoveryEvidence::{Missed, Pending};
        assert_eq!(open(&lists(&["Lab"], &[], Some(true))), waiting(Some(Pending)));
        assert_eq!(open(&lists(&[], &["Lab"], Some(true))), waiting(Some(Missed)));
        assert_eq!(open(&lists(&["Lab"], &["Lab"], Some(true))), waiting(Some(Pending)));
        // in no list, not shown in the game, or not recorded
        assert_eq!(open(&lists(&[], &[], Some(true))), waiting(None));
        assert_eq!(open(&lists(&["Lab"], &[], Some(false))), waiting(None));
        assert_eq!(open(&lists(&["Lab"], &[], None)), waiting(None));
        assert_eq!(open(&planning::first_save()), waiting(None));
        // the available list has the last word
        let unlocked = ti_save::Save {
            available_projects: strings(&["Repeat", "Lab"]),
            ..lists(&["Lab"], &["Lab"], Some(true))
        };
        assert_eq!(open(&unlocked), (PlanStatus::Available, None, strings(&[LAB])));
    }

    #[test]
    fn evidence_leaves_locked_completed_and_hidden_projects_alone() {
        use planning::{LAB, REPEAT, SHIP};
        let ds = planning::dataset();
        let save = ti_save::Save {
            pending_projects: Some(strings(&["Lab", "Ship", "Repeat", "Modded"])),
            missed_projects: Some(vec![]),
            shows_triggered_projects: Some(true),
            finished_projects: strings(&["Repeat"]),
            ..planning::first_save()
        };
        let c = imported(&ds, &save, &[SHIP]);
        let mut p = plan(&ds, &c);
        let result = p.result();
        // Ship still needs Lab, Repeat was completed (and is unlocked again), Modded is unknown
        assert_eq!(result.discovery, BTreeMap::from([(LAB.to_string(), DiscoveryEvidence::Pending)]));
        assert_eq!((result.status[SHIP], result.status[REPEAT]), (PlanStatus::Locked, PlanStatus::Done));
        assert!(result.unknown.is_empty() && result.spoilers.is_empty());
        // a spoiler's reason is not told, whatever the settings show
        p.spoilers = Arc::new(HashSet::from([p.id(LAB).unwrap()]));
        let result = p.result();
        assert!(result.discovery.is_empty());
        assert_eq!(result.spoilers, strings(&[LAB]));
    }

    #[test]
    fn manual_campaigns_plan_without_a_save() {
        let ds = planning::dataset();
        let mut c = imported(&ds, &planning::first_save(), &[planning::SHIP, planning::REPEAT]);
        c.save = None;
        let result = plan(&ds, &c).result();
        // full costs, and nothing is held back for an unlock the campaign knows nothing about
        assert_eq!(costs(&result), [(planning::LAB, 600.0), (planning::SHIP, 1000.0), (planning::REPEAT, 10.0)]);
        assert_eq!(result.status[planning::LAB], PlanStatus::Available);
        assert!(result.discovery.is_empty());
        assert_eq!(result.research_speed, 1.0);

        // a repeatable goal is met by one completion; the next one costs more
        c.completed.push(Completion {
            key: planning::REPEAT.into(),
            count: 2,
        });
        let p = plan(&ds, &c);
        assert_eq!(p.result().status[planning::REPEAT], PlanStatus::Done);
        assert_eq!(p.planner().cost(p.id(planning::REPEAT).unwrap()), 30.0);
    }

    fn pick(node: &str, option: &str) -> PlanPick {
        PlanPick {
            node: node.into(),
            group: 0,
            option: option.into(),
        }
    }

    /// Route, totals and path of a plan agree, and follow a pick and a newer save.
    #[test]
    fn picks_and_saves_change_the_whole_plan() {
        use planning::{A, B, C, C_OR_D, D, G, NEEDS_X, X};
        let ds = planning::dataset();
        let route = |c: &Campaign| {
            let p = plan(&ds, c);
            let result = p.result();
            let path = p.graph(true);
            assert_eq!(path.total_cost, result.tech_cost + result.project_cost);
            assert_eq!(path.nodes.len(), result.steps.len());
            let edges: BTreeSet<(String, String)> = path.edges.into_iter().map(|e| (e.from, e.to)).collect();
            let steps: Vec<String> = result.steps.into_iter().map(|s| s.entity.key).collect();
            (steps, result.tech_cost, edges)
        };
        let edge = |from: &str, to: &str| (from.to_string(), to.to_string());
        let mut c = imported(&ds, &planning::first_save(), &[G]);
        let auto = route(&c);
        assert_eq!(auto, (strings(&[B, G]), 1500.0, BTreeSet::from([edge(B, G)])));
        c.picks = vec![pick(G, A)];
        assert_eq!(route(&c), (strings(&[A, G]), 6000.0, BTreeSet::from([edge(A, G)])));
        // B is a step of its own now, but G is still planned to follow A
        c.goals.insert(0, B.into());
        assert_eq!(route(&c), (strings(&[B, A, G]), 6500.0, BTreeSet::from([edge(A, G)])));
        // resetting the pick and reopening the campaign reproduce the route
        c.goals.remove(0);
        c.picks.clear();
        assert_eq!(route(&c), auto);
        let reopened: Campaign = serde_json::from_str(&serde_json::to_string(&c).unwrap()).unwrap();
        assert_eq!(route(&reopened), auto);

        // the second save has put more into A
        let c = imported(&ds, &planning::second_save(), &[G]);
        assert_eq!(route(&c), (strings(&[A, G]), 1100.0, BTreeSet::from([edge(A, G)])));

        // D is only worth it while X is needed anyway; marking takes the route shown
        let mut c = imported(&ds, &planning::first_save(), &[NEEDS_X, C_OR_D]);
        assert_eq!(route(&c).0, [X, NEEDS_X, D, C_OR_D]);
        assert_eq!(plan(&ds, &c).up_to(C_OR_D).unwrap(), [X, D, C_OR_D]);
        c.goals.remove(0);
        assert_eq!(route(&c).0, [C, C_OR_D]);
        assert_eq!(plan(&ds, &c).up_to(C_OR_D).unwrap(), [C, C_OR_D]);
    }

    /// Per option of the only choice: estimate and change of the whole plan's tech points.
    fn options(r: &PlanResult) -> Vec<(&str, f64, Option<f64>)> {
        let [choice] = &r.choices[..] else { panic!("one choice") };
        choice
            .options
            .iter()
            .map(|o| (o.entity.key.as_str(), o.estimate, o.change.map(|c| c.tech)))
            .collect()
    }

    #[test]
    fn choices_are_explained_locally_and_for_the_whole_plan() {
        use planning::{A, B, C, C_OR_D, D, G, NEEDS_X};
        let ds = planning::dataset();
        let mut c = imported(&ds, &planning::first_save(), &[G]);
        let result = plan(&ds, &c).result();
        assert_eq!(options(&result), [(A, 5000.0, Some(4500.0)), (B, 500.0, None)]);
        assert_eq!((result.choices[0].chosen.as_str(), result.choices[0].picked), (B, false));
        // with A picked, Auto's option and what it would save stay visible
        c.picks = vec![pick(G, A)];
        let result = plan(&ds, &c).result();
        assert_eq!(options(&result), [(A, 5000.0, None), (B, 500.0, Some(-4500.0))]);
        assert_eq!((result.choices[0].auto.as_str(), result.choices[0].picked), (B, true));

        // goal order: with X paid for by an earlier goal, D is the cheap one
        let c = imported(&ds, &planning::first_save(), &[NEEDS_X, C_OR_D]);
        assert_eq!(options(&plan(&ds, &c).result()), [(C, 2000.0, Some(1500.0)), (D, 500.0, None)]);
        // The other way around the estimate can't see that the later goal needs X as well; the
        // whole-plan change shows what it missed.
        let c = imported(&ds, &planning::first_save(), &[C_OR_D, NEEDS_X]);
        assert_eq!(options(&plan(&ds, &c).result()), [(C, 2000.0, None), (D, 4500.0, Some(-1500.0))]);
    }

    #[test]
    fn next_is_ranked_by_what_it_unblocks_then_plan_order() {
        use planning::{JOIN, LEFT, NEEDS_X, REPEAT, SHARED, SOLO, X};
        let ds = planning::dataset();
        let c = imported(&ds, &planning::first_save(), &[SOLO, REPEAT, NEEDS_X, JOIN]);
        let result = plan(&ds, &c).result();
        let next: Vec<_> = result.next.iter().map(|n| (n.key.as_str(), n.unblocks, n.dependent.as_deref())).collect();
        assert_eq!(next, [(SHARED, 3, Some(LEFT)), (X, 1, Some(NEEDS_X)), (SOLO, 0, None), (REPEAT, 0, None)]);
    }

    fn real_campaign(b: &Backend) -> Campaign {
        let s = b.ds.scenarios().iter().find(|s| s.data_name == "2026Scenario").expect("2026 scenario");
        Campaign {
            name: "Test".into(),
            scenario: s.data_name.clone(),
            faction: "ResistCouncil".into(),
            ..Campaign::default()
        }
    }

    #[test]
    fn plan_on_real_data() {
        let Some(b) = backend() else { return };
        let mut c = real_campaign(&b);
        let goal = "TITechTemplate:NuclearFusioninSpace";
        c.goals = vec![goal.into(), "TITechTemplate:NoSuchTech".into()];
        let p = CampaignPlan::open(&b, "en", &c).unwrap();
        let up_to = p.up_to(goal).unwrap();
        assert_eq!(up_to.last().map(String::as_str), Some(goal));
        let plan = p.result();
        assert_eq!(plan.unknown, vec!["TITechTemplate:NoSuchTech".to_string()]);
        let keys: Vec<&str> = plan.steps.iter().map(|s| s.entity.key.as_str()).collect();
        assert_eq!(keys, up_to.iter().map(String::as_str).collect::<Vec<_>>());
        assert_eq!(keys.last(), Some(&goal));
        assert!(!plan.next.is_empty());
        assert!(plan.tech_cost > 0.0);
        for c in &plan.choices {
            let chosen = c.options.iter().find(|o| o.entity.key == c.chosen).unwrap();
            assert!(c.options.iter().all(|o| o.estimate >= chosen.estimate));
            assert!(c.options.iter().all(|o| o.change.is_none() == (o.entity.key == c.chosen)));
        }

        // the path holds exactly the plan's steps, linked by their requirements
        let path = p.graph(true);
        let mut path_keys: Vec<&str> = path.nodes.iter().map(|n| n.key.as_str()).collect();
        let mut step_keys = keys.clone();
        path_keys.sort_unstable();
        step_keys.sort_unstable();
        assert_eq!(path_keys, step_keys);
        assert!(!path.edges.is_empty());
        assert!(path.edges.iter().all(|e| keys.contains(&e.from.as_str()) && keys.contains(&e.to.as_str())));
        let goal_node = path.nodes.iter().find(|n| n.key == goal).unwrap();
        assert!(path.nodes.iter().all(|n| n.column <= goal_node.column));
        assert_eq!(path.total_cost, plan.tech_cost + plan.project_cost);

        // marking everything up to the goal empties the plan
        let c = p.mark(goal, true).unwrap();
        assert_eq!(c.completed.iter().map(|c| &c.key).collect::<Vec<_>>(), up_to.iter().collect::<Vec<_>>());
        let p = CampaignPlan::open(&b, "en", &c).unwrap();
        let plan = p.result();
        assert!(plan.steps.is_empty());
        assert_eq!(plan.status[goal], PlanStatus::Done);
        // un-marking the first step un-marks the goal too
        let first = &up_to[0];
        assert!(lost(&p, first).iter().any(|k| k == goal));
        let lost = lost(&p, first);
        let c = unmarked(p.unmark(first, &lost));
        assert!(!c.completed.iter().any(|x| x.key == *goal || x.key == *first));
    }
}
