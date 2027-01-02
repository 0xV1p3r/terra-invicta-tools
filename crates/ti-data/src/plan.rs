//! Research planning against what a campaign has already researched.
//!
//! [`Progress`] holds completion counts (repeatable projects and end-game techs can be
//! completed more than once). It is campaign state, kept apart from the [`Dataset`](crate::Dataset):
//! callers persist it by stable `(template, dataName)` keys and rebuild it per loaded dataset.
//!
//! Game rule (`TechPrereqsSatisfied`): a requirement group is met once any of its options
//! is completed. Project availability is also gated by unlock rolls, objectives and
//! nations (see `docs/research/game-semantics.md`); [`Status::Available`] only means the
//! prerequisites are met.

mod route;

use std::cell::OnceCell;
use std::collections::{BTreeSet, HashMap, HashSet};

use crate::dataset::EntityId;
use crate::graph::ResearchGraph;
use crate::view::View;
use route::{Route, Router};

/// Completed research of one campaign: entity → times completed (at least 1).
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Progress {
    done: HashMap<EntityId, u32>,
}

impl Progress {
    pub fn new() -> Self {
        Self::default()
    }

    /// Set how often `id` was completed; 0 removes it.
    pub fn set(&mut self, id: EntityId, count: u32) {
        if count == 0 {
            self.done.remove(&id);
        } else {
            self.done.insert(id, count);
        }
    }

    pub fn count(&self, id: EntityId) -> u32 {
        self.done.get(&id).copied().unwrap_or(0)
    }

    pub fn is_done(&self, id: EntityId) -> bool {
        self.done.contains_key(&id)
    }

    pub fn iter(&self) -> impl Iterator<Item = (EntityId, u32)> + '_ {
        self.done.iter().map(|(id, n)| (*id, *n))
    }

    pub fn len(&self) -> usize {
        self.done.len()
    }

    pub fn is_empty(&self) -> bool {
        self.done.is_empty()
    }
}

/// Where a tech or project stands in a campaign.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum Status {
    Done,
    /// Every requirement group has a completed option (projects may still need an unlock roll).
    Available,
    /// Obtainable, but some requirement is not completed yet.
    Locked,
    /// Can never be researched in this scope (see [`ResearchGraph::is_obtainable`]).
    Unobtainable,
}

/// An OR-group the plan had to decide: none of its options is completed yet and several could be.
#[derive(Debug, Clone, PartialEq)]
pub struct Choice {
    pub node: EntityId,
    /// Index into [`ResearchGraph::requirements`] of `node`.
    pub group: usize,
    pub chosen: EntityId,
    /// `chosen` comes from the caller's picks rather than Auto.
    pub picked: bool,
    /// The option Auto takes: the cheapest of `options` (the first of equally cheap ones).
    pub auto: EntityId,
    /// Usable options with the remaining cost each was estimated to add when the choice was made:
    /// its missing research that earlier goals and choices had not selected yet. A local estimate:
    /// it leaves out what later goals and choices could share.
    pub options: Vec<(EntityId, f64)>,
}

/// Everything still to research for some goals, prerequisites first.
#[derive(Debug, Clone, Default)]
pub struct Plan {
    /// Research order: every step comes after the steps it needs. Goals are handled in the
    /// given order, so the first goal's chain comes first.
    pub steps: Vec<EntityId>,
    pub choices: Vec<Choice>,
    /// Goals that can never be researched in this scope (they and their chains are not in `steps`).
    pub unreachable: Vec<EntityId>,
    /// Step → the steps it needs directly (the chosen option of every open group).
    needs: HashMap<EntityId, Vec<EntityId>>,
}

impl Plan {
    /// The steps that `id` needs directly.
    pub fn needs(&self, id: EntityId) -> &[EntityId] {
        self.needs.get(&id).map(Vec::as_slice).unwrap_or(&[])
    }

    /// For each step, how many later steps need it (transitively); parallel to `steps`.
    pub fn unblocks(&self) -> Vec<usize> {
        let mut needed_by: HashMap<EntityId, Vec<EntityId>> = HashMap::new();
        for (node, needs) in &self.needs {
            for n in needs {
                needed_by.entry(*n).or_default().push(*node);
            }
        }
        self.steps
            .iter()
            .map(|&start| {
                let mut seen = HashSet::new();
                let mut stack = vec![start];
                while let Some(n) = stack.pop() {
                    for &d in needed_by.get(&n).into_iter().flatten() {
                        if seen.insert(d) {
                            stack.push(d);
                        }
                    }
                }
                seen.len()
            })
            .collect()
    }

