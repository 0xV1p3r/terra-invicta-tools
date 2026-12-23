//! Updating a campaign from a game save in two steps: a preview says what would change and
//! carries the updated campaign, which the frontend saves once confirmed. Undoing the last
//! update works the same way. Also lists the recent saves of a folder to update from.

use std::collections::BTreeMap;
use std::path::Path;
use std::time::UNIX_EPOCH;

use ti_data::{Investment, ResearchState};
use ti_save::Save;

use crate::campaigns::{game_date, read_save, research_of};
use crate::discovery;
use crate::dto::{
    Campaign, Completion, CompletionChange, DiscoveryChange, DiscoveryEvidence, Invested, PreviewKind, ProgressChange, ResearchItem, ResearchPreview,
    ResearchSnapshot, SaveCandidate, ScopeArgs,
};
use crate::error::{CmdError, CmdResult};
use crate::refs::{self, entity_ref};
use crate::scope;
use crate::state::Backend;

/// Files `recent_saves` reads at most (a save is up to about 80 MB decompressed).
const RECENT_SAVES: usize = 8;

/// The folder of the save at `linked` if it still exists, else the game's save folder, if found
/// (Windows Documents or a Steam Proton prefix).
pub fn save_dir(linked: Option<&str>) -> Option<String> {
    linked
        .and_then(|path| Path::new(path).parent())
        .filter(|dir| dir.is_dir())
        .map(Path::to_path_buf)
        .or_else(ti_extract::find_save_dir)
        .map(|dir| dir.to_string_lossy().into_owned())
}

/// `save` is of the campaign's scenario and faction. That does not make it the same playthrough.
fn check_scope(campaign: &Campaign, save: &Save) -> CmdResult<()> {
    if campaign.scenario == save.scenario && campaign.faction == save.faction {
        return Ok(());
    }
    Err(CmdError::msg(format!(
        "This save is a {} campaign as {}, not the campaign's {} as {}.",
        save.scenario, save.faction, campaign.scenario, campaign.faction
    )))
}

/// `campaign` with its research state replaced by the save at `path`, keeping the present state
/// to undo it, and what that changes. Nothing is saved.
pub fn preview_save(b: &Backend, lang: &str, path: &str, campaign: &Campaign) -> CmdResult<ResearchPreview> {
    let save = read_save(b, Path::new(path))?;
    check_scope(campaign, &save)?;
    let research = research_of(b, lang, path, &save)?;
    let candidate = Campaign {
        completed: research.completed,
        save: research.save,
        previous: Some(ResearchSnapshot {
            completed: campaign.completed.clone(),
            save: campaign.save.clone(),
        }),
        ..campaign.clone()
    };
    preview(b, lang, campaign, candidate, false)
}

/// `campaign` with the research state from before its last update from a save, and what that
/// changes. Nothing is saved.
pub fn preview_undo(b: &Backend, lang: &str, campaign: &Campaign) -> CmdResult<ResearchPreview> {
    let previous = campaign.previous.clone().ok_or_else(|| CmdError::msg("There is no save update to undo."))?;
    let candidate = Campaign {
        completed: previous.completed,
        save: previous.save,
        previous: None,
        ..campaign.clone()
    };
    preview(b, lang, campaign, candidate, true)
}

