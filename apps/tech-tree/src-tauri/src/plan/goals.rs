//! Goals a campaign doesn't have yet: how far away each of many is ([`Distances`]), and what
//! adding some would change ([`CampaignPlan::preview`]). Both plan with the campaign's own goals,
//! order and picks, and new goals last.

use std::collections::{HashMap, HashSet};
#[cfg(test)]
use std::sync::Arc;

use ti_data::{EntityId, Plan, Planner, Status, Texts, View};

use super::{CampaignPlan, research, resolve};
use crate::dto::{Campaign, EntityRef, PlanChange, PlanPick, PlanStep};
use crate::equipment::{self, dto::*};
use crate::error::{CmdError, CmdResult};
use crate::refs::{self, entity_ref};

/// Research distances from one campaign's plan, for many projects.
pub struct Distances<'p, 'd> {
    plan: &'p CampaignPlan<'d>,
    planner: Planner<'p, 'd>,
    steps: HashSet<EntityId>,
    known: HashMap<EntityId, Option<EquipmentResearch>>,
}

impl Distances<'_, '_> {
    /// `None` for a project that is neither completed nor researchable in the campaign.
    pub fn get(&mut self, project: EntityId) -> Option<EquipmentResearch> {
        if let Some(known) = self.known.get(&project) {
            return known.clone();
        }
        let distance = self.work_out(project);
        self.known.insert(project, distance.clone());
        distance
    }

    fn work_out(&self, project: EntityId) -> Option<EquipmentResearch> {
        let p = self.plan;
        let mut distance = EquipmentResearch {
            state: EquipmentResearchState::Complete,
            status: p.status(&self.planner, project),
            goal: p.state.goals.contains(&project),
            steps: 0,
            cost: PlanChange { tech: 0.0, project: 0.0 },
            choices: 0,
        };
        if p.completed(project) {
            distance.status = crate::dto::PlanStatus::Done;
            return Some(distance);
        }
        if self.steps.contains(&project) {
            distance.state = EquipmentResearchState::Planned;
            return Some(distance);
        }
        if !p.view.research_graph().is_obtainable(project) {
            return None;
        }
        // Goals are settled in order, so the steps of the campaign's own goals stay the same.
        let mut plan = self.planner.plan(&[&p.state.goals[..], &[project]].concat(), &p.state.picks);
        plan.steps.retain(|s| !self.steps.contains(s));
        distance.state = EquipmentResearchState::Additional;
        distance.steps = plan.steps.len();
        distance.cost = p.cost(&self.planner, &plan);
        distance.choices = plan.choices.iter().filter(|c| !c.picked && plan.steps.contains(&c.node)).count();
        Some(distance)
    }
}

/// `after` less `before`.
fn difference(after: PlanChange, before: PlanChange) -> PlanChange {
    PlanChange {
        tech: after.tech - before.tech,
        project: after.project - before.project,
    }
}

impl<'d> CampaignPlan<'d> {
    /// On synthetic data, for tests outside `plan`.
    #[cfg(test)]
    pub fn for_test(view: View<'d>, texts: Arc<Texts>, spoilers: Arc<HashSet<EntityId>>, campaign: &Campaign) -> Self {
        Self::new(view, texts, spoilers, campaign)
    }

