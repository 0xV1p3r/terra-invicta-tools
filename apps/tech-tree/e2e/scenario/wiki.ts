// The wiki of the invented research and equipment. An item's page is made from the same tables
// that `get_equipment` answers with, so the two can't disagree.
import type {
	EntityDetail,
	EntityKey,
	EntityRef,
	SearchHit,
	UnlockItem,
	WikiPage,
	WikiSection
} from '#lib/api.ts';
import type { EquipmentCategory, EquipmentCell, EquipmentColumn } from '#lib/equipment.ts';
import { getEquipment } from '#lib/mock/equipment.ts';
import {
	ALL_RESEARCH,
	detailOf as researchDetail,
	entityRef,
	searchFor as searchResearch
} from './research.ts';

const SECTIONS: Record<EquipmentCategory, string> = {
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
const CATEGORIES = Object.keys(SECTIONS) as EquipmentCategory[];

interface Item {
	entity: EntityRef;
	section: string;
	project: EntityRef | null;
	columns: EquipmentColumn[];
	cells: EquipmentCell[];
}

/** Every item, spoilers included; a drive has one page per thruster count. */
function items(lang: string): Item[] {
	return CATEGORIES.flatMap((category) => {
		const { columns, rows } = getEquipment({
			lang,
			context: { kind: 'sandbox', scenario: null, faction: null },
			query: {
				category,
				spoilers: true,
				keys: [],
				text: '',
				facets: {},
				thrusters: null,
				sort: null,
				descending: false,
				offset: 0,
				limit: null
			}
		});
		return rows.flatMap(({ entity, unlock, cells, variants }) => {
			const item = {
				section: SECTIONS[category],
				project: 'project' in unlock ? unlock.project : null,
				columns
			};
			if (!variants.length) return [{ ...item, entity, cells }];
			return variants.map((v) => ({
				...item,
				entity: { ...entity, key: v.key, dataName: v.key.split(':')[1], name: v.name },
				cells: v.cells
			}));
		});
	});
}

const matches = (name: string, text: string) => name.toLowerCase().includes(text.toLowerCase());

function allEntities(lang: string): { entity: EntityRef; section: string; group: string }[] {
	return [
		...ALL_RESEARCH.map((key) => {
			const entity = entityRef(key, lang);
			const section = entity.kind === 'tech' ? 'Technologies' : 'Projects';
			return { entity, section, group: 'Research' };
		}),
		...items(lang).map(({ entity, section }) => ({ entity, section, group: 'Equipment' }))
	];
}

export function wikiIndex(lang: string, spoilers: boolean): WikiSection[] {
	const sections = new Map<string, WikiSection>();
	for (const { entity, section, group } of allEntities(lang)) {
		const { template, spoiler } = entity;
		if (spoiler && !spoilers) continue;
		const id = `${template}|${spoiler}`;
		const found = sections.get(id) ?? {
			spoiler,
			template,
			label: section,
			group: spoiler ? 'Spoilers' : group,
			count: 0
		};
		sections.set(id, { ...found, count: found.count + 1 });
	}
	return [...sections.values()];
}

export function wikiEntries(
	lang: string,
	query: {
		template: string;
		spoiler: boolean;
		filter: string;
		offset: number;
		limit: number | null;
	}
): WikiPage {
	const { template, spoiler, filter, offset, limit } = query;
	const entries = allEntities(lang)
		.map((e) => e.entity)
		.filter((e) => e.template === template && e.spoiler === spoiler && matches(e.name, filter))
		.map((entity) => ({ entity, subtitle: null, effect: null }));
	return {
		total: entries.length,
		entries: entries.slice(offset, limit === null ? undefined : offset + limit)
	};
}

/** `all`: the wiki's search, which also finds equipment. */
export function searchFor(query: string, lang: string, all: boolean): SearchHit[] {
	const research = searchResearch(query, lang);
	if (!all) return research;
	const equipment = items(lang).filter(({ entity }) => matches(entity.name, query));
	return [
		...research,
		...equipment.map(({ entity }): SearchHit => ({ entity, score: 1, matched: 'name' }))
	];
}

export function detailOf(key: EntityKey, lang: string): EntityDetail {
	const all = items(lang);
	if (ALL_RESEARCH.includes(key)) {
		const unlocks = all
			.filter(({ project, entity }) => project?.key === key && !entity.spoiler)
			.map(({ entity }): UnlockItem => ({
				kind: entity.kind === 'habModule' ? 'habModule' : 'shipPart',
				entity,
				stats: null
			}));
		return { ...researchDetail(key, lang), unlocks };
	}
	const item = all.find(({ entity }) => entity.key === key);
	if (!item) throw new Error(`${key} is not in the scenario`);
	return {
		// Only the research has scope notes and a cost.
		...researchDetail(ALL_RESEARCH[0], lang),
		entity: item.entity,
		requirements: [],
		unlockedBy: item.project ? [item.project] : [],
		researchCost: null,
		stats: {
			tags: [],
			groups: [
				{
					label: 'Stats',
					stats: item.columns.map(({ key: field, label, symbol }, i) => {
						const cell = item.cells[i];
						return {
							label,
							value: typeof cell === 'number' ? `${cell} ${symbol}`.trim() : 'Unknown',
							detail: null,
							sentiment: 'neutral',
							icon: null,
							field
						};
					})
				}
			],
			notes: [],
			links: []
		}
	};
}
