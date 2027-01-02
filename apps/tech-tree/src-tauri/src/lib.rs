//! Tauri backend: exposes `ti-data` to the Svelte frontend. Command names and
//! payloads are the contract with `src/lib/api.ts` (see `dto.rs`).
//!
//! * `state`    – data loading and switching, settings file, per-language text/search caches
//! * `scope`    – `ScopeArgs` → `ti_data::Scope`
//! * `commands` – command logic (no Tauri runtime needed; tested on real data)
//! * `layout`   – layered graph layout
//! * `wiki`     – wiki section labels and group order
//! * `refs`     – entity keys and `EntityRef`s
//! * `effects`  – effect descriptions
//! * `properties` – filterable tech/project properties (effects, unlocks)
//! * `assets`   – `tiasset://` protocol for images
//! * `campaigns` – saved campaigns and importing game saves
//! * `equipment` – comparison tables of ship parts and hab modules, and planning their research
//! * `save_update` – previewing a campaign's update from a save and its undo, recent saves
//! * `plan`     – a campaign's research plan (`CampaignPlan`)
//! * `extraction` – in-app extraction with `ti-extract`, game detection, deleting builds
//! * `fixtures` – (test only) writes mock JSON for browser-based UI work

mod assets;
mod campaigns;
mod commands;
mod discovery;
mod dto;
mod effects;
mod equipment;
mod error;
mod extraction;
#[cfg(test)]
mod fixtures;
mod layout;
mod plan;
mod properties;
mod refs;
mod save_update;
mod scope;
mod spoilers;
mod state;
mod stats;
mod wiki;

use campaigns::CampaignStore;
use dto::*;
use error::{CmdError, CmdResult};
use extraction::Extractor;
use plan::CampaignPlan;
use state::{AppState, Backend, Locator};
use tauri::ipc::Channel;
use tauri::{Manager, State};

/// Run `f` on the blocking pool so the UI thread stays responsive.
async fn spawn<T: Send + 'static>(f: impl FnOnce() -> CmdResult<T> + Send + 'static) -> CmdResult<T> {
    tauri::async_runtime::spawn_blocking(f)
        .await
        .map_err(|e| CmdError::msg(format!("command failed: {e}")))?
}

/// Run command logic on the current backend (kept for the whole command, even if a reload swaps it).
async fn run_blocking<T: Send + 'static>(state: State<'_, AppState>, f: impl FnOnce(&Backend) -> CmdResult<T> + Send + 'static) -> CmdResult<T> {
    let state = AppState::clone(&state);
    spawn(move || f(&*state.backend()?)).await
}

/// Like `run_blocking`, and starts building the search index of the command's language in the background.
async fn run_in_language<T: Send + 'static>(
    state: State<'_, AppState>,
    lang: String,
    f: impl FnOnce(&Backend) -> CmdResult<T> + Send + 'static,
) -> CmdResult<T> {
    let state = AppState::clone(&state);
    spawn(move || {
        let backend = state.backend()?;
        backend.warm_search(&lang);
        f(&backend)
    })
    .await
}

#[tauri::command]
async fn get_meta(state: State<'_, AppState>, lang: Option<String>) -> CmdResult<Meta> {
    let lang = lang.unwrap_or_else(|| "en".into());
    run_in_language(state, lang.clone(), move |b| commands::get_meta(b, &lang)).await
}

#[tauri::command]
async fn list_builds(state: State<'_, AppState>) -> CmdResult<Vec<BuildInfo>> {
    run_blocking(state, commands::list_builds).await
}

/// Load another build of the data folder (`None` = always the latest) and remember it.
/// Refused while an extraction runs.
#[tauri::command]
async fn set_build(state: State<'_, AppState>, extractor: State<'_, Extractor>, build_id: Option<String>) -> CmdResult<()> {
    let (state, extractor) = (AppState::clone(&state), Extractor::clone(&extractor));
    spawn(move || {
        let ops = extractor.exclusive("switching builds")?;
        state.set_build(&ops, build_id)
    })
    .await
}