    pub fn view(&self) -> &View<'d> {
        &self.view
    }

    pub fn texts(&self) -> &Texts {
        &self.texts
    }

    pub fn spoilers(&self) -> &HashSet<EntityId> {
        &self.spoilers
    }

    fn current(&self, planner: &Planner<'_, 'd>) -> Plan {
        planner.plan(&self.state.goals, &self.state.picks)
    }

    pub fn distances(&self) -> Distances<'_, 'd> {
        let planner = self.planner();
        let steps = self.current(&planner).steps.into_iter().collect();
        Distances {
            plan: self,
            planner,
            steps,
            known: HashMap::new(),
        }
    }

    /// Also research that this scope's graph lacks, such as a project taken from another faction.
    fn completed(&self, id: EntityId) -> bool {
        let key = refs::key(&self.view, id);
        self.state.progress.is_done(id) || self.campaign.completed.iter().any(|c| c.count > 0 && c.key == key)
    }

    fn step(&self, planner: &Planner<'_, 'd>, id: EntityId) -> PlanStep {
        PlanStep {
            entity: self.entity(id),
            cost: planner.remaining(id),
            progress: self.state.points.get(&id).copied().unwrap_or(0.0),
            active: self.state.active.contains(&id),
        }
    }

    fn entity(&self, id: EntityId) -> EntityRef {
        entity_ref(&self.view, &self.texts, id, &self.spoilers)
    }

    /// What adding the request's goals and picks would change, and the campaign with them. The
    /// result is worked out by planning that very campaign, so saving it gives the plan shown.
    pub fn preview(mut self, request: &GoalRequest) -> CmdResult<GoalPreview> {
        let (steps, before, removable) = {
            let planner = self.planner();
            let plan = self.current(&planner);
            let removable: Vec<(EntityId, PlanStep)> = plan.steps.iter().map(|&id| (id, self.step(&planner, id))).collect();
            (plan.steps.iter().copied().collect::<HashSet<_>>(), self.cost(&planner, &plan), removable)
        };
        let mut goals = Vec::new();
        let mut targets = Vec::new();
        for key in &request.targets {
            let (target, goal) = self.target(key, request.spoilers, &steps)?;
            if matches!(target.state, GoalTargetState::Add | GoalTargetState::Planned) {
                goals.extend(goal);
            }
            targets.push((target, goal));
        }
        let candidate = self.candidate(&goals, &request.picks, request.spoilers)?;
        let unchanged = candidate == self.campaign;
        self.state = resolve(&self.view, &candidate);
        self.campaign = candidate;

        let shown = |id: &EntityId| request.spoilers || !self.spoilers.contains(id);
        let planner = self.planner();
        let plan = self.current(&planner);
        let new: HashSet<EntityId> = plan.steps.iter().copied().filter(|s| !steps.contains(s)).collect();
        let on_the_way: HashSet<EntityId> = targets.iter().filter_map(|(_, goal)| *goal).flat_map(|g| plan.chain(g)).collect();

        let result = self.result();
        let after = PlanChange {
            tech: result.tech_cost,
            project: result.project_cost,
        };
        // `result` plans the same way: its choices are parallel to the plan's.
        let choices: Vec<RouteChoice> = plan
            .choices
            .iter()
            .zip(result.choices)
            .filter(|(c, _)| new.contains(&c.node) || on_the_way.contains(&c.node))
            // Never names a hidden option: Auto decides those.
            .filter(|(c, _)| shown(&c.node) && c.options.iter().all(|(o, _)| shown(o)))
            .map(|(c, choice)| RouteChoice {
                undecided: new.contains(&c.node) && !c.picked,
                choice,
            })
            .collect();
        let blocked = if targets
            .iter()
            .any(|(t, _)| matches!(t.state, GoalTargetState::Unavailable | GoalTargetState::Unknown))
        {
            Some(GoalBlock::Target)
        } else if unchanged {
            Some(GoalBlock::Nothing)
        } else if !request.accept_auto && choices.iter().any(|c| c.undecided) {
            Some(GoalBlock::Choice)
        } else {
            None
        };

        let kept: HashSet<EntityId> = plan.steps.iter().copied().collect();
        let mut planned = Vec::new();
        let mut complete: Vec<EntityId> = targets.iter().filter_map(|(_, goal)| *goal).filter(|g| self.completed(*g)).collect();
        for &id in plan.steps.iter().filter(|s| on_the_way.contains(s)) {
            if steps.contains(&id) {
                planned.push(id);
            }
            for group in self.view.research_graph().requirements(id) {
                complete.extend(group.options.iter().filter(|o| self.state.progress.is_done(**o)));
            }
        }
        let mut seen = HashSet::new();
        complete.retain(|id| seen.insert(*id));
        let refs = |ids: Vec<EntityId>| ids.into_iter().filter(|id| shown(id)).map(|id| self.entity(id)).collect();

        let mut distances = self.distances();
        let targets = targets
            .into_iter()
            .map(|(target, _)| self.with_power_plants(target, request.spoilers, &mut distances))
            .collect();
        Ok(GoalPreview {
            targets,
            blocked,
            added: plan
                .steps
                .iter()
                .filter(|s| new.contains(s) && shown(s))
                .map(|&id| self.step(&planner, id))
                .collect(),
            removed: removable
                .into_iter()
                .filter(|(id, _)| !kept.contains(id) && shown(id))
                .map(|(_, step)| step)
                .collect(),
            planned: refs(planned),
            complete: refs(complete),
            choices,
            change: difference(after, before),
            tech_cost: after.tech,
            project_cost: after.project,
            concealed: new.iter().filter(|id| !shown(id)).count(),
            candidate: blocked.is_none().then(|| self.campaign.clone()),
        })
    }

    /// A requested target and the research it stands for, if verified and not hidden. `steps`: of
    /// the current plan.
    fn target(&self, key: &str, spoilers: bool, steps: &HashSet<EntityId>) -> CmdResult<(GoalTarget, Option<EntityId>)> {
        let view = &self.view;
        let id = refs::parse_key(view, key)?;
        if !spoilers && self.spoilers.contains(&id) {
            return Err(CmdError::msg("This entry is hidden by the spoiler setting."));
        }
        if !view.exists(id) {
            return Err(CmdError::msg(format!("{key} does not exist in this campaign's scenario")));
        }
        let (unlock, goal, state) = if view.kind(id).is_research() {
            (None, Some(id), self.goal_state(id, steps))
        } else {
            let unlock = view
                .equipment_unlock(id)
                .ok_or_else(|| CmdError::msg(format!("{key} is neither research nor equipment")))?;
            let unlock = equipment::unlock_dto(view, &self.texts, &self.spoilers, spoilers, &unlock);
            let project = match &unlock {
                EquipmentUnlock::Route { project, .. } | EquipmentUnlock::Unavailable { project: Some(project), .. } => {
                    Some(refs::parse_key(view, &project.key)?)
                }
                _ => None,
            };
            let state = match &unlock {
                EquipmentUnlock::Starting => GoalTargetState::NoResearch,
                EquipmentUnlock::Route { .. } => project.map_or(GoalTargetState::Unknown, |p| self.goal_state(p, steps)),
                EquipmentUnlock::Unavailable { reason, .. } => match project {
                    Some(p) if *reason != UnavailableReason::OtherSide && self.completed(p) => GoalTargetState::Complete,
                    _ => GoalTargetState::Unavailable,
                },
                EquipmentUnlock::NotBuildable => GoalTargetState::Unavailable,
                EquipmentUnlock::Unknown { .. } | EquipmentUnlock::Concealed => GoalTargetState::Unknown,
            };
            (Some(unlock), project, state)
        };
        let target = GoalTarget {
            entity: self.entity(id),
            goal: goal.map(|g| self.entity(g)),
            state,
            unlock,
            power_plant: None,
        };
        Ok((target, goal))
    }

    fn goal_state(&self, id: EntityId, steps: &HashSet<EntityId>) -> GoalTargetState {
        if self.completed(id) {
            GoalTargetState::Complete
        } else if !self.view.research_graph().contains(id) || self.planner().status(id) == Status::Unobtainable {
            GoalTargetState::Unavailable
        } else if self.state.goals.contains(&id) {
            GoalTargetState::Goal
        } else if steps.contains(&id) {
            GoalTargetState::Planned
        } else {
            GoalTargetState::Add
        }
    }

    /// The campaign with `goals` after its own and `picks` in place of its own for the same
    /// requirement. Refuses picks the planner could not follow.
    fn candidate(&self, goals: &[EntityId], picks: &[PlanPick], spoilers: bool) -> CmdResult<Campaign> {
        let (view, graph) = (&self.view, self.view.research_graph());
        let mut campaign = self.campaign.clone();
        let mut known: HashSet<EntityId> = self.state.goals.iter().copied().collect();
        for &goal in goals {
            if known.insert(goal) {
                campaign.goals.push(refs::key(view, goal));
            }
        }
        for pick in picks {
            let (node, option) = (self.id(&pick.node)?, self.id(&pick.option)?);
            if !spoilers && (self.spoilers.contains(&node) || self.spoilers.contains(&option)) {
                return Err(CmdError::msg("This choice is hidden by the spoiler setting."));
            }
            let usable = graph
                .requirements(node)
                .get(pick.group)
                .is_some_and(|g| g.options.contains(&option) && graph.is_obtainable(option));
            if !usable {
                return Err(CmdError::msg(format!("{} is not an option for {}", pick.option, pick.node)));
            }
            let pick = PlanPick {
                node: refs::key(view, node),
                group: pick.group,
                option: refs::key(view, option),
            };
            let same = |p: &PlanPick| p.group == pick.group && research(view, &p.node) == Some(node);
            match campaign.picks.iter().position(same) {
                Some(i) => campaign.picks[i] = pick,
                None => campaign.picks.push(pick),
            }
        }
        Ok(campaign)
    }

    /// `target` with the power plants it needs, if it is a drive.
    fn with_power_plants(&self, target: GoalTarget, spoilers: bool, distances: &mut Distances<'_, 'd>) -> GoalTarget {
        let Some(id) = refs::parse_key(&self.view, &target.entity.key).ok() else {
            return target;
        };
        GoalTarget {
            power_plant: equipment::power_plant_need(&self.view, &self.texts, &self.spoilers, spoilers, id, distances),
            ..target
        }
    }
}