    /// The first step that needs `id` directly.
    pub fn next_dependent(&self, id: EntityId) -> Option<EntityId> {
        self.steps.iter().copied().find(|s| self.needs(*s).contains(&id))
    }

    /// `id` and the steps it needs, transitively, in research order (empty if `id` is no step).
    pub fn chain(&self, id: EntityId) -> Vec<EntityId> {
        let mut wanted = HashSet::from([id]);
        // Steps come after what they need, so one pass from the back finds them all.
        for s in self.steps.iter().rev() {
            if wanted.contains(s) {
                wanted.extend(self.needs(*s));
            }
        }
        self.steps.iter().copied().filter(|s| wanted.contains(s)).collect()
    }
}

/// Picks for OR-groups: `(node, group index)` → option to research.
pub type Picks = HashMap<(EntityId, usize), EntityId>;

/// Planning queries over one scoped view and one campaign's progress.
pub struct Planner<'a, 'd> {
    view: &'a View<'d>,
    graph: &'a ResearchGraph,
    progress: &'a Progress,
    /// Research speed (costs are divided by it) and points already put in.
    speed: f64,
    points: HashMap<EntityId, f64>,
    router: OnceCell<Router<'a>>,
}

impl<'a, 'd> Planner<'a, 'd> {
    /// At normal speed, with no points put in yet (see [`Planner::with_investment`]).
    pub fn new(view: &'a View<'d>, progress: &'a Progress) -> Self {
        Self {
            view,
            graph: view.research_graph(),
            progress,
            speed: 1.0,
            points: HashMap::new(),
            router: OnceCell::new(),
        }
    }

    /// With the campaign's research speed (see [`research_speed`](crate::research_speed)) and the
    /// points put into unfinished research.
    pub fn with_investment(self, speed: f64, points: HashMap<EntityId, f64>) -> Self {
        Self {
            speed,
            points,
            router: OnceCell::new(),
            ..self
        }
    }

    pub fn status(&self, id: EntityId) -> Status {
        if self.progress.is_done(id) {
            Status::Done
        } else if !self.graph.is_obtainable(id) {
            Status::Unobtainable
        } else if self.requirements_met(id, self.progress) {
            Status::Available
        } else {
            Status::Locked
        }
    }

    fn requirements_met(&self, id: EntityId, progress: &Progress) -> bool {
        self.graph.requirements(id).iter().all(|g| g.options.iter().any(|o| progress.is_done(*o)))
    }

    /// Cost of researching `id` once more: [`View::research_cost`] `× (1 + completions)` for repeatable
    /// projects and end-game techs (the latter repeat per category, one tech each), else `researchCost`.
    /// Campaign speed is not applied, see [`Planner::remaining`].
    pub fn cost(&self, id: EntityId) -> f64 {
        let base = self.view.research_cost(id);
        if self.view.repeats(id) {
            base * f64::from(1 + self.progress.count(id))
        } else {
            base
        }
    }

    /// Points `id` still needs: [`Planner::cost`] at the campaign's speed minus the points put in,
    /// at least 0. What plans compare options by and add up.
    pub fn remaining(&self, id: EntityId) -> f64 {
        (self.cost(id) / self.speed - self.points.get(&id).copied().unwrap_or(0.0)).max(0.0)
    }

    /// What is still missing for `goals`. Open OR-groups take the option in `picks` when it is
    /// usable, else the one estimated to add the least [remaining](Planner::remaining) cost to
    /// what is planned already (see [`Choice::options`]).
    pub fn plan(&self, goals: &[EntityId], picks: &Picks) -> Plan {
        let router = self
            .router
            .get_or_init(|| Router::new(self.graph, |id| self.progress.is_done(id), |id| self.remaining(id)));
        let mut route = Route::new(router, picks);
        let mut plan = Plan::default();
        let mut seen = HashSet::new();
        for &goal in goals {
            if !self.graph.contains(goal) || self.progress.is_done(goal) {
                continue;
            }
            if !self.graph.is_obtainable(goal) {
                if !plan.unreachable.contains(&goal) {
                    plan.unreachable.push(goal);
                }
                continue;
            }
            route.add_goal(goal);
            Self::place(goal, &mut route, &mut plan, &mut seen);
        }
        plan
    }