fn preview(b: &Backend, lang: &str, current: &Campaign, candidate: Campaign, undo: bool) -> CmdResult<ResearchPreview> {
    let args = ScopeArgs {
        scenario: Some(current.scenario.clone()),
        faction: Some(current.faction.clone()),
        lang: lang.into(),
    };
    let view = b.ds.view(scope::resolve(&b.ds, &args)?);
    let texts = b.texts(lang)?;
    let spoilers = b.spoilers(&view)?;
    let item = |key: String| ResearchItem {
        entity: refs::parse_key(&view, &key).ok().map(|id| entity_ref(&view, &texts, id, &spoilers)),
        key,
    };
    let items = |keys: Vec<String>| keys.into_iter().map(item).collect();
    let invested = |i: Investment| Invested {
        points: i.points,
        active: i.active,
    };

    let (from, to) = (research_state(current), research_state(&candidate));
    let imported = imported_counts(current);
    let diff = from.diff(&to);
    let (old, new) = (current.save.as_ref(), candidate.save.as_ref());
    let kind = match (old, new) {
        _ if undo => PreviewKind::Undo,
        (Some(old), Some(new)) if from.matches(&to) && old.path != new.path => PreviewKind::Relink,
        (Some(old), Some(new)) if from.matches(&to) && old.game_date == new.game_date => PreviewKind::Unchanged,
        _ => PreviewKind::Update,
    };
    let tellable = |state: &ResearchState, key: &str| discovery::tellable(&view, &spoilers, key, |id| state.is_open(&refs::key(&view, id)));
    let discovery: Vec<DiscoveryChange> = diff
        .discovery
        .into_iter()
        .filter(|c| tellable(&to, &c.key))
        .map(|c| DiscoveryChange {
            from: if tellable(&from, &c.key) { c.from.into() } else { DiscoveryEvidence::Unknown },
            to: c.to.into(),
            item: item(c.key),
        })
        .filter(|c| c.from != c.to)
        .collect();
    let started = |link: Option<&crate::dto::SaveLink>| link.and_then(|l| l.campaign_started.clone());
    Ok(ResearchPreview {
        kind,
        completions: diff
            .completions
            .into_iter()
            .map(|c| CompletionChange {
                manual: imported.as_ref().is_some_and(|i| i.get(&c.key).copied().unwrap_or(0) != c.from),
                item: item(c.key),
                from: c.from,
                to: c.to,
            })
            .collect(),
        manual_known: imported.is_some(),
        newly_available: items(diff.newly_available),
        no_longer_available: items(diff.no_longer_available),
        discovery,
        adds_discovery: old.is_some() && !from.discovery.is_recorded() && to.discovery.is_recorded(),
        progress: diff
            .investment
            .into_iter()
            .map(|c| ProgressChange {
                item: item(c.key),
                from: c.from.map(invested),
                to: c.to.map(invested),
            })
            .collect(),
        // `YYYY-MM-DD` sorts by date.
        older: old.zip(new).is_some_and(|(old, new)| new.game_date < old.game_date),
        other_playthrough: started(old).zip(started(new)).is_some_and(|(a, b)| a != b),
        candidate,
    })
}

/// Completions of the campaign as last imported (none for a manual campaign): what differs now
/// was edited by hand. `None` if the import did not record them.
fn imported_counts(campaign: &Campaign) -> Option<BTreeMap<String, u32>> {
    match &campaign.save {
        None => Some(BTreeMap::new()),
        Some(link) => link.completed.as_deref().map(counts),
    }
}

fn counts(completed: &[Completion]) -> BTreeMap<String, u32> {
    completed.iter().map(|c| (c.key.clone(), c.count.max(1))).collect()
}

fn research_state(campaign: &Campaign) -> ResearchState {
    let save = campaign.save.as_ref();
    ResearchState {
        completed: counts(&campaign.completed),
        invested: save
            .into_iter()
            .flat_map(|s| &s.progress)
            .map(|p| {
                (
                    p.key.clone(),
                    Investment {
                        points: p.points,
                        active: p.active,
                    },
                )
            })
            .collect(),
        available: save.map(|s| s.available.iter().cloned().collect()),
        discovery: save.map(discovery::of_link).unwrap_or_default(),
        research_speed: ti_data::research_speed(save.map(|s| s.research_speed)),
    }
}