#[cfg(test)]
mod tests {
    use serde_json::{Value, json};
    use ti_data::scenario::META;
    use ti_data::test_support::{dataset, scenario};
    use ti_data::{Dataset, model};

    use super::*;
    use crate::commands::tests::backend;
    use crate::dto::{Completion, PlanStatus, SaveLink, SaveProgress};
    use crate::equipment::tests::{campaign, open};

    const P: &str = "TIProjectTemplate";

    fn key(name: &str) -> String {
        format!("{P}:{name}")
    }

    /// Shared ← Direct; Either needs (Cheap or Dear) and Shared; Nested needs Either; Theirs is F2's.
    fn data() -> Dataset {
        let r = |name: &str, cost: f64, prereqs: &[&str]| json!({"dataName": name, "researchCost": cost, "prereqs": prereqs});
        let with = |mut v: Value, field: &str, value: Value| {
            v[field] = value;
            v
        };
        let drive = |name: &str, project: &str| {
            json!({"dataName": name, "thrusters": 1, "thrust_N": 1000, "EV_kps": 40, "efficiency": 0.5, "driveClassification": "Electromagnetic",
                "requiredPowerPlant": "Fuel_Cell", "requiredProjectName": project})
        };
        let plant =
            |name: &str, class: &str, project: &str| json!({"dataName": name, "powerPlantClass": class, "maxOutput_GW": 10, "requiredProjectName": project});
        dataset(
            &[
                (META, vec![scenario("S", 1, &[], None)]),
                (
                    model::TECH,
                    vec![
                        r("Base", 10.0, &[]),
                        r("Shared", 100.0, &["Base"]),
                        r("Cheap", 200.0, &[]),
                        r("Dear", 500.0, &[]),
                    ],
                ),
                (
                    model::PROJECT,
                    vec![
                        r("Direct", 30.0, &["Shared"]),
                        with(r("Either", 40.0, &["Cheap", "Shared"]), "altPrereq0", json!("Dear")),
                        r("Nested", 50.0, &["Either"]),
                        with(r("Theirs", 60.0, &[]), "factionPrereq", json!(["F2"])),
                        r("Secret", 70.0, &["Base"]),
                    ],
                ),
                (model::FACTION, vec![json!({"dataName": "F"}), json!({"dataName": "F2"})]),
                (
                    "TIDriveTemplate",
                    vec![
                        drive("Freex1", ""),
                        drive("Directx1", "Direct"),
                        drive("Eitherx1", "Either"),
                        drive("Nestedx1", "Nested"),
                        drive("Theirsx1", "Theirs"),
                        drive("Secretx1", "Secret"),
                        drive("Typox1", "Nope"),
                    ],
                ),
                (
                    "TIPowerPlantTemplate",
                    vec![
                        plant("Cell", "Fuel_Cell", "Direct"),
                        plant("Other", "Z_Pinch_Fusion", ""),
                        plant("Hidden", "Fuel_Cell", "Secret"),
                    ],
                ),
            ],
            json!({}),
        )
    }