/// Load the latest build of another data folder (the one containing `index.json`) and remember it.
/// Refused while an extraction runs.
#[tauri::command]
async fn set_data_dir(state: State<'_, AppState>, extractor: State<'_, Extractor>, path: String) -> CmdResult<()> {
    let (state, extractor) = (AppState::clone(&state), Extractor::clone(&extractor));
    spawn(move || {
        let ops = extractor.exclusive("choosing another data folder")?;
        state.set_data_dir(&ops, path.into())
    })
    .await
}

/// Disk usage of the data root's builds (walks the build folders; call when needed).
#[tauri::command]
async fn get_build_sizes(state: State<'_, AppState>) -> CmdResult<Vec<BuildSize>> {
    let state = AppState::clone(&state);
    spawn(move || extraction::build_sizes(&state)).await
}

/// Delete a build (by directory) of the loaded data root; not the loaded one.
#[tauri::command]
async fn delete_build(app: tauri::AppHandle, dir: String) -> CmdResult<()> {
    spawn(move || extraction::delete_build(&app.state::<AppState>(), &app.state::<Extractor>(), &dir)).await
}

/// The game install at `saved` (chosen earlier), else the detected one; `None` if there is none.
#[tauri::command]
async fn detect_game(saved: Option<String>) -> CmdResult<Option<GameInfo>> {
    spawn(move || Ok(extraction::detect_game(saved.as_deref().map(std::path::Path::new)))).await
}

/// The game install at `path`, or an error saying why it is not one.
#[tauri::command]
async fn inspect_game(path: String) -> CmdResult<GameInfo> {
    spawn(move || extraction::inspect_game(path.as_ref())).await
}

/// Extract the game data, streaming progress to `on_progress`, then load the new build.
#[tauri::command]
async fn extract_game_data(
    state: State<'_, AppState>,
    extractor: State<'_, Extractor>,
    args: ExtractArgs,
    on_progress: Channel<ExtractEvent>,
) -> CmdResult<ExtractResult> {
    // Registered before the blocking work starts, so a cancel right after cannot be lost.
    let running = extractor.start()?;
    let state = AppState::clone(&state);
    spawn(move || {
        let mut send = |event: ExtractEvent| {
            // The window may be gone (reloaded); the extraction finishes anyway.
            let _ = on_progress.send(event);
        };
        running.extract(&state, &args, &mut send)
    })
    .await
}

/// Stop the running extraction (it then fails with "Extraction cancelled.").
#[tauri::command]
fn cancel_extraction(extractor: State<'_, Extractor>) {
    extractor.cancel();
}

/// Progress of the running extraction; `None` when none runs (e.g. to recover after a reload).
#[tauri::command]
fn extraction_status(extractor: State<'_, Extractor>) -> Option<ExtractStatus> {
    extractor.status()
}

#[tauri::command]
async fn get_wiki_index(state: State<'_, AppState>, scope: ScopeArgs, spoilers: Option<bool>) -> CmdResult<Vec<WikiSection>> {
    run_in_language(state, scope.lang.clone(), move |b| commands::get_wiki_index(b, &scope, spoilers)).await
}

#[tauri::command]
async fn get_wiki_entries(
    state: State<'_, AppState>,
    scope: ScopeArgs,
    template: String,
    spoiler: Option<bool>,
    filter: Option<String>,
    offset: Option<usize>,
    limit: Option<usize>,
) -> CmdResult<WikiPage> {
    run_in_language(state, scope.lang.clone(), move |b| {
        commands::get_wiki_entries(b, &scope, &template, spoiler, filter.as_deref().unwrap_or_default(), offset.unwrap_or(0), limit)
    })
    .await
}

#[tauri::command]
async fn get_tree(
    state: State<'_, AppState>,
    scope: ScopeArgs,
    filter: TreeFilter,
    layout: Option<FullLayout>,
    merge_edges: Option<bool>,
) -> CmdResult<TreeGraph> {
    run_in_language(state, scope.lang.clone(), move |b| {
        commands::get_tree(b, &scope, &filter, layout.unwrap_or_default(), merge_edges.unwrap_or(true))
    })
    .await
}