/// The most recently written saves (`.gz`) directly in `dir`, latest first, each read to see
/// whether it can update `campaign`.
pub fn recent_saves(b: &Backend, dir: &Path, campaign: &Campaign) -> CmdResult<Vec<SaveCandidate>> {
    let entries = std::fs::read_dir(dir).map_err(|e| CmdError::msg(format!("Could not read {}: {e}", dir.display())))?;
    let mut files: Vec<_> = entries
        .filter_map(Result::ok)
        .map(|e| e.path())
        .filter(|p| p.extension().is_some_and(|x| x.eq_ignore_ascii_case("gz")))
        .filter_map(|p| std::fs::metadata(&p).ok().filter(|m| m.is_file()).map(|m| (m.modified().ok(), p)))
        .collect();
    files.sort_by(|a, b| b.cmp(a));
    files.truncate(RECENT_SAVES);
    Ok(files
        .into_iter()
        .map(|(modified, path)| {
            let save = read_save(b, &path);
            SaveCandidate {
                file_name: path.file_name().unwrap_or_default().to_string_lossy().into_owned(),
                path: path.to_string_lossy().into_owned(),
                modified: modified.and_then(|t| Some(t.duration_since(UNIX_EPOCH).ok()?.as_secs() as i64)),
                game_date: save.as_ref().ok().map(game_date),
                problem: save.and_then(|s| check_scope(campaign, &s)).err().map(|e| e.to_string()),
            }
        })
        .collect())
}

#[cfg(test)]
mod tests {
    use std::path::PathBuf;
    use std::time::{Duration, SystemTime};

    use serde_json::{Value, json};
    use ti_data::scenario::META;
    use ti_data::{model, test_support::scenario};

    use super::*;
    use crate::campaigns::{CampaignStore, import_save};
    use crate::state::tests::TempDir;

    const A: &str = "TITechTemplate:A";
    const B: &str = "TITechTemplate:B";
    const P: &str = "TIProjectTemplate:P";
    const Q: &str = "TIProjectTemplate:Q";

    /// A temporary folder with a small extracted build, saves and campaigns.
    struct World {
        tmp: TempDir,
        backend: Backend,
    }

    fn write(path: &Path, value: &Value) {
        std::fs::create_dir_all(path.parent().unwrap()).unwrap();
        std::fs::write(path, serde_json::to_vec(value).unwrap()).unwrap();
    }

    impl World {
        fn new(name: &str) -> Self {
            let tmp = TempDir::new(&format!("save-update-{name}"));
            let data = tmp.0.join("data");
            write(
                &data.join("index.json"),
                &json!({"latest": "b", "builds": [{"dir": "b", "buildId": "1", "lastUpdated": 1, "formatVersion": ti_data::manifest::FORMAT_VERSION}]}),
            );
            let build = data.join("b");
            let templates = [
                (META, vec![scenario("S", 1, &[], None), scenario("S2", 2, &[], None)]),
                (
                    model::TECH,
                    vec![
                        json!({"dataName": "A", "researchCost": 100.0}),
                        json!({"dataName": "B", "researchCost": 200.0, "prereqs": ["A"]}),
                    ],
                ),
                (
                    model::PROJECT,
                    vec![
                        json!({"dataName": "P", "researchCost": 10.0, "prereqs": ["A"]}),
                        json!({"dataName": "Q", "researchCost": 10.0, "repeatable": true}),
                        json!({"dataName": "Alien", "researchCost": 10.0, "techCategory": "Xenology"}),
                    ],
                ),
                (model::FACTION, vec![json!({"dataName": "F"}), json!({"dataName": "F2"})]),
            ];
            let names: Vec<&str> = templates.iter().map(|(t, _)| *t).collect();
            write(
                &build.join("manifest.json"),
                &json!({
                    "formatVersion": ti_data::manifest::FORMAT_VERSION,
                    "extractor": {"name": "test", "version": "0"},
                    "extractedAt": "",
                    "game": {"appId": "0", "buildId": "1", "lastUpdated": 1},
                    "layers": [{"id": "base", "kind": "base", "dlc": null, "folder": null, "templates": names}],
                    "languages": ["en"],
                    "hasAssets": false,
                }),
            );
            write(&build.join("schema.json"), &json!({"refFields": []}));
            write(&build.join("locale/en/strings.json"), &json!({}));
            for (template, records) in templates {
                write(&build.join(format!("templates/base/{template}.json")), &Value::Array(records));
            }
            std::fs::create_dir_all(tmp.0.join("saves")).unwrap();
            let backend = Backend::open(data).unwrap();
            Self { tmp, backend }
        }

