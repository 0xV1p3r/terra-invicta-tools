//! What may be told about projects a campaign's save has not unlocked. A save records more than
//! the game shows the player, so every view gets the evidence through here: the plan
//! (`PlanResult::discovery`) and the preview of an update (`ResearchPreview::discovery`). What may
//! not be told reads as unknown.

use std::collections::HashSet;

use ti_data::discovery::hidden_in_game;
use ti_data::{Discovery, EntityId, Evidence, View};

use crate::dto::{DiscoveryEvidence, SaveLink};
use crate::refs;

impl From<Evidence> for DiscoveryEvidence {
    fn from(evidence: Evidence) -> Self {
        match evidence {
            Evidence::Pending => Self::Pending,
            Evidence::Missed => Self::Missed,
            Evidence::Unknown => Self::Unknown,
        }
    }
}

/// What the save of `link` recorded. Whether the campaign shows it to the player is part of it
/// ([`Discovery::evidence`]).
pub fn of_link(link: &SaveLink) -> Discovery {
    let set = |keys: &Option<Vec<String>>| keys.as_ref().map(|k| k.iter().cloned().collect());
    Discovery {
        pending: set(&link.pending),
        missed: set(&link.missed),
        shown: link.shows_discovery,
    }
}

/// Whether the evidence on project `key` may be told: it is known research of the scope, no
/// spoiler, and nothing the game may be hiding (`open`: unlocked or completed).
pub fn tellable(view: &View<'_>, spoilers: &HashSet<EntityId>, key: &str, open: impl Fn(EntityId) -> bool) -> bool {
    refs::parse_key(view, key).is_ok_and(|id| !spoilers.contains(&id) && !hidden_in_game(view, id, open))
}
