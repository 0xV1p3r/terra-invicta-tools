// How the equipment page shows the backend's tables: names, units, best values, which columns
// matter, and what a view's filters mean with and without a campaign. Plain TypeScript.
import type { EntityKey, EntityRef, PlanChange } from '#lib/api.ts';
import {
	cellValue,
	EQUIPMENT_CATEGORIES,
	type EquipmentCategory,
	type EquipmentCell,
	type EquipmentColumn,
	type EquipmentPage,
	type EquipmentQuery,
	type EquipmentRow,
	type EquipmentUnit,
	type EquipmentUnlock,
	type UnavailableReason
} from '#lib/equipment.ts';
import { formatCost } from '#lib/format.ts';

export const CATEGORY_LABELS: Record<EquipmentCategory, string> = {
	drive: 'Drives',
	powerPlant: 'Power plants',
	radiator: 'Radiators',
	battery: 'Batteries',
	armor: 'Armor',
	laser: 'Lasers',
	magneticGun: 'Magnetic guns',
	gun: 'Guns',
	missile: 'Missiles',
	particleWeapon: 'Particle weapons',
	plasmaWeapon: 'Plasma weapons',
	habModule: 'Hab modules'
};

const WEAPONS: readonly EquipmentCategory[] = [
	'laser',
	'magneticGun',
	'gun',
	'missile',
	'particleWeapon',
	'plasmaWeapon'
];

export const CATEGORY_GROUPS: { label: string; categories: EquipmentCategory[] }[] = [
	{
		label: 'Ship systems',
		categories: EQUIPMENT_CATEGORIES.filter((c) => !WEAPONS.includes(c) && c !== 'habModule')
	},
	{ label: 'Weapons', categories: [...WEAPONS] },
	{ label: 'Habs', categories: ['habModule'] }
];

// ---- pins ----

export const MIN_COMPARED = 2;
export const MAX_PINS = 4;

/** An item to compare. Its name is kept to say what is gone from another scope. */
export interface Pin {
	key: EntityKey;
	name: string;
	spoiler: boolean;
}

export const pinOf = (row: EquipmentRow): Pin => ({
	key: row.entity.key,
	name: row.name,
	spoiler: row.entity.spoiler
});

/** The pins' rows, in the order they were pinned (undefined: not in the page). */
export const pinnedRows = (pins: readonly Pin[], page: EquipmentPage | null) =>
	pins.map((pin) =>
		page?.rows.find(
			(r) => r.entity.key === pin.key || r.variants.some((variant) => variant.key === pin.key)
		)
	);

// ---- filters ----

export interface FacetChoice {
	value: string;
	/** Kept, so a choice without any row left can still be named. */
	label: string;
}

/** What one category's table shows. */
export interface TableView {
	text: string;
	facets: Record<string, FacetChoice[]>;
	thrusters: number | null;
	sort: string | null;
	descending: boolean;
	/** Column keys to show; null = `usefulColumns`. */
	columns: string[] | null;
	pins: Pin[];
}

export const emptyView = (): TableView => ({
	text: '',
	facets: {},
	thrusters: null,
	sort: null,
	descending: false,
	columns: null,
	pins: []
});

/** Where research stands: only one of them applies, as `research` covers what `unlock` says. */
const STATUS_FACETS = { campaign: 'research', sandbox: 'unlock' };

/** Facets on offer: a campaign's research status replaces the plain unlock. */
export const usableFacet = (key: string, inCampaign: boolean) =>
	key !== (inCampaign ? STATUS_FACETS.sandbox : STATUS_FACETS.campaign);

const CAMPAIGN_SORTS = ['researchCost', 'researchSteps'];

/** The view's sort, unless it needs a campaign that isn't there. */
export const usableSort = (sort: string | null, inCampaign: boolean) =>
	!inCampaign && sort && CAMPAIGN_SORTS.includes(sort) ? null : sort;

export function tableQuery(view: TableView, inCampaign: boolean) {
	const facets: EquipmentQuery['facets'] = {};
	for (const [key, choices] of Object.entries(view.facets))
		if (choices.length && usableFacet(key, inCampaign)) facets[key] = choices.map((c) => c.value);
	return {
		text: view.text.trim(),
		facets,
		thrusters: view.thrusters,
		sort: usableSort(view.sort, inCampaign),
		descending: view.descending
	} satisfies Partial<EquipmentQuery>;
}