    fn drive(name: &str) -> String {
        format!("TIDriveTemplate:{name}x1")
    }

    fn request(targets: &[String]) -> GoalRequest {
        GoalRequest {
            targets: targets.to_vec(),
            ..GoalRequest::default()
        }
    }

    fn pick(option: &str) -> PlanPick {
        PlanPick {
            node: key("Either"),
            group: 0,
            option: format!("TITechTemplate:{option}"),
        }
    }

    fn preview(ds: &Dataset, c: &Campaign, r: &GoalRequest) -> GoalPreview {
        open(ds, c, &[]).preview(r).unwrap()
    }

    fn names(steps: &[PlanStep]) -> Vec<&str> {
        steps.iter().map(|s| s.entity.data_name.as_str()).collect()
    }

    fn ref_names(refs: &[EntityRef]) -> Vec<&str> {
        refs.iter().map(|e| e.data_name.as_str()).collect()
    }

    fn cost(tech: f64, project: f64) -> PlanChange {
        PlanChange { tech, project }
    }

    #[test]
    fn preview_counts_only_what_the_plan_lacks_and_matches_the_applied_plan() {
        let ds = data();
        let mut c = campaign(&[&key("Direct")]);
        c.updated = 7;
        c.completed = vec![Completion {
            key: "TITechTemplate:Base".into(),
            count: 1,
        }];
        let before = open(&ds, &c, &[]).result();
        let p = preview(
            &ds,
            &c,
            &GoalRequest {
                accept_auto: true,
                ..request(&[drive("Nested")])
            },
        );
        assert_eq!(names(&p.added), ["Cheap", "Either", "Nested"]);
        assert_eq!((ref_names(&p.planned), ref_names(&p.complete)), (vec!["Shared"], vec!["Base"]));
        assert_eq!((p.change, p.blocked), (cost(200.0, 90.0), None));
        assert_eq!(p.targets[0].goal.as_ref().unwrap().key, key("Nested"));

        let applied = p.candidate.unwrap();
        assert_eq!(applied.goals, [key("Direct"), key("Nested")]);
        assert_eq!((applied.id.as_str(), applied.updated), (c.id.as_str(), c.updated), "applies to this revision");
        assert!(applied.picks.is_empty(), "accepting Auto pins nothing");
        let after = open(&ds, &applied, &[]).result();
        assert_eq!((after.tech_cost, after.project_cost), (p.tech_cost, p.project_cost));
        assert_eq!(cost(after.tech_cost - before.tech_cost, after.project_cost - before.project_cost), p.change);
        assert_eq!(names(&after.steps), [names(&before.steps), names(&p.added)].concat());
    }