    /// Post-order DFS (iterative) along the route: a node is placed after what it needs.
    fn place(root: EntityId, route: &mut Route<'_, '_>, plan: &mut Plan, seen: &mut HashSet<EntityId>) {
        // (node, next index into its needs)
        let mut stack = Vec::new();
        let mut visit = |id: EntityId, plan: &mut Plan, stack: &mut Vec<(EntityId, usize)>| {
            if seen.insert(id) {
                plan.needs.insert(id, route.needs(id));
                plan.choices.extend(route.take_choices(id));
                stack.push((id, 0));
            }
        };
        visit(root, plan, &mut stack);
        while let Some((id, next)) = stack.last_mut() {
            if let Some(&need) = plan.needs[id].get(*next) {
                *next += 1;
                visit(need, plan, &mut stack);
            } else {
                plan.steps.push(*id);
                stack.pop();
            }
        }
    }

    /// Everything to mark completed when `id` is marked "researched up to here": `id` plus the
    /// steps it needs (empty if `id` is already done or can never be researched). They follow the
    /// plan for `goals`, so marking a step marks the route shown; other research is routed as a
    /// last goal.
    pub fn up_to(&self, id: EntityId, goals: &[EntityId], picks: &Picks) -> Vec<EntityId> {
        let mut plan = self.plan(goals, picks);
        if !plan.steps.contains(&id) {
            plan = self.plan(&[goals, &[id]].concat(), picks);
        }
        if plan.steps.contains(&id) { plan.chain(id) } else { Vec::new() }
    }

    /// Completed research that would lose a requirement if `id` were not completed
    /// (transitively), in no particular order; never contains `id`.
    pub fn dependents_lost(&self, id: EntityId) -> BTreeSet<EntityId> {
        let mut progress = self.progress.clone();
        progress.set(id, 0);
        let mut lost = BTreeSet::new();
        let mut frontier = vec![id];
        while let Some(n) = frontier.pop() {
            for d in self.graph.dependents(n) {
                if progress.is_done(d.node) && !self.requirements_met(d.node, &progress) {
                    progress.set(d.node, 0);
                    lost.insert(d.node);
                    frontier.push(d.node);
                }
            }
        }
        lost
    }
}

#[cfg(test)]
mod tests {
    use serde_json::{Value, json};

    use super::*;
    use crate::model;
    use crate::scenario::META;
    use crate::test_support::{dataset, id, planning};
    use crate::view::Scope;

    fn tech(name: &str, cost: f64, prereqs: &[&str]) -> Value {
        json!({"dataName": name, "researchCost": cost, "prereqs": prereqs})
    }

    fn ds_with(techs: Vec<Value>, projects: Vec<Value>) -> crate::Dataset {
        let factions = vec![json!({"dataName": "F1"}), json!({"dataName": "F2"})];
        dataset(
            &[
                (META, vec![crate::test_support::scenario("S", 1, &[], None)]),
                (model::TECH, techs),
                (model::PROJECT, projects),
                (model::FACTION, factions),
            ],
            json!({}),
        )
    }

    fn done(ids: &[EntityId]) -> Progress {
        let mut p = Progress::new();
        for &i in ids {
            p.set(i, 1);
        }
        p
    }

    #[test]
    fn status_follows_completed_options() {
        let ds = ds_with(
            vec![
                tech("A", 10.0, &[]),
                tech("B", 10.0, &[]),
                json!({"dataName": "C", "researchCost": 10.0, "prereqs": ["A"], "altPrereq0": "B"}),
                tech("D", 10.0, &["C", "A"]),
                tech("X1", 1.0, &["X2"]),
                tech("X2", 1.0, &["X1"]),
            ],
            vec![],
        );
        let view = ds.overview();
        let t = |n| id(&ds, model::TECH, n);
        let progress = done(&[t("B")]);
        let p = Planner::new(&view, &progress);
        assert_eq!(p.status(t("B")), Status::Done);
        assert_eq!(p.status(t("A")), Status::Available);
        // the alternative B satisfies C's only group
        assert_eq!(p.status(t("C")), Status::Available);
        assert_eq!(p.status(t("D")), Status::Locked);
        assert_eq!(p.status(t("X1")), Status::Unobtainable);
    }