#[tauri::command]
async fn get_subtree(state: State<'_, AppState>, scope: ScopeArgs, args: SubtreeArgs, merge_edges: Option<bool>) -> CmdResult<TreeGraph> {
    run_in_language(state, scope.lang.clone(), move |b| {
        commands::get_subtree(b, &scope, &args, merge_edges.unwrap_or(true))
    })
    .await
}

#[tauri::command]
async fn get_focus(state: State<'_, AppState>, scope: ScopeArgs, root: String) -> CmdResult<TreeGraph> {
    run_in_language(state, scope.lang.clone(), move |b| commands::get_focus(b, &scope, &root)).await
}

#[tauri::command]
async fn get_properties(state: State<'_, AppState>, scope: ScopeArgs, filter: TreeFilter) -> CmdResult<Vec<PropertyInfo>> {
    run_in_language(state, scope.lang.clone(), move |b| commands::get_properties(b, &scope, &filter)).await
}

#[tauri::command]
async fn get_entity(state: State<'_, AppState>, scope: ScopeArgs, key: String) -> CmdResult<EntityDetail> {
    run_in_language(state, scope.lang.clone(), move |b| commands::get_entity(b, &scope, &key)).await
}

#[tauri::command]
async fn search(
    state: State<'_, AppState>,
    scope: ScopeArgs,
    query: String,
    limit: usize,
    all: Option<bool>,
    kinds: Option<Vec<String>>,
) -> CmdResult<Vec<SearchHit>> {
    run_in_language(state, scope.lang.clone(), move |b| {
        commands::search(b, &scope, &query, limit, all.unwrap_or(false), &kinds.unwrap_or_default())
    })
    .await
}

#[tauri::command]
async fn get_solar_system(state: State<'_, AppState>, scope: ScopeArgs) -> CmdResult<SolarSystem> {
    run_in_language(state, scope.lang.clone(), move |b| commands::get_solar_system(b, &scope)).await
}

#[tauri::command]
async fn list_campaigns(store: State<'_, CampaignStore>) -> CmdResult<Vec<Campaign>> {
    store.list()
}

/// Save a campaign (`id: ""` = a new one); returns it with its id and save time.
#[tauri::command]
async fn save_campaign(store: State<'_, CampaignStore>, campaign: Campaign) -> CmdResult<Campaign> {
    store.save(campaign)
}

#[tauri::command]
async fn delete_campaign(store: State<'_, CampaignStore>, id: String) -> CmdResult<()> {
    store.delete(&id)
}

/// Status of every tech and project and the plan for the campaign's goals, in its scenario and faction.
#[tauri::command]
async fn get_plan(state: State<'_, AppState>, lang: String, campaign: Campaign) -> CmdResult<PlanResult> {
    run_in_language(state, lang.clone(), move |b| Ok(CampaignPlan::open(b, &lang, &campaign)?.result())).await
}

/// The plan's path (the research still needed for the goals) laid out as a tree.
#[tauri::command]
async fn get_plan_graph(state: State<'_, AppState>, lang: String, campaign: Campaign, merge_edges: Option<bool>) -> CmdResult<TreeGraph> {
    run_in_language(state, lang.clone(), move |b| {
        Ok(CampaignPlan::open(b, &lang, &campaign)?.graph(merge_edges.unwrap_or(true)))
    })
    .await
}

/// The campaign with `key` marked completed (`with_prereqs`: and everything it still needs).
#[tauri::command]
async fn plan_mark(state: State<'_, AppState>, lang: String, campaign: Campaign, key: String, with_prereqs: bool) -> CmdResult<Campaign> {
    run_blocking(state, move |b| CampaignPlan::open(b, &lang, &campaign)?.mark(&key, with_prereqs)).await
}

/// The campaign with `key` completed `count` times (at least once; research not completed yet
/// must have its requirements completed, and only repeating research counts more than once).
#[tauri::command]
async fn plan_set_count(state: State<'_, AppState>, lang: String, campaign: Campaign, key: String, count: u32) -> CmdResult<Campaign> {
    run_blocking(state, move |b| CampaignPlan::open(b, &lang, &campaign)?.set_count(&key, count)).await
}