        fn store(&self) -> CampaignStore {
            CampaignStore::new(Some(self.tmp.0.join("campaigns")))
        }

        fn path(&self, name: &str) -> PathBuf {
            self.tmp.0.join("saves").join(name)
        }

        /// Write a save (uncompressed, which the game supports too); returns its path.
        fn save(&self, name: &str, save: &TestSave) -> String {
            let path = self.path(name);
            write(&path, &save.document());
            path.to_string_lossy().into_owned()
        }

        fn import(&self, path: &str) -> Campaign {
            self.store().save(import_save(&self.backend, "en", path).unwrap()).unwrap()
        }

        fn preview(&self, path: &str, campaign: &Campaign) -> ResearchPreview {
            preview_save(&self.backend, "en", path, campaign).unwrap()
        }
    }

    #[derive(Clone)]
    struct TestSave {
        scenario: &'static str,
        faction: &'static str,
        /// Year, month, day.
        date: (i32, u32, u32),
        started: u32,
        techs: Vec<&'static str>,
        projects: Vec<&'static str>,
        available: Vec<&'static str>,
        /// Pending and missed projects and whether the game shows them; `None`: not in the save.
        discovery: Option<(Vec<&'static str>, Vec<&'static str>, bool)>,
        slot: Option<(&'static str, f64)>,
    }

    /// 2030-02-03: A done, B under way, P unlocked.
    fn first() -> TestSave {
        TestSave {
            scenario: "S",
            faction: "F",
            date: (2030, 2, 3),
            started: 1,
            techs: vec!["A"],
            projects: vec![],
            available: vec!["P"],
            discovery: None,
            slot: Some(("B", 30.5)),
        }
    }

    /// 2030-05-01: B done, P under way, Q done twice and unlocked.
    fn second() -> TestSave {
        TestSave {
            date: (2030, 5, 1),
            techs: vec!["A", "B"],
            projects: vec!["Q", "Q"],
            available: vec!["P", "Q"],
            slot: None,
            ..first()
        }
    }

    impl TestSave {
        fn document(&self) -> Value {
            let state = |value: Value| json!([{"Key": {"value": 1}, "Value": value}]);
            let slots: Vec<Value> = self
                .slot
                .iter()
                .map(|(tech, points)| json!({"techTemplateName": tech, "accumulatedResearch": points}))
                .collect();
            let (year, month, day) = self.date;
            let mut faction = json!({
                "templateName": self.faction,
                "finishedProjectNames": self.projects,
                "availableProjectNames": self.available,
            });
            let mut options = json!({});
            if let Some((pending, missed, shown)) = &self.discovery {
                let triggers = pending.iter().map(|p| json!({"projectTemplateName": p, "monthlyTriggerValue": 5.0}));
                faction["activeProjectTriggers"] = triggers.collect();
                faction["missedProjects"] = json!(missed);
                options["showTriggeredProjects"] = json!(shown);
            }
            json!({"gamestates": {
                "TIPlayerState": state(json!({"isAI": false, "faction": {"value": 1}})),
                "TIFactionState": state(faction),
                "TIGlobalResearchState": state(json!({"finishedTechsNames": self.techs, "techProgress": slots})),
                "TITimeState": state(json!({
                    "currentDateTime": {"year": year, "month": month, "day": day},
                    "scenarioMetaTemplateName": self.scenario,
                })),
                "TIGlobalValuesState": state(json!({
                    "realWorldCampaignStart": {"year": 2026, "month": 1, "day": self.started},
                    "scenarioCustomizations": options,
                })),
            }})
        }
    }

    /// (key, from, to, manual) of the preview's completions.
    fn completions(p: &ResearchPreview) -> Vec<(&str, u32, u32, bool)> {
        p.completions.iter().map(|c| (c.item.key.as_str(), c.from, c.to, c.manual)).collect()
    }