export const isFiltered = (view: TableView, inCampaign: boolean) => {
	const { text, facets } = tableQuery(view, inCampaign);
	return text !== '' || Object.keys(facets).length > 0;
};

/**
 * `facets` without choices the scope doesn't have (options cover every visible item, whatever the
 * filters), which could not be seen or undone. A status without items is normal, so it stays.
 */
export function pruneFacets(facets: TableView['facets'], page: EquipmentPage): TableView['facets'] {
	const status = Object.values(STATUS_FACETS);
	return Object.fromEntries(
		Object.entries(facets).map(([key, choices]) => {
			if (status.includes(key)) return [key, choices];
			const options = page.facets.find((f) => f.key === key)?.options ?? [];
			return [key, choices.filter((c) => options.some((o) => o.value === c.value))];
		})
	);
}

/** The sort after activating a column's header: best first, then reversed, then the game's order. */
export function nextSort(
	view: Pick<TableView, 'sort' | 'descending'>,
	key: string,
	descendingFirst: boolean
): Pick<TableView, 'sort' | 'descending'> {
	if (view.sort !== key) return { sort: key, descending: descendingFirst };
	if (view.descending === descendingFirst) return { sort: key, descending: !descendingFirst };
	return { sort: null, descending: false };
}

// ---- values ----

/** Units shown in another scale, the same for a whole column so that its numbers compare. */
const SCALES: Partial<Record<EquipmentUnit, { factor: number; symbol: string }>> = {
	newton: { factor: 1e-3, symbol: 'kN' },
	radian: { factor: 1e6, symbol: 'µrad' },
	fraction: { factor: 100, symbol: '%' }
};

export const unitSymbol = (column: EquipmentColumn) => SCALES[column.unit]?.symbol ?? column.symbol;

const whole = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 });
const precise = new Intl.NumberFormat('en-US', { maximumSignificantDigits: 4 });

/** A raw value in `unitSymbol`'s unit, which the column names. */
export function formatValue(value: number, unit: EquipmentUnit): string {
	const scaled = value * (SCALES[unit]?.factor ?? 1);
	const size = Math.abs(scaled);
	const text =
		size >= 1000
			? whole.format(scaled)
			: size > 0 && size < 1e-6
				? scaled.toExponential(2)
				: precise.format(scaled);
	return text.replaceAll('-', '−');
}

const RESISTANCE =
	'Share of this damage taken off, from the multiplier in the game files (0.75 reads as 25%). 0% means none is listed. Not checked against the game’s own armor tooltip.';

/** What a value rests on where the backend's note leaves room for a wrong reading. */
const BASIS: Partial<Record<EquipmentCategory, Record<string, string>>> = {
	drive: {
		requiredPower:
			'For all thrusters, worked out by the app from thrust, exhaust velocity and efficiency. Chemical, pulse and nuclear salt water drives count as 0: they are taken to power themselves, which was not checked in the running game.'
	},
	missile: {
		damage:
			'A reference, not the damage of a hit: warhead plus impact energy at full delta-v against a target at rest, with only part of the impact energy for explosive warheads and none for nuclear and antimatter ones. Real impact speeds vary. The wiki lists the warhead alone.'
	},
	armor: {
		xRayHalving: 'Armor points that halve this damage. Fewer is better.',
		baryonicHalving: 'Armor points that halve this damage. Fewer is better.',
		chippingResistance: RESISTANCE,
		kineticResistance: RESISTANCE,
		laserResistance: RESISTANCE
	}
};

const isMissileDamage = (category: EquipmentCategory, column: EquipmentColumn) =>
	category === 'missile' && column.key === 'damage';

/** The column's name. Missile damage says that it isn't the wiki's, which leaves the impact out. */
export const columnLabel = (category: EquipmentCategory, column: EquipmentColumn) =>
	isMissileDamage(category, column) ? 'Damage at full delta-v' : column.label;

/** What a column's values are based on, where its label could mislead. */
export const columnBasis = (category: EquipmentCategory, column: EquipmentColumn) =>
	BASIS[category]?.[column.key] ?? column.note;

export const GAP_LABELS = { missing: 'Unknown', notApplicable: 'n/a' } as const;

export const formatCell = (cell: EquipmentCell, unit: EquipmentUnit) =>
	typeof cell === 'number' ? formatValue(cell, unit) : GAP_LABELS[cell];

