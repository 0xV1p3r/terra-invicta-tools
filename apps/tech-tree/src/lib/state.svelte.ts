// App-wide UI state shared by all components (Svelte 5 runes). Depends on the campaign store
// (the plan page shows the active campaign's scope), which depends on `#lib/scope.svelte.ts`
// rather than on this module, so there is no import cycle.
import {
	api,
	type Direction,
	type EntityKey,
	type EntityRef,
	type FullLayout,
	type Meta,
	type ScopeArgs,
	type TechCategory,
	type TreeFilter
} from '#lib/api.ts';
import { campaign } from '#lib/campaign.svelte.ts';
import { dataChanges, onDataChanged } from '#lib/data.svelte.ts';
import { chosenScope } from '#lib/scope.svelte.ts';

export type { FullLayout };

/** What the tree view shows. Changing it (except for option tweaks) is a history step. */
export type ViewSpec =
	| { kind: 'full'; layout: FullLayout }
	| { kind: 'subtree'; root: EntityKey; direction: Direction; alternatives: boolean }
	/** One tech with its direct requirements and dependents; clicking a card re-roots. */
	| { kind: 'focus'; root: EntityKey };

export type ViewKind = ViewSpec['kind'];

/** What the tree canvas shows: the tree page's view, or the plan page's path. */
export type CanvasView = ViewSpec | { kind: 'path' };

/** Top-level page: the research tree, the research plan, equipment or the solar system map. */
export type Page = 'tree' | 'plan' | 'equipment' | 'map';

/** The plan page's canvas: only the research the plan still needs, or the whole tree. */
export type PlanCanvas = 'path' | 'full';

/** Templates the solar system map shows (navigating to one opens the map). */
const MAP_TEMPLATES = ['TISpaceBodyTemplate:', 'TINavigableTemplate:'];
export const isMapKey = (key: EntityKey) => MAP_TEMPLATES.some((t) => key.startsWith(t));

/**
 * Identity of a canvas view: views with equal keys show the same tree (field order, proxies
 * and option objects don't matter).
 */
export function viewKey(view: CanvasView): string {
	switch (view.kind) {
		case 'full':
			return `full:${view.layout}`;
		case 'subtree':
			return `subtree:${view.direction}:${view.alternatives ? 'alternatives' : 'required'}:${view.root}`;
		case 'focus':
			return `focus:${view.root}`;
		case 'path':
			return 'path';
	}
}

/** Where the app is: the page, the tree page's view, the plan page's canvas and the selection. */
interface Place {
	page: Page;
	view: ViewSpec;
	planCanvas: PlanCanvas;
	selected: EntityKey | null;
}

/** A history step: a place, and whether its selection was a node of the canvas. */
interface HistoryEntry extends Place {
	/** The selection was a node of the tree, so restoring it centers on it again. */
	inTree: boolean;
}

/** Whether two places look the same (the plan canvas only matters on the plan page). */
const samePlace = (a: Place, b: Place) =>
	a.page === b.page &&
	a.selected === b.selected &&
	viewKey(a.view) === viewKey(b.view) &&
	(a.page !== 'plan' || a.planCanvas === b.planCanvas);

const HISTORY_LIMIT = 100;

const PLAN_CANVAS_KEY = 'ti-tech-tree:plan-view';

function loadPlanCanvas(): PlanCanvas {
	try {
		return typeof localStorage !== 'undefined' && localStorage.getItem(PLAN_CANVAS_KEY) === 'full'
			? 'full'
			: 'path';
	} catch {
		return 'path';
	}
}

class AppState {
	/** Loaded once on startup; null until then (or on error, see `error`). */
	private metadata = $state<Meta | null>(null);

	get meta() {
		return this.metadata;
	}

	set meta(meta: Meta | null) {
		if (meta) {
			if (!meta.scenarios.some((scenario) => scenario.name === this.scope.scenario))
				this.scope.scenario = null;
			if (!meta.factions.some((faction) => faction.name === this.scope.faction))
				this.scope.faction = null;
			if (!meta.languages.includes(this.scope.lang)) this.scope.lang = 'en';
		}
		this.metadata = meta;
	}
	error = $state<string | null>(null);

	private metaRequest = 0;

	/**
	 * Load the metadata in `lang`. Only the latest request lands. A failure is shown (`error`)
	 * when there is no metadata yet, or after a data switch (`switched`), and passed on.
	 */
	async loadMeta(lang = this.scope.lang, switched = false) {
		const request = ++this.metaRequest;
		try {
			const meta = await api.getMeta(lang);
			if (request !== this.metaRequest) return;
			this.meta = meta;
			this.error = null;
		} catch (cause) {
			if (request !== this.metaRequest) return;
			if (!this.meta || switched) this.error = String(cause);
			throw cause;
		}
	}

	page = $state<Page>('tree');

