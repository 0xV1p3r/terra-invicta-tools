//! A campaign's research state at one point, normalized by stable entity key, and the
//! difference between two of them. Nothing here needs a dataset, so observations made with
//! different builds (or of mods the game data lacks) still compare.

use std::collections::{BTreeMap, BTreeSet};

/// Points put into research that is not finished.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Investment {
    pub points: f64,
    /// Being researched, not paused.
    pub active: bool,
}

/// What was researched at one point. Goals, picks and dates are not part of it.
#[derive(Debug, Clone, PartialEq)]
pub struct ResearchState {
    /// Completed research → times completed (at least 1).
    pub completed: BTreeMap<String, u32>,
    pub invested: BTreeMap<String, Investment>,
    /// Projects unlocked for the faction; `None` when not known (a manual campaign), which
    /// differs from a save that has none.
    pub available: Option<BTreeSet<String>>,
    /// Campaign research speed.
    pub research_speed: f64,
}

/// Research completed a different number of times (0 = not completed).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct CompletionDelta {
    pub key: String,
    pub from: u32,
    pub to: u32,
}

/// Research whose points, or whether it is being researched, changed (`None` = nothing put in).
#[derive(Debug, Clone, PartialEq)]
pub struct InvestmentDelta {
    pub key: String,
    pub from: Option<Investment>,
    pub to: Option<Investment>,
}

/// What changed from one [`ResearchState`] to another; every list is in key order.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct ResearchDiff {
    pub completions: Vec<CompletionDelta>,
    /// Without research whose points went into a completion gained.
    pub investment: Vec<InvestmentDelta>,
    /// Projects unlocked since; empty unless both states know the unlocked projects.
    pub newly_available: Vec<String>,
    /// Projects no longer unlocked, other than by completing them; empty unless both states know.
    pub no_longer_available: Vec<String>,
    /// Research speed before and after, if it changed.
    pub research_speed: Option<(f64, f64)>,
}

/// Equal up to the last digits, which a state read back from JSON may lose.
fn same(a: f64, b: f64) -> bool {
    (a - b).abs() <= 1e-9 * a.abs().max(b.abs()).max(1.0)
}

impl ResearchState {
    /// What changed from this state to `to`.
    pub fn diff(&self, to: &Self) -> ResearchDiff {
        let count = |state: &Self, key: &str| state.completed.get(key).copied().unwrap_or(0);
        let gained = |key: &str| count(to, key) > count(self, key);

        let completions = union(self.completed.keys(), to.completed.keys())
            .map(|key| CompletionDelta {
                key: key.clone(),
                from: count(self, key),
                to: count(to, key),
            })
            .filter(|c| c.from != c.to)
            .collect();
        let investment = union(self.invested.keys(), to.invested.keys())
            .map(|key| InvestmentDelta {
                key: key.clone(),
                from: self.invested.get(key).copied(),
                to: to.invested.get(key).copied(),
            })
            .filter(|c| match (c.from, c.to) {
                (Some(a), Some(b)) => a.active != b.active || !same(a.points, b.points),
                (_, None) => !gained(&c.key),
                (None, Some(_)) => true,
            })
            .collect();
        let (newly_available, no_longer_available) = match (&self.available, &to.available) {
            (Some(a), Some(b)) => (
                b.difference(a).cloned().collect(),
                a.difference(b).filter(|key| !gained(key)).cloned().collect(),
            ),
            _ => Default::default(),
        };
        ResearchDiff {
            completions,
            investment,
            newly_available,
            no_longer_available,
            research_speed: (!same(self.research_speed, to.research_speed)).then_some((self.research_speed, to.research_speed)),
        }
    }

    /// The two states say the same, including whether the unlocked projects are known.
    pub fn matches(&self, other: &Self) -> bool {
        self.available.is_some() == other.available.is_some() && self.diff(other) == ResearchDiff::default()
    }
}

fn union<'a>(a: impl Iterator<Item = &'a String>, b: impl Iterator<Item = &'a String>) -> impl Iterator<Item = &'a String> {
    a.chain(b).collect::<BTreeSet<_>>().into_iter()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn state(completed: &[(&str, u32)], invested: &[(&str, f64, bool)], available: Option<&[&str]>) -> ResearchState {
        ResearchState {
            completed: completed.iter().map(|&(k, n)| (k.into(), n)).collect(),
            invested: invested.iter().map(|&(k, points, active)| (k.into(), Investment { points, active })).collect(),
            available: available.map(|a| a.iter().map(|k| k.to_string()).collect()),
            research_speed: 1.0,
        }
    }

    #[test]
    fn compares_by_key_and_count() {
        let a = state(
            &[("A", 1), ("L", 1), ("R", 2)],
            &[("B", 10.0, true), ("P", 5.0, true), ("X", 3.0, true)],
            Some(&["B", "O", "R"]),
        );
        let b = ResearchState {
            research_speed: 2.0,
            ..state(&[("A", 1), ("B", 1), ("R", 3)], &[("N", 1.0, true), ("P", 5.0, false)], Some(&["N", "R"]))
        };
        let d = a.diff(&b);
        let counts: Vec<(&str, u32, u32)> = d.completions.iter().map(|c| (c.key.as_str(), c.from, c.to)).collect();
        assert_eq!(counts, [("B", 0, 1), ("L", 1, 0), ("R", 2, 3)]);
        // B's points went into completing it; P was paused; X lost its points
        let invested: Vec<&str> = d.investment.iter().map(|c| c.key.as_str()).collect();
        assert_eq!(invested, ["N", "P", "X"]);
        assert_eq!(d.newly_available, ["N"]);
        assert_eq!(d.no_longer_available, ["O"]);
        assert_eq!(d.research_speed, Some((1.0, 2.0)));
        assert!(!a.matches(&b));
    }

    #[test]
    fn unknown_unlocks_differ_from_none() {
        let manual = state(&[("A", 1)], &[], None);
        let save = state(&[("A", 1)], &[], Some(&["P"]));
        assert_eq!(manual.diff(&save), ResearchDiff::default());
        assert!(!manual.matches(&save));
        assert!(manual.matches(&manual.clone()));
    }

    #[test]
    fn rounding_is_no_change() {
        let a = state(&[], &[("A", 0.1 + 0.2, true)], None);
        assert!(a.matches(&state(&[], &[("A", 0.3, true)], None)));
        assert!(!a.matches(&state(&[], &[("A", 0.31, true)], None)));
    }
}
