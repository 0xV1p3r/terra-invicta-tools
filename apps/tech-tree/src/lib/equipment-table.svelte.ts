// The equipment page's state (Svelte 5 runes): the category on screen, each category's filters,
// sort and pins, and the tables loaded for them. Lives outside the page's components, so leaving
// the page (for the plan, say) and coming back finds everything as it was.
import type { EntityKey } from '#lib/api.ts';
import { campaign, message } from '#lib/campaign.svelte.ts';
import { dataRevision, onDataChanged } from '#lib/data.svelte.ts';
import {
	EQUIPMENT_CATEGORIES,
	equipmentApi,
	equipmentContext,
	type EquipmentCategory,
	type EquipmentContext,
	type EquipmentPage,
	type EquipmentQuery,
	type EquipmentRow
} from '#lib/equipment.ts';
import {
	emptyView,
	MAX_PINS,
	MIN_COMPARED,
	pinnedRows,
	pinOf,
	pruneFacets,
	tableQuery,
	type FacetChoice,
	type Pin,
	type TableView
} from '#lib/equipment-view.ts';
import { settings } from '#lib/settings.svelte.ts';
import { app } from '#lib/state.svelte.ts';

/** A table to load. */
export interface TableRequest {
	lang: string;
	context: EquipmentContext;
	category: EquipmentCategory;
	options: Partial<EquipmentQuery>;
	/** Whose table it is: rows of another scope or campaign are never shown in its place. */
	scope: string;
	/** Everything the answer depends on. */
	key: string;
}

/** One table: stays up while a newer one of the same scope loads; late answers are dropped. */
class LoadedTable {
	page = $state.raw<EquipmentPage | null>(null);
	error = $state<string | null>(null);
	loading = $state(false);
	private scope = '';
	private key = '';
	private token = 0;

	/** Null: nothing to show (yet). Does nothing if the table is there, or on its way, already. */
	async load(request: TableRequest | null, loaded?: (page: EquipmentPage) => void) {
		if (!request) return this.clear();
		if (request.key === this.key) return;
		const token = ++this.token;
		if (request.scope !== this.scope) this.page = null;
		this.scope = request.scope;
		this.key = request.key;
		this.loading = true;
		this.error = null;
		try {
			const { lang, context, category, options } = request;
			const page = await equipmentApi.getEquipment(lang, context, category, options);
			if (token !== this.token) return;
			this.page = page;
			loaded?.(page);
		} catch (e) {
			if (token !== this.token) return;
			// Rows from before would pass for current ones.
			this.page = null;
			this.error = message(e);
		} finally {
			if (token === this.token) this.loading = false;
		}
	}

	clear() {
		this.token++;
		this.page = this.error = null;
		this.loading = false;
		this.scope = this.key = '';
	}
}

const emptyViews = () =>
	Object.fromEntries(EQUIPMENT_CATEGORIES.map((c) => [c, emptyView()])) as Record<
		EquipmentCategory,
		TableView
	>;

class EquipmentState {
	private shown = $state<EquipmentCategory>('drive');
	private views = $state(emptyViews());
	private compare = $state(false);
	onlyDifferences = $state(false);
	/** Where each table was scrolled to. */
	readonly scroll = new Map<EquipmentCategory, { top: number; left: number }>();

	/** The rows matching the filters. */
	readonly table = new LoadedTable();
	/** The pinned items, whatever the filters. */
	readonly pinned = new LoadedTable();

	get category(): EquipmentCategory {
		return this.shown;
	}

	set category(category: EquipmentCategory) {
		if (category === this.shown) return;
		this.shown = category;
		this.compare = false;
	}

	/** The category's filters, sort and pins. */
	get view(): TableView {
		return this.views[this.shown];
	}

	/** How many items of a category are pinned. */
	pinCount(category: EquipmentCategory): number {
		return this.views[category].pins.length;
	}

	/** The pins are shown side by side instead of the table. */
	get comparing(): boolean {
		return this.compare;
	}