    #[test]
    fn plan_orders_prerequisites_first_and_takes_the_cheaper_option() {
        // G needs (P or Q) and R; P's chain is expensive, Q's cheap.
        let ds = ds_with(
            vec![
                tech("Base", 5.0, &[]),
                tech("Big", 1000.0, &["Base"]),
                tech("P", 10.0, &["Big"]),
                tech("Q", 50.0, &["Base"]),
                tech("R", 1.0, &["Base"]),
                json!({"dataName": "G", "researchCost": 1.0, "prereqs": ["P", "R"], "altPrereq0": "Q"}),
            ],
            vec![],
        );
        let view = ds.overview();
        let t = |n| id(&ds, model::TECH, n);
        let progress = Progress::new();
        let p = Planner::new(&view, &progress);
        let plan = p.plan(&[t("G")], &Picks::new());
        assert_eq!(plan.steps, vec![t("Base"), t("Q"), t("R"), t("G")]);
        let choice = Choice {
            node: t("G"),
            group: 0,
            chosen: t("Q"),
            picked: false,
            auto: t("Q"),
            // R needs Base anyway, so neither option is charged for it
            options: vec![(t("P"), 1010.0), (t("Q"), 50.0)],
        };
        assert_eq!(plan.choices, vec![choice.clone()]);
        assert_eq!(plan.unblocks(), vec![3, 1, 1, 0]);
        assert_eq!(plan.next_dependent(t("Base")), Some(t("Q")));
        assert_eq!(plan.next_dependent(t("G")), None);

        // a pick overrides the estimate
        let picks = Picks::from([((t("G"), 0), t("P"))]);
        let plan = p.plan(&[t("G")], &picks);
        assert_eq!(plan.steps, vec![t("Base"), t("Big"), t("P"), t("R"), t("G")]);
        let picked = Choice {
            chosen: t("P"),
            picked: true,
            ..choice
        };
        assert_eq!(plan.choices, [picked]);

        // completed options close the group; completed steps are skipped
        let progress = done(&[t("Base"), t("P")]);
        let p = Planner::new(&view, &progress);
        let plan = p.plan(&[t("G")], &Picks::new());
        assert_eq!(plan.steps, vec![t("R"), t("G")]);
        assert!(plan.choices.is_empty());
    }

    #[test]
    fn goals_share_steps_and_unreachable_goals_are_reported() {
        let ds = ds_with(
            vec![tech("A", 1.0, &[]), tech("B", 1.0, &["A"]), tech("C", 1.0, &["A"])],
            vec![
                json!({"dataName": "Mine", "researchCost": 1.0, "prereqs": ["B"]}),
                json!({"dataName": "Theirs", "factionPrereq": ["F1"]}),
                json!({"dataName": "NeedsTheirs", "prereqs": ["Theirs"]}),
            ],
        );
        let s = ds.scenarios()[0].idx;
        let f2 = id(&ds, model::FACTION, "F2");
        let view = ds.view(Scope::scenario(s).with_faction(f2));
        let t = |n| id(&ds, model::TECH, n);
        let pr = |n| id(&ds, model::PROJECT, n);
        let progress = Progress::new();
        let p = Planner::new(&view, &progress);
        let plan = p.plan(&[pr("Mine"), t("C"), pr("NeedsTheirs"), t("A")], &Picks::new());
        assert_eq!(plan.steps, vec![t("A"), t("B"), pr("Mine"), t("C")]);
        assert_eq!(plan.unreachable, vec![pr("NeedsTheirs")]);
        assert_eq!(plan.needs(pr("Mine")), [t("B")]);
    }

