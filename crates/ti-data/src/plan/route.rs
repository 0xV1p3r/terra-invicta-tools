//! Which option a plan takes for every open "any of" group ([`Route`]).
//!
//! Goals are settled one after the other. Settling a node selects it with everything it needs
//! for certain (groups with a single usable option), then decides its open groups: the
//! player's picks first, then Auto, which takes the option whose missing research adds the
//! least to what is selected already. An option is priced by settling it on trial, nested
//! groups included, and undoing that; research shared within the option or with the selection
//! is therefore charged once. The result is a local estimate: it doesn't look ahead to groups
//! and goals decided later.

use std::cell::OnceCell;
use std::collections::{HashMap, HashSet};

use super::{Choice, Picks};
use crate::dataset::EntityId;
use crate::graph::ResearchGraph;

/// Groups nested in a trial deeper than this are priced by their options' own cost, which bounds
/// the recursion.
const MAX_DEPTH: usize = 128;
/// Nodes selected on trial per option of a decision; beyond it, nested groups are priced as above.
const TRIAL_BUDGET: usize = 200_000;
/// Costs closer than this are a tie (dividing by the research speed isn't exact).
const TIE: f64 = 1e-6;

/// Index into [`ResearchGraph::nodes`].
type Node = usize;
type Bits = Box<[u64]>;

fn has(bits: &[u64], n: Node) -> bool {
    bits[n / 64] & (1 << (n % 64)) != 0
}

/// A requirement group without a completed option.
struct OpenGroup {
    /// Index into [`ResearchGraph::requirements`].
    index: usize,
    /// Obtainable options, in the group's order.
    options: Vec<Node>,
}

/// What all routes through one campaign's graph share.
pub(crate) struct Router<'a> {
    nodes: &'a [EntityId],
    index: HashMap<EntityId, Node>,
    cost: Vec<f64>,
    /// By node; none for completed research.
    open: Vec<Vec<OpenGroup>>,
    /// Obtainable nodes on prerequisite cycles (none in valid data).
    cyclic: Vec<Node>,
    is_cyclic: Vec<bool>,
    /// By node: what it may need, itself included. `None` if that has cycles.
    reach: Vec<OnceCell<Option<Bits>>>,
}

impl<'a> Router<'a> {
    pub(crate) fn new(graph: &'a ResearchGraph, done: impl Fn(EntityId) -> bool, cost: impl Fn(EntityId) -> f64) -> Self {
        let nodes = graph.nodes();
        let index: HashMap<EntityId, Node> = nodes.iter().enumerate().map(|(i, id)| (*id, i)).collect();
        let open = nodes
            .iter()
            .map(|&id| {
                if done(id) {
                    return Vec::new();
                }
                let groups = graph.requirements(id).iter().enumerate();
                groups
                    .filter(|(_, g)| !g.options.iter().any(|o| done(*o)))
                    .map(|(i, g)| OpenGroup {
                        index: i,
                        options: g.options.iter().filter(|o| graph.is_obtainable(**o)).map(|o| index[o]).collect(),
                    })
                    .collect()
            })
            .collect();
        let cyclic: Vec<Node> = graph.cyclic_nodes().iter().filter(|id| graph.is_obtainable(**id)).map(|id| index[id]).collect();
        let mut is_cyclic = vec![false; nodes.len()];
        for &n in &cyclic {
            is_cyclic[n] = true;
        }
        Self {
            cost: nodes.iter().map(|&id| cost(id)).collect(),
            reach: nodes.iter().map(|_| OnceCell::new()).collect(),
            nodes,
            index,
            open,
            cyclic,
            is_cyclic,
        }
    }

    fn reach(&self, root: Node) -> Option<&Bits> {
        let bits = self.reach[root].get_or_init(|| {
            let mut bits: Bits = vec![0; self.nodes.len().div_ceil(64)].into();
            let mut stack = vec![root];
            while let Some(n) = stack.pop() {
                if self.is_cyclic[n] {
                    return None;
                }
                if !has(&bits, n) {
                    bits[n / 64] |= 1 << (n % 64);
                    stack.extend(self.open[n].iter().flat_map(|g| &g.options));
                }
            }
            Some(bits)
        });
        bits.as_ref()
    }
}