    #[test]
    fn a_route_must_be_chosen_and_is_applied_with_its_goal() {
        let ds = data();
        let c = campaign(&[]);
        let mut r = request(&[drive("Nested")]);
        let p = preview(&ds, &c, &r);
        assert_eq!((p.blocked, p.candidate.is_none()), (Some(GoalBlock::Choice), true));
        assert!(p.choices.len() == 1 && p.choices[0].undecided);
        // the preview shows Auto's way meanwhile
        assert_eq!(p.change, cost(310.0, 90.0));

        r.picks = vec![pick("Dear")];
        let p = preview(&ds, &c, &r);
        assert!(p.choices[0].choice.picked && !p.choices[0].undecided);
        assert_eq!(p.change, cost(610.0, 90.0));
        let applied = p.candidate.unwrap();
        assert_eq!((applied.goals.len(), &applied.picks), (1, &r.picks));

        // Picking anew replaces the pick, changes the current plan and drops the other way.
        r.picks = vec![pick("Cheap")];
        let p = preview(&ds, &applied, &r);
        assert_eq!((names(&p.added), names(&p.removed)), (vec!["Cheap"], vec!["Dear"]));
        assert_eq!(p.change, cost(-300.0, 0.0));
        assert_eq!(p.candidate.unwrap().picks, r.picks);
    }