/// The campaign with `key` un-marked, and the completed research that loses a requirement through
/// it if that is `confirmed`; otherwise what would be un-marked with it, to confirm.
#[tauri::command]
async fn plan_unmark(state: State<'_, AppState>, lang: String, campaign: Campaign, key: String, confirmed: Vec<String>) -> CmdResult<Unmarked> {
    run_blocking(state, move |b| CampaignPlan::open(b, &lang, &campaign)?.unmark(&key, &confirmed)).await
}

/// The folder to look for saves in: that of the campaign's linked save if it still exists, else
/// the game's save folder, if found.
#[tauri::command]
async fn save_dir(linked: Option<String>) -> CmdResult<Option<String>> {
    spawn(move || Ok(save_update::save_dir(linked.as_deref()))).await
}

/// A new campaign from a game save. Not saved yet.
#[tauri::command]
async fn import_save(state: State<'_, AppState>, lang: String, path: String) -> CmdResult<Campaign> {
    run_blocking(state, move |b| campaigns::import_save(b, &lang, &path)).await
}

/// What updating `campaign` from the save at `path` would change, with the updated campaign.
#[tauri::command]
async fn preview_save(state: State<'_, AppState>, lang: String, path: String, campaign: Campaign) -> CmdResult<ResearchPreview> {
    run_blocking(state, move |b| save_update::preview_save(b, &lang, &path, &campaign)).await
}

/// What undoing `campaign`'s last update from a save would change, with the restored campaign.
#[tauri::command]
async fn preview_undo(state: State<'_, AppState>, lang: String, campaign: Campaign) -> CmdResult<ResearchPreview> {
    run_blocking(state, move |b| save_update::preview_undo(b, &lang, &campaign)).await
}

/// The latest saves in `dir`, each read to see whether it can update `campaign`.
#[tauri::command]
async fn recent_saves(state: State<'_, AppState>, dir: String, campaign: Campaign) -> CmdResult<Vec<SaveCandidate>> {
    run_blocking(state, move |b| save_update::recent_saves(b, std::path::Path::new(&dir), &campaign)).await
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init())
        .setup(|app| {
            let config_path = app.path().app_config_dir().ok().map(|dir| dir.join(state::CONFIG_FILE));
            let default_dir = app.path().app_data_dir().ok().map(|dir| dir.join(state::DATA_SUBDIR));
            let state = AppState::load_in_background(Locator::from_env(config_path, default_dir));
            app.manage(state.extractor());
            app.manage(state);
            let campaigns_dir = app.path().app_data_dir().ok().map(|dir| dir.join(campaigns::CAMPAIGNS_SUBDIR));
            app.manage(CampaignStore::new(campaigns_dir));
            Ok(())
        })
        .register_asynchronous_uri_scheme_protocol(assets::SCHEME, |ctx, request, responder| {
            let state = ctx.app_handle().try_state::<AppState>().map(|s| AppState::clone(&s));
            tauri::async_runtime::spawn_blocking(move || {
                let backend = state.and_then(|s| s.backend().ok());
                let assets_dir = backend.as_ref().and_then(|b| b.assets_dir.as_deref());
                responder.respond(assets::respond(assets_dir, &request));
            });
        })
        .invoke_handler(tauri::generate_handler![
            get_wiki_index,
            get_wiki_entries,
            get_meta,
            list_builds,
            set_build,
            set_data_dir,
            get_build_sizes,
            delete_build,
            detect_game,
            inspect_game,
            extract_game_data,
            cancel_extraction,
            extraction_status,
            get_tree,
            get_subtree,
            get_focus,
            get_properties,
            get_entity,
            search,
            get_solar_system,
            list_campaigns,
            save_campaign,
            delete_campaign,
            get_plan,
            get_plan_graph,
            plan_mark,
            plan_set_count,
            plan_unmark,
            save_dir,
            import_save,
            preview_save,
            preview_undo,
            recent_saves,
            equipment::get_equipment,
            equipment::preview_goals
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