    fn keys(items: &[ResearchItem]) -> Vec<&str> {
        items.iter().map(|i| i.key.as_str()).collect()
    }

    #[test]
    fn import_preview_cancel_apply_restart_undo() {
        let w = World::new("journey");
        let (a, b) = (w.save("a.gz", &first()), w.save("b.gz", &second()));
        let files = [std::fs::read(&a).unwrap(), std::fs::read(&b).unwrap()];
        let imported = w.import(&a);
        let mut planned = imported.clone();
        planned.goals = vec![P.into(), B.into()];
        planned.picks = vec![crate::dto::PlanPick {
            node: B.into(),
            group: 0,
            option: A.into(),
        }];
        let planned = w.store().save(planned).unwrap();
        assert!(planned.updated > imported.updated, "every save is a new revision");

        let p = w.preview(&b, &planned);
        assert_eq!(
            (p.kind, p.older, p.other_playthrough, p.manual_known),
            (PreviewKind::Update, false, false, true)
        );
        assert_eq!(completions(&p), [(Q, 0, 2, false), (B, 0, 1, false)]);
        assert_eq!(p.completions[1].item.entity.as_ref().unwrap().data_name, "B");
        assert_eq!(keys(&p.newly_available), [Q]);
        // B's points went into completing it
        assert!(p.progress.is_empty());

        // cancelling: the preview saved nothing
        assert_eq!(w.store().list().unwrap(), std::slice::from_ref(&planned));

        let updated = w.store().save(p.candidate).unwrap();
        assert_eq!(updated.save.as_ref().unwrap().path, b);
        assert_eq!(
            (&updated.id, &updated.name, &updated.goals, &updated.picks),
            (&planned.id, &planned.name, &planned.goals, &planned.picks)
        );

        // a new store reads the campaign from disk, as after a restart; later edits stay
        let mut reopened = w.store().list().unwrap().remove(0);
        assert_eq!(reopened, updated);
        reopened.name = "Renamed".into();
        reopened.goals.reverse();
        let undo = preview_undo(&w.backend, "en", &reopened).unwrap();
        assert_eq!(undo.kind, PreviewKind::Undo);
        assert_eq!(completions(&undo), [(Q, 2, 0, false), (B, 1, 0, false)]);
        w.store().save(undo.candidate).unwrap();
        let undone = w.store().list().unwrap().remove(0);
        assert_eq!((&undone.completed, &undone.save), (&imported.completed, &imported.save));
        assert_eq!(
            (undone.name.as_str(), undone.goals.as_slice()),
            ("Renamed", &[B.to_string(), P.to_string()][..])
        );
        assert!(undone.previous.is_none() && preview_undo(&w.backend, "en", &undone).is_err());

        // game saves are only read
        assert_eq!([std::fs::read(&a).unwrap(), std::fs::read(&b).unwrap()], files);
    }

    /// [`first`] on `day` of February, with P not unlocked but in the lists given.
    fn waiting(day: u32, pending: &[&'static str], missed: &[&'static str], shown: bool) -> TestSave {
        TestSave {
            date: (2030, 2, day),
            available: vec![],
            discovery: Some((pending.to_vec(), missed.to_vec(), shown)),
            ..first()
        }
    }

    fn discoveries(p: &ResearchPreview) -> Vec<(&str, DiscoveryEvidence, DiscoveryEvidence)> {
        p.discovery.iter().map(|c| (c.item.key.as_str(), c.from, c.to)).collect()
    }