	/**
	 * Data scope of the tree and map pages (the scope bar's, remembered): overview by default
	 * (all scenarios, no faction). Its language is the settings' one, used on every page.
	 */
	get scope(): ScopeArgs {
		return chosenScope.current;
	}

	set scope(scope: ScopeArgs) {
		chosenScope.current = scope;
	}

	/** The plan page's canvas (remembered). */
	planCanvas = $state<PlanCanvas>(loadPlanCanvas());

	/** The plan page with a campaign to show. */
	get planning(): boolean {
		return this.page === 'plan' && campaign.scope !== null;
	}

	/** The equipment page shows the active campaign's scope and distances (else the scope bar's). */
	equipmentInCampaign = $state(true);

	/**
	 * The scope the current page shows its data in: the campaign's on the plan page (and on the
	 * equipment page, see `equipmentInCampaign`), else the scope bar's. The language is always the
	 * one from the settings.
	 */
	get dataScope(): ScopeArgs {
		const inCampaign =
			this.page === 'plan' || (this.page === 'equipment' && this.equipmentInCampaign);
		const plan = inCampaign ? campaign.scope : null;
		return plan ? { ...plan, lang: this.scope.lang } : this.scope;
	}

	/** What the tree canvas shows on the current page. */
	get canvasView(): CanvasView {
		if (this.page !== 'plan') return this.view;
		return this.planCanvas === 'path'
			? { kind: 'path' }
			: { kind: 'full', layout: this.fullLayout };
	}

	/** Switch the plan page's canvas (not a history step). */
	setPlanCanvas(view: PlanCanvas) {
		this.planCanvas = view;
		try {
			localStorage.setItem(PLAN_CANVAS_KEY, view);
		} catch {
			// Storage unavailable: the choice lasts for the session.
		}
	}

	/** Full tree filters. */
	showTechs = $state(true);
	showProjects = $state(true);
	categories = $state<TechCategory[]>([]);
	/** Property ids (`PropertyInfo.id`); empty = no property filter. */
	properties = $state<string[]>([]);

	get filtersActive() {
		return (
			!this.showTechs ||
			!this.showProjects ||
			this.categories.length > 0 ||
			this.properties.length > 0
		);
	}

	/** The full-tree filters as sent to the backend. */
	get filter(): TreeFilter {
		return {
			techs: this.showTechs,
			projects: this.showProjects,
			categories: $state.snapshot(this.categories),
			properties: $state.snapshot(this.properties)
		};
	}

	clearFilters() {
		this.showTechs = true;
		this.showProjects = true;
		this.categories = [];
		this.properties = [];
	}

	/** Current view; change it through `go`/`update` so history stays consistent. */
	view = $state<ViewSpec>({ kind: 'full', layout: 'layered' });
	/** Steps before/after the current one (most recent last): view changes and followed entity links. */
	back = $state<HistoryEntry[]>([]);
	forward = $state<HistoryEntry[]>([]);
	/** Remembered so leaving a sub-tree returns to the same full-tree layout. */
	private fullLayout: FullLayout = 'layered';
	private subtreeAlternatives = true;

	get mode(): ViewKind {
		return this.view.kind;
	}

	/** Root of the canvas's sub-tree/focus view, null in the full tree and on the plan page. */
	get root(): EntityKey | null {
		const view = this.canvasView;
		return view.kind === 'subtree' || view.kind === 'focus' ? view.root : null;
	}

	/** Show `next` on the tree page, recording where we came from (page included) in the history. */
	go(next: ViewSpec) {
		this.moveTo({ page: 'tree', view: next });
	}

	showPage(page: Page) {
		this.moveTo({ page });
	}

	/** Change options of the current view without a history step. */
	update(next: ViewSpec) {
		this.setView(next);
	}

	goBack() {
		this.travel('back');
	}

	goForward() {
		this.travel('forward');
	}

	/** Step through the history: the current place goes on the other stack. */
	private travel(direction: 'back' | 'forward') {
		const from = direction;
		const to = direction === 'back' ? 'forward' : 'back';
		const entry = this[from].at(-1);
		if (!entry) return;
		this[to] = [...this[to], this.current()];
		this[from] = this[from].slice(0, -1);
		this.restore(entry);
	}

	private place(): Place {
		return {
			page: this.page,
			view: this.view,
			planCanvas: this.planCanvas,
			selected: this.selected
		};
	}

	private current(): HistoryEntry {
		const selected = this.selected;
		return {
			...this.place(),
			view: $state.snapshot(this.view),
			inTree: selected !== null && this.treeKeys.has(selected)
		};
	}

	/** Start a new history step from the current state. */
	private record() {
		this.back = [...this.back.slice(-HISTORY_LIMIT + 1), this.current()];
		this.forward = [];
	}