    #[test]
    fn targets_that_cannot_be_planned_block_the_edit() {
        let ds = data();
        let mut c = campaign(&[&key("Direct"), &key("Either")]);
        c.completed = vec![Completion { key: key("Secret"), count: 1 }];
        let state = |target: String| preview(&ds, &c, &request(&[target])).targets[0].state;
        assert_eq!(state(drive("Free")), GoalTargetState::NoResearch);
        assert_eq!(state(drive("Secret")), GoalTargetState::Complete);
        assert_eq!(state(drive("Direct")), GoalTargetState::Goal);
        assert_eq!(state("TITechTemplate:Shared".into()), GoalTargetState::Planned);
        assert_eq!(state(drive("Nested")), GoalTargetState::Add);
        assert_eq!(state(drive("Theirs")), GoalTargetState::Unavailable);
        assert_eq!(state(key("Theirs")), GoalTargetState::Unavailable);
        assert_eq!(state(drive("Typo")), GoalTargetState::Unknown);

        let blocked = |targets: &[String]| {
            let p = preview(&ds, &c, &request(targets));
            assert_eq!(p.candidate.is_none(), p.blocked.is_some());
            p.blocked
        };
        assert_eq!(blocked(&[drive("Nested"), drive("Typo")]), Some(GoalBlock::Target));
        assert_eq!(blocked(&[drive("Free"), drive("Direct"), drive("Secret")]), Some(GoalBlock::Nothing));
        // Either is planned already, so its choice was made
        assert_eq!(blocked(&[drive("Nested"), drive("Free")]), None);

        // The faction may have got another faction's project all the same.
        c.completed[0].key = key("Theirs");
        assert_eq!(preview(&ds, &c, &request(&[drive("Theirs")])).targets[0].state, GoalTargetState::Complete);

        for bad in ["TIDriveTemplate:Nope", "TIFactionTemplate:F"] {
            assert!(open(&ds, &c, &[]).preview(&request(&[bad.into()])).is_err(), "{bad}");
        }
        for (node, group, option) in [("Either", 0, "Shared"), ("Either", 9, "Dear"), ("Nested", 0, "Dear")] {
            let r = GoalRequest {
                picks: vec![PlanPick {
                    node: key(node),
                    group,
                    option: format!("TITechTemplate:{option}"),
                }],
                ..GoalRequest::default()
            };
            assert!(open(&ds, &c, &[]).preview(&r).is_err(), "{node} {group} {option}");
        }
    }

    #[test]
    fn several_targets_are_one_edit() {
        let ds = data();
        let c = campaign(&[]);
        let r = GoalRequest {
            accept_auto: true,
            ..request(&[drive("Direct"), drive("Either"), "TIPowerPlantTemplate:Cell".into()])
        };
        let p = preview(&ds, &c, &r);
        // the drive and its plant share a project, both routes share Base and Shared
        assert_eq!(p.candidate.unwrap().goals, [key("Direct"), key("Either")]);
        assert_eq!(names(&p.added), ["Base", "Shared", "Direct", "Cheap", "Either"]);
        assert_eq!(p.change, cost(310.0, 70.0));
    }

    #[test]
    fn power_plants_are_listed_apart_from_the_route() {
        let ds = data();
        let p = preview(&ds, &campaign(&[]), &request(&[drive("Direct"), key("Direct")]));
        let need = p.targets[0].power_plant.as_ref().unwrap();
        assert_eq!((need.class.as_str(), need.label.as_str()), ("Fuel_Cell", "Fuel Cell"));
        let plants = need.plants.as_ref().unwrap();
        assert_eq!(plants.iter().map(|p| p.entity.data_name.as_str()).collect::<Vec<_>>(), ["Cell", "Hidden"]);
        // Cell's project comes with the drive's; Hidden still needs its own
        let research: Vec<_> = plants.iter().map(|p| p.research.as_ref().unwrap()).map(|r| (r.state, r.cost)).collect();
        assert_eq!(
            research,
            [
                (EquipmentResearchState::Planned, cost(0.0, 0.0)),
                (EquipmentResearchState::Additional, cost(0.0, 70.0))
            ]
        );
        assert!(p.targets[1].power_plant.is_none());
    }

