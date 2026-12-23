// A small invented research tree. None of it is game data: names, costs and links are made up.
//
//   Survey ─┬─ Plasma ──┐
//           ├─ Laser ───┴─(any of)─ Torch (project)
//           └─ Logistics ────────── Ring (project, long name)
import type {
	EntityDetail,
	EntityKey,
	EntityRef,
	Meta,
	SearchHit,
	TechCategory,
	TreeFilter,
	TreeGraph
} from '#lib/api.ts';

interface Research {
	key: EntityKey;
	name: { en: string; de: string };
	category: TechCategory;
	cost: number;
	/** All needed; the entries of one group are alternatives. */
	needs: EntityKey[][];
	column: number;
	row: number;
}

export const SURVEY = 'TITechTemplate:E2eSurvey';
export const PLASMA = 'TITechTemplate:E2ePlasma';
export const LASER = 'TITechTemplate:E2eLaser';
export const LOGISTICS = 'TITechTemplate:E2eLogistics';
export const TORCH = 'TIProjectTemplate:Project_E2eTorch';
export const RING = 'TIProjectTemplate:Project_E2eRing';

const RESEARCH: Research[] = [
	{
		key: SURVEY,
		name: { en: 'Example Survey', de: 'Beispielvermessung' },
		category: 'SpaceScience',
		cost: 100,
		needs: [],
		column: 0,
		row: 1
	},
	{
		key: PLASMA,
		name: { en: 'Example Plasma', de: 'Beispielplasma' },
		category: 'Energy',
		cost: 400,
		needs: [[SURVEY]],
		column: 1,
		row: 0
	},
	{
		key: LASER,
		name: { en: 'Example Laser', de: 'Beispiellaser' },
		category: 'MilitaryScience',
		cost: 600,
		needs: [[SURVEY]],
		column: 1,
		row: 1
	},
	{
		key: LOGISTICS,
		name: { en: 'Example Logistics', de: 'Beispiellogistik' },
		category: 'Materials',
		cost: 300,
		needs: [[SURVEY]],
		column: 1,
		row: 2
	},
	{
		key: TORCH,
		name: { en: 'Example Torch', de: 'Beispielfackel' },
		category: 'Energy',
		cost: 1000,
		needs: [[PLASMA, LASER]],
		column: 2,
		row: 0
	},
	{
		key: RING,
		name: {
			en: 'Example Ring',
			de: 'Beispielringstation mit geschlossenem Lebenserhaltungssystem und Teilchenstrahlungsabschirmung'
		},
		category: 'SpaceScience',
		cost: 500,
		needs: [[LOGISTICS]],
		column: 2,
		row: 2
	}
];

export const ALL_RESEARCH = RESEARCH.map((r) => r.key);

function research(key: EntityKey): Research {
	const found = RESEARCH.find((r) => r.key === key);
	if (!found) throw new Error(`${key} is not in the scenario`);
	return found;
}

const isTech = (key: EntityKey) => key.startsWith('TITechTemplate:');
export const nameOf = (key: EntityKey, lang = 'en') =>
	research(key).name[lang === 'de' ? 'de' : 'en'];
export const costOf = (key: EntityKey) => research(key).cost;

export function entityRef(key: EntityKey, lang: string): EntityRef {
	const [template, dataName] = key.split(':');
	return {
		spoiler: false,
		key,
		template,
		dataName,
		name: nameOf(key, lang),
		kind: isTech(key) ? 'tech' : 'project',
		subtype: null,
		category: research(key).category,
		icon: null
	};
}

export const SCENARIO = 'E2eScenario';
export const FACTION = 'E2eFaction';
export const OTHER_FACTION = 'E2eOtherFaction';

export const meta: Meta = {
	buildId: '1',
	gameVersion: '9.9.9',
	latest: true,
	pinnedBuild: null,
	dataDir: '/synthetic/data',
	dataDirSource: 'default',
	languages: ['en', 'de'],
	scenarios: [{ name: SCENARIO, label: 'Example Start', listed: true, dlc: false, tags: [] }],
	factions: [
		{ name: FACTION, label: 'Example Faction', icon: null },
		{ name: OTHER_FACTION, label: 'Other Faction', icon: null }
	]
};

const WIDTH = 220;
const HEIGHT = 64;

/** The research in `keys` and the links between it. */
export function graphOf(keys: EntityKey[], lang: string): TreeGraph {
	const shown = RESEARCH.filter((r) => keys.includes(r.key));
	return {
		nodes: shown.map((r) => ({
			key: r.key,
			dataName: r.key.split(':')[1],
			kind: isTech(r.key) ? 'tech' : 'project',
			name: nameOf(r.key, lang),
			category: r.category,
			cost: r.cost,
			column: r.column,
			x: r.column * (WIDTH + 120),
			y: r.row * (HEIGHT + 40),
			flags: {
				scenarioSpecific: false,
				variesByScenario: false,
				dlc: false,
				factionLocked: false,
				endGame: false,
				repeatable: false,
				obtainable: true
			},
			properties: []
		})),
		edges: shown.flatMap((r) =>
			r.needs.flatMap((group) =>
				group
					.filter((from) => keys.includes(from))
					.map((from, i) => ({
						from,
						to: r.key,
						alternative: i > 0,
						redundant: false,
						points: []
					}))
			)
		),
		nodeWidth: WIDTH,
		nodeHeight: HEIGHT,
		root: null,
		totalCost: shown.reduce((sum, r) => sum + r.cost, 0),
		bands: [],
		anyOf: []
	};
}

export function treeOf(filter: TreeFilter, lang: string): TreeGraph {
	const keys = ALL_RESEARCH.filter((key) => (isTech(key) ? filter.techs : filter.projects));
	return graphOf(keys, lang);
}

export function searchFor(query: string, lang: string): SearchHit[] {
	return ALL_RESEARCH.filter((key) =>
		nameOf(key, lang).toLowerCase().includes(query.toLowerCase())
	).map((key) => ({ entity: entityRef(key, lang), score: 1, matched: 'name' }));
}

export function detailOf(key: EntityKey, lang: string): EntityDetail {
	const { needs, cost } = research(key);
	return {
		image: null,
		effect: null,
		entity: entityRef(key, lang),
		summary: null,
		description: null,
		quote: null,
		annotations: {
			scenarios: [SCENARIO],
			scenarioSpecific: false,
			variesByScenario: false,
			dlc: false,
			factions: [],
			factionAlways: null,
			requiresNation: null
		},
		requirements: needs.map((group) => ({
			options: group.map((k) => entityRef(k, lang)),
			alternative: group.map((_, i) => i > 0),
			hidden: [],
			unresolved: []
		})),
		droppedPrereqs: [],
		effects: [],
		unlocks: [],
		unlockedBy: [],
		references: [],
		referencedBy: [],
		stats: null,
		researchCost: cost,
		totalCost: null,
		repeats: false,
		record: {}
	};
}