	/**
	 * Move to another place (what `target` leaves out stays), recording a history step when it
	 * differs from the current one. Every navigation goes through here, so history steps are
	 * recorded the same way whatever changed.
	 */
	private moveTo(target: Partial<Place>) {
		const here = this.place();
		const next: Place = { ...here, ...target };
		if (samePlace(here, next)) return;
		this.record();
		this.page = next.page;
		if (viewKey(next.view) !== viewKey(here.view)) this.setView(next.view);
		if (next.planCanvas !== here.planCanvas) this.setPlanCanvas(next.planCanvas);
		this.selected = next.selected;
	}

	private setView(next: ViewSpec) {
		if (next.kind === 'full') this.fullLayout = next.layout;
		if (next.kind === 'subtree') this.subtreeAlternatives = next.alternatives;
		this.view = next;
	}

	/**
	 * History navigation: back to the page, select the entity again and center on it (the tree on
	 * the view's root when it wasn't a node).
	 */
	private restore({ page, view, planCanvas, selected, inTree }: HistoryEntry) {
		this.page = page;
		this.setView(view);
		if (page === 'plan' && planCanvas !== this.planCanvas) this.setPlanCanvas(planCanvas);
		this.selected = selected;
		if (selected) this.panelOpen = true;
		this.focus = inTree ? selected : this.root;
		if (selected && isMapKey(selected)) this.mapFocus = selected;
	}

	/** Entity shown in the detail panel. */
	selected = $state<EntityKey | null>(null);
	/** Node the tree view should center on next (e.g. after a search). */
	focus = $state<EntityKey | null>(null);

	/** Body whose system the map shows (its satellites); null = the Sun's. */
	mapSystem = $state<EntityKey | null>(null);
	/** Body or Lagrange point the map should show and center on next. */
	mapFocus = $state<EntityKey | null>(null);

	/**
	 * Keys of the nodes of the canvas's current view (set by the canvas); empty while a view it
	 * has not shown yet loads, so they never describe another view.
	 */
	treeKeys = $state.raw<ReadonlySet<EntityKey>>(new Set());
	/** Detail panel visibility. */
	panelOpen = $state(true);

	/**
	 * Follow an entity reference: show it in the panel; techs/projects are also focused in the
	 * tree, space bodies and Lagrange points on the map. A history step, so Back returns to the
	 * previous entity (selecting on the canvas or the map is not).
	 */
	navigate(ref: Pick<EntityRef, 'key' | 'kind'>) {
		const { key } = ref;
		this.panelOpen = true;
		if (isMapKey(key)) {
			this.moveTo({ page: 'map', selected: key });
			this.mapFocus = key;
			return;
		}
		if (ref.kind !== 'tech' && ref.kind !== 'project') {
			// Shown in the panel only, on whichever page is open.
			this.moveTo({ selected: key });
			return;
		}
		if (this.planning) {
			// The plan page keeps research on its own canvas: the whole tree when it isn't on the path.
			// Without keys (the path is loading, or empty) the canvas decides once it has the path.
			const offPath =
				this.planCanvas === 'path' && this.treeKeys.size > 0 && !this.treeKeys.has(key);
			this.moveTo(offPath ? { selected: key, planCanvas: 'full' } : { selected: key });
		} else {
			// The focus view re-roots on it; a sub-tree without it gives way to the full tree.
			const view: ViewSpec =
				this.view.kind === 'focus'
					? { kind: 'focus', root: key }
					: this.view.kind === 'subtree' && !this.treeKeys.has(key)
						? { kind: 'full', layout: this.fullLayout }
						: this.view;
			this.moveTo({ page: 'tree', view, selected: key });
		}
		this.focus = key;
	}

	openSubtree(root: EntityKey, direction: Direction = 'up') {
		const view: ViewSpec = {
			kind: 'subtree',
			root,
			direction,
			alternatives: this.subtreeAlternatives
		};
		this.moveTo({ page: 'tree', view, selected: root });
		this.focus = root;
	}

	openFocus(root: EntityKey) {
		this.moveTo({ page: 'tree', view: { kind: 'focus', root }, selected: root });
		this.focus = root;
	}

	showFullTree(focus: EntityKey | null = null) {
		this.go({ kind: 'full', layout: this.fullLayout });
		this.focus = focus;
	}

	/** Forget the old data's view, selection, history and filters (on a data switch). */
	resetData() {
		this.page = 'tree';
		this.setView({ kind: 'full', layout: this.fullLayout });
		this.selected = null;
		this.focus = null;
		this.mapSystem = null;
		this.mapFocus = null;
		this.back = [];
		this.forward = [];
		this.treeKeys = new Set();
		this.clearFilters();
	}
}

export const app = new AppState();

onDataChanged(() => app.resetData());

/**
 * Switch the backend to other game data with `change` (false = nothing changed), then reload
 * the metadata and have every store forget the old data (see `DataChanges.switchData`).
 */
export const switchData = (change: () => Promise<unknown>) =>
	dataChanges.switchData(change, () => app.loadMeta(app.scope.lang, true));