    #[test]
    fn follows_a_project_until_it_is_available_and_back() {
        use DiscoveryEvidence::{Missed, Pending, Unknown};
        let w = World::new("discovery");
        let evidence = |c: &Campaign| {
            let result = crate::plan::CampaignPlan::open(&w.backend, "en", c).unwrap().result();
            (result.discovery.get(P).copied(), result.next.iter().any(|n| n.key == P))
        };
        let mut c = w.import(&w.save("pending.gz", &waiting(3, &["P"], &[], true)));
        c.goals = vec![P.into()];
        let pending = w.store().save(c).unwrap();
        assert_eq!(evidence(&pending), (Some(Pending), false));

        let p = w.preview(&w.save("missed.gz", &waiting(4, &[], &["P"], true)), &pending);
        assert_eq!((discoveries(&p), p.adds_discovery), (vec![(P, Pending, Missed)], false));
        let missed = w.store().save(p.candidate).unwrap();
        assert_eq!(evidence(&missed), (Some(Missed), false));

        // a leftover entry does not hold an unlocked project back
        let unlocked = TestSave {
            available: vec!["P"],
            ..waiting(5, &[], &["P"], true)
        };
        let p = w.preview(&w.save("unlocked.gz", &unlocked), &missed);
        assert_eq!((keys(&p.newly_available), discoveries(&p)), (vec![P], vec![]));
        w.store().save(p.candidate).unwrap();
        let updated = w.store().list().unwrap().remove(0);
        assert_eq!(evidence(&updated), (None, true));

        let undo = preview_undo(&w.backend, "en", &updated).unwrap();
        assert_eq!((keys(&undo.no_longer_available), discoveries(&undo)), (vec![P], vec![(P, Unknown, Missed)]));
        let undone = w.store().save(undo.candidate).unwrap();
        assert_eq!(undone.save, missed.save);
        assert_eq!(evidence(&undone), (Some(Missed), false));
    }

    #[test]
    fn previews_tell_no_more_than_the_game() {
        use DiscoveryEvidence::{Pending, Unknown};
        let w = World::new("discovery-hidden");
        let c = w.import(&w.save("none.gz", &waiting(3, &[], &[], true)));
        // alien research and names the game data lacks stay out
        let p = w.preview(&w.save("all.gz", &waiting(4, &["Alien", "Modded", "P"], &[], true)), &c);
        assert_eq!(discoveries(&p), [(P, Unknown, Pending)]);
        // so does everything if the campaign does not show it, but it is kept
        let p = w.preview(&w.save("hidden.gz", &waiting(4, &["P"], &[], false)), &c);
        assert!(p.discovery.is_empty());
        let link = p.candidate.save.as_ref().unwrap();
        assert_eq!((link.pending.as_deref(), link.shows_discovery), (Some(&[P.to_string()][..]), Some(false)));
    }

    #[test]
    fn evidence_missing_from_older_campaign_files_is_unknown_not_empty() {
        let w = World::new("discovery-old-file");
        let save = w.save("a.gz", &waiting(3, &["P"], &[], true));
        let imported = w.import(&save);
        let file = w.tmp.0.join(format!("campaigns/{}.json", imported.id));
        let mut old: Value = serde_json::from_slice(&std::fs::read(&file).unwrap()).unwrap();
        for field in ["pending", "missed", "showsDiscovery"] {
            old["save"].as_object_mut().unwrap().remove(field).unwrap();
        }
        write(&file, &old);
        let loaded = w.store().list().unwrap().remove(0);
        let link = loaded.save.as_ref().unwrap();
        assert_eq!((&link.pending, &link.missed, link.shows_discovery), (&None, &None, None));

        // the same save again adds what was not recorded, without calling it a change
        let p = w.preview(&save, &loaded);
        assert_eq!((p.kind, p.adds_discovery, p.discovery.len()), (PreviewKind::Update, true, 0));
        let updated = w.store().save(p.candidate).unwrap();
        assert_eq!(w.preview(&save, &updated).kind, PreviewKind::Unchanged);
        let undo = preview_undo(&w.backend, "en", &updated).unwrap();
        assert!(!undo.adds_discovery && undo.discovery.is_empty());
        assert_eq!(undo.candidate.save, loaded.save);
    }

