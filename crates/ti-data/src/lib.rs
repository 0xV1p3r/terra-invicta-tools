//! Query library for Terra Invicta game data extracted by `ti-extract`.
//!
//! ```no_run
//! use ti_data::{DataRoot, Scope, Texts, model};
//! let ds = DataRoot::open("data")?.latest()?;
//! let texts = Texts::load(&ds, "en")?;
//! let view = ds.overview(); // or ds.view(Scope::scenario(idx).with_faction(f))
//! let tech = view.find(model::TECH, "AdAstra").unwrap();
//! println!("{} unlocks {} things", view.name(&texts, tech), view.unlocks(tech).len());
//! # Ok::<(), ti_data::Error>(())
//! ```

pub mod dataset;
pub mod discovery;
pub mod effect_text;
pub mod effects;
pub mod equipment;
pub mod error;
pub mod graph;
pub mod manifest;
pub mod model;
pub mod plan;
pub mod refs;
pub mod save;
pub mod scenario;
pub mod search;
pub mod snapshot;
pub mod source;
pub mod space;
pub mod text;
pub mod view;

#[cfg(any(test, feature = "test-support"))]
pub mod test_support;

pub use dataset::{DataRoot, Dataset, Entity, EntityId, Layer, LayerIdx, Reference, Variant, entity_key};
pub use discovery::{Discovery, Evidence};
pub use effect_text::{EffectContext, EffectSegment};
pub use equipment::{EquipmentCategory, EquipmentFilter, EquipmentRow, EquipmentTable, EquipmentUnlock};
pub use error::{Error, Result};
pub use graph::{PrereqGroup, ResearchGraph, Subgraph, Traversal};
pub use plan::{Choice, Picks, Plan, Planner, Progress, Status};
pub use save::{SavePoints, SaveResearch, research_speed};
pub use scenario::{Scenario, ScenarioIdx, ScenarioSet};
pub use search::{Hit, MatchField, SearchIndex};
pub use snapshot::{DiscoveryDelta, Investment, ResearchDiff, ResearchState};
pub use text::{Locale, Texts};
pub use view::{Annotations, Scope, Unlock, UnlockKind, View};