	set comparing(on: boolean) {
		this.compare = on && this.view.pins.length >= MIN_COMPARED;
	}

	/** Distances are shown for the active campaign (see `app.equipmentInCampaign`). */
	get inCampaign(): boolean {
		return app.equipmentInCampaign && campaign.active !== null;
	}

	/** The chosen campaign is not loaded yet: too early to show the tables without one. */
	private get pending(): boolean {
		return app.equipmentInCampaign && campaign.activeId !== null && campaign.list === null;
	}

	/** The table to show now. */
	get request(): TableRequest | null {
		return this.requestOf(tableQuery(this.view, this.inCampaign));
	}

	get pinnedRequest(): TableRequest | null {
		const { pins, thrusters } = this.view;
		return pins.length ? this.requestOf({ keys: pins.map((p) => p.key), thrusters }) : null;
	}

	private requestOf(query: Partial<EquipmentQuery>): TableRequest | null {
		if (this.pending) return null;
		const { lang, scenario, faction } = app.dataScope;
		const active = this.inCampaign ? campaign.active : null;
		const spoilers = settings.wikiSpoilers;
		const options = { ...query, spoilers };
		const scope = JSON.stringify([
			this.category,
			active?.id ?? null,
			scenario,
			faction,
			lang,
			spoilers,
			dataRevision.current
		]);
		return {
			lang,
			context: equipmentContext(active && $state.snapshot(active), { scenario, faction }),
			category: this.category,
			options,
			scope,
			key: JSON.stringify([scope, options, active && campaign.planInput])
		};
	}

	loadTable(request: TableRequest | null) {
		const view = this.view;
		return this.table.load(request, (page) => {
			const pruned = pruneFacets(view.facets, page);
			if (JSON.stringify(pruned) !== JSON.stringify(view.facets)) view.facets = pruned;
		});
	}

	loadPinned(request: TableRequest | null) {
		return this.pinned.load(request);
	}

	/** Load again after an error. */
	retry() {
		for (const [table, request] of [
			[this.table, this.request],
			[this.pinned, this.pinnedRequest]
		] as const) {
			if (!table.error) continue;
			table.clear();
			void (table === this.table ? this.loadTable(request) : this.loadPinned(request));
		}
	}

	toggleFacet(facet: string, choice: FacetChoice) {
		const choices = this.view.facets[facet] ?? [];
		const without = choices.filter((c) => c.value !== choice.value);
		this.view.facets[facet] =
			without.length < choices.length
				? without
				: [...choices, { value: choice.value, label: choice.label }];
	}

	/** Every item again. The sort, columns and pins stay. */
	resetFilters() {
		this.view.text = '';
		this.view.facets = {};
	}

	isPinned(key: EntityKey): boolean {
		return this.view.pins.some((p) => p.key === key);
	}

	get full(): boolean {
		return this.view.pins.length >= MAX_PINS;
	}

	pin(row: EquipmentRow) {
		if (!this.full && !this.isPinned(row.entity.key))
			this.view.pins = [...this.view.pins, pinOf(row)];
	}

	unpin(key: EntityKey) {
		this.view.pins = this.view.pins.filter((p) => p.key !== key);
		if (this.view.pins.length < MIN_COMPARED) this.compare = false;
	}

	clearPins() {
		this.view.pins = [];
		this.compare = false;
	}

	/** The pins with their rows; `gone` once it is known that the scope doesn't have one. */
	get compared(): { pin: Pin; row: EquipmentRow | undefined; gone: boolean }[] {
		const { page, loading } = this.pinned;
		const rows = pinnedRows(this.view.pins, page);
		return this.view.pins.map((pin, i) => ({
			pin,
			row: rows[i],
			gone: !rows[i] && page !== null && !loading
		}));
	}

	/** Forget everything about the old data. */
	reset() {
		this.views = emptyViews();
		this.compare = false;
		this.scroll.clear();
		this.table.clear();
		this.pinned.clear();
	}
}

export const equipment = new EquipmentState();

onDataChanged(() => equipment.reset());