    #[test]
    fn repeatable_costs_scale_with_completions() {
        let ds = ds_with(
            vec![json!({"dataName": "E", "researchCost": 100.0, "endGameTech": true}), tech("T", 100.0, &[])],
            vec![json!({"dataName": "R", "researchCost": 10.0, "repeatable": true})],
        );
        let view = ds.overview();
        let (e, t, r) = (id(&ds, model::TECH, "E"), id(&ds, model::TECH, "T"), id(&ds, model::PROJECT, "R"));
        let mut progress = Progress::new();
        progress.set(e, 2);
        progress.set(t, 1);
        progress.set(r, 3);
        let p = Planner::new(&view, &progress);
        assert_eq!(p.cost(e), 300.0);
        assert_eq!(p.cost(t), 100.0);
        assert_eq!(p.cost(r), 40.0);
    }

    #[test]
    fn up_to_and_dependents_lost() {
        let ds = ds_with(
            vec![
                tech("A", 1.0, &[]),
                tech("B", 1.0, &[]),
                json!({"dataName": "C", "researchCost": 1.0, "prereqs": ["A"], "altPrereq0": "B"}),
                tech("D", 1.0, &["C"]),
                tech("E", 1.0, &["A"]),
            ],
            vec![],
        );
        let view = ds.overview();
        let t = |n| id(&ds, model::TECH, n);
        let progress = Progress::new();
        let p = Planner::new(&view, &progress);
        assert_eq!(p.up_to(t("D"), &[], &Picks::new()), vec![t("A"), t("C"), t("D")]);

        // C keeps B as its other option, so only E loses its requirement
        let progress = done(&[t("A"), t("B"), t("C"), t("D"), t("E")]);
        let p = Planner::new(&view, &progress);
        assert_eq!(p.dependents_lost(t("A")), BTreeSet::from([t("E")]));
        let progress = done(&[t("A"), t("C"), t("D"), t("E")]);
        let p = Planner::new(&view, &progress);
        assert_eq!(p.dependents_lost(t("A")), BTreeSet::from([t("C"), t("D"), t("E")]));
        assert!(p.up_to(t("D"), &[], &Picks::new()).is_empty());
    }

    /// A cyclic edge is never followed forever, whether Auto or a pick leads into it.
    #[test]
    fn cycles_terminate() {
        // U needs V or W, V needs U: V can only follow U, so W is the way.
        let ds = ds_with(
            vec![
                json!({"dataName": "U", "researchCost": 1.0, "prereqs": ["V"], "altPrereq0": "W"}),
                tech("V", 1.0, &["U"]),
                tech("W", 50.0, &[]),
            ],
            vec![],
        );
        let view = ds.overview();
        let t = |n| id(&ds, model::TECH, n);
        let progress = Progress::new();
        let p = Planner::new(&view, &progress);
        for goal in ["U", "V"] {
            let plan = p.plan(&[t(goal)], &Picks::new());
            assert_eq!(plan.steps.last(), Some(&t(goal)));
            assert!(plan.steps.contains(&t("W")));
        }
        // the pick would make U need itself, so it can't be used
        let plan = p.plan(&[t("U")], &Picks::from([((t("U"), 0), t("V"))]));
        assert_eq!(plan.steps, [t("W"), t("U")]);
    }

    #[test]
    fn unusable_picks_fall_back_to_the_estimate() {
        let ds = ds_with(
            vec![
                tech("P", 10.0, &[]),
                tech("Q", 5.0, &[]),
                tech("Stuck", 1.0, &["Stuck2"]),
                tech("Stuck2", 1.0, &["Stuck"]),
                json!({"dataName": "G", "researchCost": 1.0, "prereqs": ["P"], "altPrereq0": "Q"}),
                json!({"dataName": "H", "researchCost": 1.0, "prereqs": ["P", "Q"], "altPrereq0": "Stuck"}),
            ],
            vec![],
        );
        let view = ds.overview();
        let t = |n| id(&ds, model::TECH, n);
        let progress = Progress::new();
        let p = Planner::new(&view, &progress);
        // not an option of the group at all, or one that can never be researched
        let plan = p.plan(&[t("G")], &Picks::from([((t("G"), 0), t("H"))]));
        assert_eq!(plan.steps, [t("Q"), t("G")]);
        assert!(!plan.choices[0].picked);
        let plan = p.plan(&[t("H")], &Picks::from([((t("H"), 0), t("Stuck"))]));
        assert_eq!(plan.steps, [t("P"), t("Q"), t("H")]);
    }