    #[test]
    fn manual_campaigns_link_and_return_to_manual() {
        let w = World::new("manual");
        let b = w.save("b.gz", &second());
        let manual = w
            .store()
            .save(Campaign {
                name: "Mine".into(),
                scenario: "S".into(),
                faction: "F".into(),
                completed: vec![Completion { key: A.into(), count: 1 }, Completion { key: P.into(), count: 1 }],
                ..Campaign::default()
            })
            .unwrap();
        let p = w.preview(&b, &manual);
        // P was marked by hand and the save lacks it; A stays as it is
        assert_eq!(completions(&p), [(P, 1, 0, true), (Q, 0, 2, false), (B, 0, 1, false)]);
        assert_eq!((p.kind, p.newly_available.len()), (PreviewKind::Update, 0));
        let linked = w.store().save(p.candidate).unwrap();
        let undone = preview_undo(&w.backend, "en", &linked).unwrap().candidate;
        assert_eq!((undone.completed, undone.save), (manual.completed, None));
    }

    #[test]
    fn campaign_files_without_the_new_fields_load_update_and_undo() {
        let w = World::new("old-file");
        let (a, b) = (w.save("a.gz", &first()), w.save("b.gz", &second()));
        let imported = w.import(&a);
        let file = w.tmp.0.join(format!("campaigns/{}.json", imported.id));
        let mut old: Value = serde_json::from_slice(&std::fs::read(&file).unwrap()).unwrap();
        assert!(old.get("previous").is_none(), "no snapshot before the first update");
        let link = old["save"].as_object_mut().unwrap();
        link.remove("completed").unwrap();
        link.remove("campaignStarted").unwrap();
        write(&file, &old);

        let loaded = w.store().list().unwrap().remove(0);
        assert_eq!(loaded.completed, imported.completed);
        let p = w.preview(&b, &loaded);
        assert!(!p.manual_known && !p.other_playthrough && p.completions.iter().all(|c| !c.manual));
        w.store().save(p.candidate).unwrap();
        let updated = w.store().list().unwrap().remove(0);
        let undone = w.store().save(preview_undo(&w.backend, "en", &updated).unwrap().candidate).unwrap();
        assert_eq!((undone.completed, undone.save), (loaded.completed, loaded.save));
    }

    #[test]
    fn warns_of_rollbacks_other_playthroughs_and_manual_edits() {
        let w = World::new("warnings");
        let b = w.save("b.gz", &second());
        let mut c = w.import(&b);

        // an older save: allowed, but marked
        let p = w.preview(&w.save("a.gz", &first()), &c);
        assert!(p.older);
        assert_eq!(completions(&p), [(Q, 2, 0, false), (B, 1, 0, false)]);
        assert_eq!(keys(&p.no_longer_available), [Q]);
        assert_eq!(p.progress.len(), 1);

        // the same date, but another course of events
        let diverged = TestSave {
            projects: vec!["P"],
            ..second()
        };
        let p = w.preview(&w.save("diverged.gz", &diverged), &c);
        assert!(!p.older && !p.other_playthrough);
        assert_eq!(completions(&p), [(P, 0, 1, false), (Q, 2, 0, false)]);

        let other = w.preview(&w.save("other.gz", &TestSave { started: 9, ..second() }), &c);
        assert!(other.other_playthrough);

        // manual edits since the import: P marked, Q's count changed; both in the update and the undo
        c.completed.retain(|x| x.key != Q);
        c.completed
            .extend([Completion { key: P.into(), count: 1 }, Completion { key: Q.into(), count: 5 }]);
        assert_eq!(completions(&w.preview(&b, &c)), [(P, 1, 0, true), (Q, 5, 2, true)]);
        c.previous = Some(ResearchSnapshot::default());
        let undo = preview_undo(&w.backend, "en", &c).unwrap();
        assert_eq!(completions(&undo), [(P, 1, 0, true), (Q, 5, 0, true), (A, 1, 0, false), (B, 1, 0, false)]);
    }

    #[test]
    fn identical_research_is_unchanged_or_a_relink() {
        let w = World::new("relink");
        let a = w.save("a.gz", &first());
        w.import(&a);
        // as read back from disk
        let c = w.store().list().unwrap().remove(0);
        assert_eq!(w.preview(&a, &c).kind, PreviewKind::Unchanged);
        let copy = w.preview(&w.save("copy.gz", &first()), &c);
        assert_eq!(copy.kind, PreviewKind::Relink);
        assert!(copy.completions.is_empty() && copy.candidate.save.unwrap().path.ends_with("copy.gz"));
        // the same file saved later without new research still moves the date
        w.save("a.gz", &TestSave { date: (2030, 2, 9), ..first() });
        assert_eq!(w.preview(&a, &c).kind, PreviewKind::Update);
    }