/// The research selected so far, and why.
pub(crate) struct Route<'r, 'a> {
    r: &'r Router<'a>,
    picks: HashMap<(Node, usize), Node>,
    selected: Bits,
    /// Selected nodes and decided groups, oldest first: a trial is undone by truncating them.
    log: Vec<Node>,
    decided: Vec<(Node, usize)>,
    /// Decided groups `(node, position in Router::open)` → option.
    chosen: HashMap<(Node, usize), Node>,
    /// `(option, selection it could share)` → what the option adds. The selection is part of the
    /// key: the same option costs less once something it needs is selected.
    prices: HashMap<(Node, Bits), f64>,
    /// Nodes selected on trial for the current option (see [`TRIAL_BUDGET`]).
    work: usize,
    choices: HashMap<Node, Vec<Choice>>,
}

impl<'r, 'a> Route<'r, 'a> {
    pub(crate) fn new(r: &'r Router<'a>, picks: &Picks) -> Self {
        let mut by_group = HashMap::new();
        for ((id, index), option) in picks {
            let (Some(&n), Some(&option)) = (r.index.get(id), r.index.get(option)) else {
                continue;
            };
            if let Some(g) = r.open[n].iter().position(|g| g.index == *index && g.options.contains(&option)) {
                by_group.insert((n, g), option);
            }
        }
        Self {
            r,
            picks: by_group,
            selected: vec![0; r.nodes.len().div_ceil(64)].into(),
            log: Vec::new(),
            decided: Vec::new(),
            chosen: HashMap::new(),
            prices: HashMap::new(),
            work: 0,
            choices: HashMap::new(),
        }
    }

    /// Select obtainable, not completed `goal` and what it needs.
    pub(crate) fn add_goal(&mut self, goal: EntityId) {
        self.settle(self.r.index[&goal], 0);
    }

    /// The selected options `id` needs directly, one per open group.
    pub(crate) fn needs(&self, id: EntityId) -> Vec<EntityId> {
        let n = self.r.index[&id];
        let mut needs = Vec::new();
        for (g, group) in self.r.open[n].iter().enumerate() {
            let option = self.chosen.get(&(n, g)).or(group.options.first());
            let Some(id) = option.map(|&o| self.r.nodes[o]) else { continue };
            if !needs.contains(&id) {
                needs.push(id);
            }
        }
        needs
    }

    /// The decisions made for `id`, in group order.
    pub(crate) fn take_choices(&mut self, id: EntityId) -> Vec<Choice> {
        let mut choices = self.choices.remove(&self.r.index[&id]).unwrap_or_default();
        choices.sort_by_key(|c| c.group);
        choices
    }

    /// Select `root` and what it needs. `depth` 0 is for real, deeper is on trial.
    fn settle(&mut self, root: Node, depth: usize) {
        // Undecided groups, next one last.
        let (mut picked, mut auto) = (Vec::new(), Vec::new());
        self.select(root, &mut picked, &mut auto);
        while let Some((n, g)) = picked.pop().or_else(|| auto.pop()) {
            let Some(option) = self.decide(n, g, depth) else { continue };
            self.chosen.insert((n, g), option);
            self.decided.push((n, g));
            self.select(option, &mut picked, &mut auto);
        }
    }