    fn keys(ds: &crate::Dataset, ids: &[EntityId]) -> Vec<String> {
        ids.iter().map(|&i| ds.entity(i).key()).collect()
    }

    /// A planner query on the [`planning`] graph with Base completed.
    fn on_planning(points: &[(&str, f64)], speed: f64, f: impl Fn(&crate::Dataset, &Planner<'_, '_>, &dyn Fn(&str) -> EntityId)) {
        let ds = planning::dataset();
        let find = |key: &str| {
            let (template, name) = key.split_once(':').unwrap();
            id(&ds, template, name)
        };
        let view = ds.overview();
        let progress = done(&[find(planning::BASE)]);
        let points = points.iter().map(|&(key, p)| (find(key), p)).collect();
        f(&ds, &Planner::new(&view, &progress).with_investment(speed, points), &find);
    }

    #[test]
    fn auto_compares_what_is_left_to_pay() {
        use planning::{A, B, G};
        on_planning(&[(B, 7500.0)], 1.0, |ds, p, id| {
            let total = |plan: &Plan| plan.steps.iter().map(|&s| p.remaining(s)).sum::<f64>();
            let auto = p.plan(&[id(G)], &Picks::new());
            assert_eq!(keys(ds, &auto.steps), [B, G]);
            assert_eq!(auto.choices[0].options, [(id(A), 5000.0), (id(B), 500.0)]);
            assert_eq!(total(&auto), 1500.0);
            let picked = p.plan(&[id(G)], &Picks::from([((id(G), 0), id(A))]));
            assert_eq!(keys(ds, &picked.steps), [A, G]);
            assert_eq!(total(&picked) - total(&auto), 4500.0);
            // Auto's option and the estimates don't depend on the pick
            assert_eq!((picked.choices[0].auto, &picked.choices[0].options), (id(B), &auto.choices[0].options));
        });
        // the listed option wins a tie
        on_planning(&[(B, 3000.0)], 1.0, |ds, p, id| {
            assert_eq!(keys(ds, &p.plan(&[id(G)], &Picks::new()).steps), [A, G]);
        });
    }

    #[test]
    fn remaining_cost_is_scaled_once_and_never_negative() {
        use planning::NEEDS_X;
        on_planning(&[(NEEDS_X, 200.0)], 2.0, |_, p, id| assert_eq!(p.remaining(id(NEEDS_X)), 300.0));
        on_planning(&[(NEEDS_X, 501.0)], 2.0, |_, p, id| assert_eq!(p.remaining(id(NEEDS_X)), 0.0));
    }

    #[test]
    fn options_share_research_of_earlier_goals() {
        use planning::{C, C_OR_D, D, NEEDS_X, X};
        on_planning(&[], 1.0, |ds, p, id| {
            let plan = p.plan(&[id(NEEDS_X), id(C_OR_D)], &Picks::new());
            assert_eq!(keys(ds, &plan.steps), [X, NEEDS_X, D, C_OR_D]);
            assert_eq!(plan.choices[0].options, [(id(C), 2000.0), (id(D), 500.0)]);
            // marking a step marks the plan's route to it, not the one it would take alone
            let up_to = |goals: &[EntityId]| keys(ds, &p.up_to(id(C_OR_D), goals, &Picks::new()));
            assert_eq!(up_to(&[id(NEEDS_X), id(C_OR_D)]), [X, D, C_OR_D]);
            assert_eq!(up_to(&[id(NEEDS_X)]), [X, D, C_OR_D]);
            assert_eq!(up_to(&[]), [C, C_OR_D]);

            // without the goal, or with it planned later, D would have to pay for X
            let plan = p.plan(&[id(C_OR_D)], &Picks::new());
            assert_eq!(keys(ds, &plan.steps), [C, C_OR_D]);
            assert_eq!(plan.choices[0].options, [(id(C), 2000.0), (id(D), 4500.0)]);
            let plan = p.plan(&[id(C_OR_D), id(NEEDS_X)], &Picks::new());
            assert_eq!(keys(ds, &plan.steps), [C, C_OR_D, X, NEEDS_X]);
        });
    }