/**
 * Which cells of a stat are ahead of the others, all else equal: for one stat only, never a
 * verdict on the item. None if the stat is a trade-off.
 */
export function bestCells(
	category: EquipmentCategory,
	column: EquipmentColumn,
	cells: readonly EquipmentCell[]
): boolean[] {
	const known = cells.map(cellValue).filter((v) => v !== null);
	// A reference with another basis per warhead is no contest either.
	const contest = column.better !== 'neutral' && !isMissileDamage(category, column);
	if (!contest || new Set(known).size < 2) return cells.map(() => false);
	const best = column.better === 'higher' ? Math.max(...known) : Math.min(...known);
	return cells.map((c) => c === best);
}

export const differs = (values: readonly unknown[]) => new Set(values).size > 1;

/** The cell says something about the item: hab modules have most stats at "no effect". */
const telling = (column: EquipmentColumn, cell: EquipmentCell) =>
	cell !== 'notApplicable' && cell !== (column.key === 'constructionTime' ? 1 : 0);

export const tellsAnything = (column: EquipmentColumn, cells: readonly EquipmentCell[]) =>
	cells.some((cell) => telling(column, cell));

/** Tables up to this wide show every column. */
const MANY_COLUMNS = 16;
/** Share of the rows a column of a wider table must say something about. */
const USEFUL_SHARE = 0.25;

/** The columns to show unless the player picks some: in wide tables, those many rows use. */
export function usefulColumns(page: EquipmentPage, sort: string | null): string[] {
	const { columns, rows } = page;
	if (columns.length <= MANY_COLUMNS) return columns.map((c) => c.key);
	return columns
		.filter(
			(column, i) =>
				column.key === sort ||
				rows.filter((r) => telling(column, r.cells[i])).length > rows.length * USEFUL_SHARE
		)
		.map((c) => c.key);
}

/** A row's values of a facet, for display. */
export const facetText = (row: EquipmentRow, facet: string) =>
	row.facets
		.filter((f) => f.facet === facet)
		.map((f) => f.label)
		.join(', ');

// ---- research ----

const UNAVAILABLE: Record<UnavailableReason, { label: string; hint: string }> = {
	otherFaction: {
		label: 'Other factions only',
		hint: 'Its project belongs to other factions.'
	},
	otherSide: {
		label: 'Not for this faction',
		hint: 'Humans and aliens cannot build each other’s equipment.'
	},
	notResearchable: {
		label: 'Not researchable',
		hint: 'The game hands its project out instead of having it researched.'
	},
	unobtainable: {
		label: 'Out of reach',
		hint: 'Something its project requires can never be completed in this scenario and faction.'
	}
};

/** How an item is unlocked, in a few words and in a sentence. */
export function unlockText(unlock: EquipmentUnlock): { label: string; hint: string } {
	switch (unlock.kind) {
		case 'starting':
			return { label: 'No research needed', hint: 'It can be built from the start.' };
		case 'route':
			return {
				label: unlock.project.name,
				hint: unlock.alternatives
					? 'This project unlocks it. There is more than one way to get there.'
					: 'This project unlocks it.'
			};
		case 'unavailable':
			return UNAVAILABLE[unlock.reason];
		case 'notBuildable':
			return { label: 'Not buildable', hint: 'Nobody can build it.' };
		case 'unknown':
			return {
				label: 'Unlock unknown',
				hint: 'The game data doesn’t say clearly what unlocks it, so its research can’t be planned here. Its wiki page shows what is known.'
			};
		case 'concealed':
			return {
				label: 'Unlock hidden',
				hint: 'What unlocks it is hidden by the spoiler setting.'
			};
	}
}

export const totalCost = (cost: PlanChange) => cost.tech + cost.project;

/** "Techs 10k · Projects 2.5k": global research and the faction's own are never lumped together. */
export const splitCost = (cost: PlanChange, format: (points: number) => string = formatCost) =>
	`Techs ${format(cost.tech)} · Projects ${format(cost.project)}`;

/** A name that may be shown: never a spoiler's while they are off. */
export const safeName = (
	item: Pick<Pin, 'name' | 'spoiler'> | Pick<EntityRef, 'name' | 'spoiler'>,
	spoilers: boolean
) => (item.spoiler && !spoilers ? 'Hidden item' : item.name);