    /// Select `root` and everything it needs for certain; the groups left to decide go on top
    /// of `picked` and `auto`.
    fn select(&mut self, root: Node, picked: &mut Vec<(Node, usize)>, auto: &mut Vec<(Node, usize)>) {
        let r = self.r;
        let mut groups = Vec::new();
        let mut stack = vec![root];
        while let Some(n) = stack.pop() {
            if has(&self.selected, n) {
                continue;
            }
            self.selected[n / 64] |= 1 << (n % 64);
            self.log.push(n);
            self.work += 1;
            for (g, group) in r.open[n].iter().enumerate() {
                match group.options[..] {
                    [only] => stack.push(only),
                    _ => groups.push((n, g)),
                }
            }
        }
        for key in groups.into_iter().rev() {
            if self.picks.contains_key(&key) { &mut *picked } else { &mut *auto }.push(key);
        }
    }

    fn decide(&mut self, n: Node, g: usize, depth: usize) -> Option<Node> {
        let r = self.r;
        let group = &r.open[n][g];
        let options: Vec<Node> = group.options.iter().copied().filter(|&o| !r.is_cyclic[n] || self.leads_out(n, g, o)).collect();
        let pick = self.picks.get(&(n, g)).copied().filter(|p| options.contains(p));
        if depth > 0 && pick.is_some() {
            return pick;
        }
        let mut priced: Vec<(Node, f64)> = Vec::with_capacity(options.len());
        let mut best: Option<(Node, f64)> = None;
        for o in options {
            if depth == 0 {
                self.work = 0;
            }
            let price = self.price(o, depth);
            priced.push((o, price));
            // The first of equally cheap options wins.
            if best.is_none_or(|(_, b)| price < b - TIE) {
                best = Some((o, price));
            }
        }
        let auto = best?.0;
        let option = pick.unwrap_or(auto);
        if depth == 0 && priced.len() > 1 {
            self.choices.entry(n).or_default().push(Choice {
                node: r.nodes[n],
                group: group.index,
                chosen: r.nodes[option],
                picked: pick.is_some(),
                auto: r.nodes[auto],
                options: priced.into_iter().map(|(o, price)| (r.nodes[o], price)).collect(),
            });
        }
        Some(option)
    }

    /// What selecting `option` adds to the selection.
    fn price(&mut self, option: Node, depth: usize) -> f64 {
        if has(&self.selected, option) {
            return 0.0;
        }
        if depth >= MAX_DEPTH || self.work >= TRIAL_BUDGET {
            return self.r.cost[option];
        }
        let key = self.r.reach(option).map(|reach| {
            let shared: Bits = reach.iter().zip(&self.selected).map(|(a, b)| a & b).collect();
            (option, shared)
        });
        if let Some(price) = key.as_ref().and_then(|k| self.prices.get(k)) {
            return *price;
        }
        let (log, decided) = (self.log.len(), self.decided.len());
        self.settle(option, depth + 1);
        let price = self.log[log..].iter().map(|&n| self.r.cost[n]).sum();
        for n in self.log.drain(log..) {
            self.selected[n / 64] &= !(1 << (n % 64));
        }
        for key in self.decided.drain(decided..) {
            self.chosen.remove(&key);
        }
        if let Some(key) = key.filter(|_| self.work < TRIAL_BUDGET) {
            self.prices.insert(key, price);
        }
        price
    }

    /// Whether `n`, on a prerequisite cycle, can still be reached with `option` for group `g`
    /// and the decisions so far, i.e. without needing itself. Then so can everything selected.
    fn leads_out(&self, n: Node, g: usize, option: Node) -> bool {
        let r = self.r;
        let mut ok: HashSet<Node> = HashSet::new();
        loop {
            let before = ok.len();
            for &c in &r.cyclic {
                let met = |o: &Node| !r.is_cyclic[*o] || ok.contains(o);
                let reached = r.open[c].iter().enumerate().all(|(i, group)| {
                    if (c, i) == (n, g) {
                        met(&option)
                    } else if let Some(o) = self.chosen.get(&(c, i)) {
                        met(o)
                    } else {
                        group.options.iter().any(met)
                    }
                });
                if reached {
                    ok.insert(c);
                }
            }
            if ok.contains(&n) {
                return true;
            }
            if ok.len() == before {
                return false;
            }
        }
    }
}