    #[test]
    fn a_shared_prerequisite_within_an_option_counts_once() {
        use planning::{JOIN, LEFT, RIGHT, SHARED, SOLO, SOLO_OR_JOIN};
        on_planning(&[], 1.0, |ds, p, id| {
            let plan = p.plan(&[id(SOLO_OR_JOIN)], &Picks::new());
            assert_eq!(plan.choices[0].options, [(id(SOLO), 800.0), (id(JOIN), 600.0)]);
            assert_eq!(keys(ds, &plan.steps), [SHARED, LEFT, RIGHT, JOIN, SOLO_OR_JOIN]);
        });
    }

    fn any(name: &str, cost: f64, first: &str, second: &str) -> Value {
        json!({"dataName": name, "researchCost": cost, "prereqs": [first], "altPrereq0": second})
    }

    #[test]
    fn estimates_follow_nested_picks_and_shared_nested_options() {
        // Top needs N or Big; N needs (Cheap or Dear) and Extra, and Dear needs only Extra.
        let mut n = any("N", 10.0, "Cheap", "Dear");
        n["prereqs"] = json!(["Cheap", "Extra"]);
        let ds = ds_with(
            vec![
                tech("Cheap", 50.0, &[]),
                tech("Extra", 100.0, &[]),
                tech("Dear", 20.0, &["Extra"]),
                n,
                tech("Big", 150.0, &[]),
                any("Top", 1.0, "N", "Big"),
            ],
            vec![],
        );
        let view = ds.overview();
        let t = |n| id(&ds, model::TECH, n);
        let progress = Progress::new();
        let p = Planner::new(&view, &progress);
        // Extra is needed by N anyway, so Dear adds 20: 10 + 100 + 20
        let plan = p.plan(&[t("Top")], &Picks::new());
        assert_eq!(plan.choices[0].options, [(t("N"), 130.0), (t("Big"), 150.0)]);
        assert_eq!(plan.steps, [t("Extra"), t("Dear"), t("N"), t("Top")]);
        // choices are listed from the goal down
        assert_eq!(plan.choices.iter().map(|c| c.node).collect::<Vec<_>>(), [t("Top"), t("N")]);
        // a nested pick makes N dearer than Big: 10 + 100 + 50
        let plan = p.plan(&[t("Top")], &Picks::from([((t("N"), 0), t("Cheap"))]));
        assert_eq!(plan.choices[0].options, [(t("N"), 160.0), (t("Big"), 150.0)]);
        assert_eq!(plan.steps, [t("Big"), t("Top")]);
    }

    /// Chains far longer than the stack is deep, and a ladder whose routes double on every rung.
    #[test]
    fn deep_and_repeatedly_joined_graphs_are_planned() {
        let mut techs = vec![tech("L0", 1.0, &[])];
        for i in 1..10_000 {
            techs.push(tech(&format!("L{i}"), 1.0, &[&format!("L{}", i - 1)]));
        }
        techs.push(tech("J0", 1.0, &[]));
        const RUNGS: usize = 150;
        for i in 1..=RUNGS {
            let below = format!("J{}", i - 1);
            techs.push(tech(&format!("P{i}"), 3.0, &[&below]));
            techs.push(tech(&format!("Q{i}"), 2.0, &[&below]));
            techs.push(any(&format!("J{i}"), 1.0, &format!("P{i}"), &format!("Q{i}")));
        }
        let ds = ds_with(techs, vec![]);
        let view = ds.overview();
        let t = |n: &str| id(&ds, model::TECH, n);
        let progress = Progress::new();
        let p = Planner::new(&view, &progress);
        assert_eq!(p.plan(&[t("L9999")], &Picks::new()).steps.len(), 10_000);
        let plan = p.plan(&[t(&format!("J{RUNGS}"))], &Picks::new());
        assert_eq!(plan.steps.len(), 1 + 2 * RUNGS);
        assert_eq!(plan.choices.len(), RUNGS);
        assert!(plan.choices.iter().all(|c| c.chosen == c.options[1].0));
        // the whole ladder below, once: 3 or 2, then 3 per rung and J0
        let below = 3.0 * (RUNGS - 1) as f64 + 1.0;
        assert_eq!(plan.choices[0].options.iter().map(|o| o.1).collect::<Vec<_>>(), [below + 3.0, below + 2.0]);
    }
}