    #[test]
    fn hidden_research_is_never_named() {
        let ds = data();
        let c = campaign(&[]);
        let secret = key("Secret");
        let run = |target: String, spoilers: bool| {
            open(&ds, &c, &[&secret, "TITechTemplate:Base"]).preview(&GoalRequest {
                spoilers,
                ..request(&[target])
            })
        };
        let error = run(secret.clone(), false).unwrap_err().to_string();
        assert!(!error.contains("Secret"), "{error}");
        let p = run(drive("Secret"), false).unwrap();
        assert_eq!((p.targets[0].state, p.blocked), (GoalTargetState::Unknown, Some(GoalBlock::Target)));
        assert!(!serde_json::to_string(&p).unwrap().contains(&secret));
        assert_eq!(run(drive("Secret"), true).unwrap().targets[0].state, GoalTargetState::Add);
        // a hidden step on the way is counted and paid for, not listed
        let p = run(drive("Direct"), false).unwrap();
        assert_eq!((names(&p.added), p.concealed, p.change), (vec!["Shared", "Direct"], 1, cost(110.0, 30.0)));
    }

    #[test]
    fn distances_use_the_campaign_and_agree_with_the_preview() {
        let ds = data();
        let mut c = campaign(&[&key("Direct")]);
        c.save = Some(SaveLink {
            research_speed: 2.0,
            progress: vec![SaveProgress {
                key: "TITechTemplate:Dear".into(),
                points: 249.0,
                active: true,
            }],
            available: vec![key("Direct")],
            ..SaveLink::default()
        });
        let plan = open(&ds, &c, &[]);
        let id = |name| ds.find(P, name).unwrap();
        let mut distances = plan.distances();
        let nested = distances.get(id("Nested")).unwrap();
        // half the cost, and Dear is nearly done: 1 left of it, 20 + 25 for the projects
        assert_eq!((nested.steps, nested.cost, nested.choices), (3, cost(1.0, 45.0), 1));
        assert_eq!((nested.state, nested.status), (EquipmentResearchState::Additional, PlanStatus::Locked));
        let direct = distances.get(id("Direct")).unwrap();
        assert_eq!((direct.state, direct.goal, direct.steps), (EquipmentResearchState::Planned, true, 0));
        assert_eq!(distances.get(id("Theirs")), None);

        let p = preview(&ds, &c, &request(&[drive("Nested")]));
        assert_eq!((p.change, p.added.len()), (nested.cost, nested.steps));

        // marked by hand, without a save: normal speed, nothing put in
        c.save = None;
        assert_eq!(open(&ds, &c, &[]).distances().get(id("Nested")).unwrap().cost, cost(200.0, 90.0));
    }

    /// Every researchable item of every category on real data, against the applied plan.
    #[test]
    fn previews_on_real_data() {
        let Some(b) = backend() else { return };
        let c = Campaign {
            name: "Test".into(),
            scenario: "2026Scenario".into(),
            faction: "ResistCouncil".into(),
            goals: vec!["TITechTemplate:NuclearFusioninSpace".into()],
            ..Campaign::default()
        };
        let plan = CampaignPlan::open(&b, "en", &c).unwrap();
        for category in ti_data::EquipmentCategory::ALL {
            let table = plan.view.equipment(&plan.texts, category, &|id| !plan.spoilers.contains(&id));
            let mut distances = plan.distances();
            let far = table.rows.iter().filter_map(|r| Some((r, distances.get(r.unlock.goal()?)?)));
            let Some((row, distance)) = far.max_by_key(|(_, d)| d.steps) else { continue };
            let p = CampaignPlan::open(&b, "en", &c)
                .unwrap()
                .preview(&GoalRequest {
                    accept_auto: true,
                    ..request(std::slice::from_ref(&row.key))
                })
                .unwrap();
            assert_eq!((p.added.len(), p.concealed), (distance.steps, 0), "{}", row.key);
            let applied = CampaignPlan::open(&b, "en", &p.candidate.unwrap()).unwrap().result();
            assert_eq!((applied.tech_cost, applied.project_cost), (p.tech_cost, p.project_cost), "{}", row.key);
            assert!((p.change.tech - distance.cost.tech).abs() < 1e-3 && (p.change.project - distance.cost.project).abs() < 1e-3);
        }
    }
}