    #[test]
    fn refuses_other_scopes_missing_and_corrupt_saves() {
        let w = World::new("refuse");
        let c = w.import(&w.save("a.gz", &first()));
        let refuse = |path: &str| preview_save(&w.backend, "en", path, &c).unwrap_err().to_string();
        assert!(refuse(&w.save("scenario.gz", &TestSave { scenario: "S2", ..first() })).contains("not the campaign's"));
        assert!(refuse(&w.save("faction.gz", &TestSave { faction: "F2", ..first() })).contains("not the campaign's"));
        assert!(refuse(&w.save("unknown.gz", &TestSave { scenario: "Modded", ..first() })).contains("not in the loaded game data"));
        assert!(refuse(&w.path("gone.gz").to_string_lossy()).contains("moved or deleted"));
        std::fs::write(w.path("corrupt.gz"), [0x1f, 0x8b, 1, 2]).unwrap();
        assert!(refuse(&w.path("corrupt.gz").to_string_lossy()).contains("decompress"));
        assert_eq!(w.store().list().unwrap(), [c]);
    }

    #[test]
    fn a_failed_write_leaves_the_campaign_and_its_undo_point() {
        let w = World::new("failed-write");
        let (a, b) = (w.save("a.gz", &first()), w.save("b.gz", &second()));
        let updated = w.store().save(w.preview(&b, &w.import(&a)).candidate).unwrap();
        // a folder where the temporary file goes: the write fails (even for root)
        std::fs::create_dir(w.tmp.0.join(format!("campaigns/{}.json.tmp", updated.id))).unwrap();
        assert!(w.store().save(w.preview(&a, &updated).candidate).is_err());
        assert_eq!(w.store().list().unwrap(), [updated]);
    }

    #[test]
    fn recent_saves_are_read_latest_first() {
        let w = World::new("recent");
        let c = w.import(&w.save("a.gz", &first()));
        w.save("b.gz", &second());
        w.save("other.gz", &TestSave { faction: "F2", ..second() });
        std::fs::write(w.path("broken.gz"), "{").unwrap();
        std::fs::write(w.path("steam_autocloud.vdf"), "").unwrap();
        std::fs::create_dir(w.path("folder.gz")).unwrap();
        for (i, name) in ["a.gz", "other.gz", "b.gz", "broken.gz"].iter().enumerate() {
            let time = SystemTime::UNIX_EPOCH + Duration::from_secs(1000 + i as u64);
            std::fs::File::options().write(true).open(w.path(name)).unwrap().set_modified(time).unwrap();
        }
        let dir = w.tmp.0.join("saves");
        let saves = recent_saves(&w.backend, &dir, &c).unwrap();
        let listed: Vec<(&str, Option<i64>, Option<&str>, bool)> = saves
            .iter()
            .map(|s| (s.file_name.as_str(), s.modified, s.game_date.as_deref(), s.problem.is_none()))
            .collect();
        assert_eq!(
            listed,
            [
                ("broken.gz", Some(1003), None, false),
                ("b.gz", Some(1002), Some("2030-05-01"), true),
                ("other.gz", Some(1001), Some("2030-05-01"), false),
                ("a.gz", Some(1000), Some("2030-02-03"), true),
            ]
        );
        assert!(recent_saves(&w.backend, &dir.join("gone"), &c).is_err());
        assert_eq!(save_dir(Some(&saves[1].path)).as_deref(), dir.to_str());
        for i in 0..RECENT_SAVES {
            w.save(&format!("more{i}.gz"), &first());
        }
        assert_eq!(recent_saves(&w.backend, &dir, &c).unwrap().len(), RECENT_SAVES);
    }
}
