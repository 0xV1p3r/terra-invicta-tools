// `get_equipment` and `preview_goals` on invented equipment, for browser mode and the browser
// journeys. Answers have the shape and rules of src-tauri/src/equipment.rs and plan/goals.rs; the
// research behind them is scripted (./equipment-routes.ts). Loaded in development only.
//
// Rejects with a string, as a Rust command does. An `Error` means the script has no answer.
//
// Imports nothing at runtime but its own data, so Playwright's process can load it too.
import type { Campaign, EntityKey, EntityRef, PlanStep } from '../api.ts';
import type {
	EquipmentCategory,
	EquipmentCell,
	EquipmentContext,
	EquipmentFacet,
	EquipmentFacetValue,
	EquipmentOption,
	EquipmentPage,
	EquipmentQuery,
	EquipmentResearch,
	EquipmentRow,
	EquipmentUnlock,
	GoalPreview,
	GoalRequest,
	GoalTarget,
	RouteChoice
} from '../equipment.ts';
import {
	costOf,
	HUSH,
	LASER,
	PLASMA,
	researchRef,
	RING,
	TABLES,
	TORCH,
	type Item
} from './equipment-items.ts';
import { pickOf, ScriptedCampaign, type Goal, type Route } from './equipment-routes.ts';

export interface GetEquipment {
	lang: string;
	context: EquipmentContext;
	query: EquipmentQuery;
}

export interface PreviewGoals {
	lang: string;
	campaign: Campaign;
	request: GoalRequest;
}

const CATEGORIES = Object.keys(TABLES) as EquipmentCategory[];

function itemRef(category: EquipmentCategory, item: Item, key = item.key): EntityRef {
	const [template, dataName] = key.split(':');
	const thrusters = item.variants.find((v) => v.key === key)?.thrusters;
	return {
		spoiler: item.spoiler,
		key,
		template,
		dataName,
		name: thrusters ? `${item.name} x${thrusters}` : item.name,
		kind: category === 'habModule' ? 'habModule' : 'shipPart',
		subtype: category === 'habModule' ? null : category,
		category: null,
		icon: null
	};
}

function findItem(key: EntityKey) {
	for (const category of CATEGORIES)
		for (const item of TABLES[category].items)
			if (item.key === key || item.variants.some((v) => v.key === key)) return { category, item };
	return null;
}

function unlockOf({ unlock }: Item, lang: string, spoilers: boolean): EquipmentUnlock {
	switch (unlock.kind) {
		case 'route':
			return {
				kind: 'route',
				project: researchRef(unlock.project, lang),
				alternatives: unlock.project === TORCH
			};
		case 'unavailable':
			if (unlock.project === HUSH && !spoilers) return { kind: 'concealed' };
			return { ...unlock, project: unlock.project && researchRef(unlock.project, lang) };
		default:
			return unlock;
	}
}

const isGoal = (key: EntityKey): key is Goal => key === TORCH || key === RING;

const withGoals = (c: Campaign, goals: readonly EntityKey[]): Campaign => ({
	...c,
	goals: [...c.goals, ...goals.filter((g) => !c.goals.includes(g))]
});

/** Points of the plan of `after` less those of `before`. */
function changeOf(before: ScriptedCampaign, after: ScriptedCampaign) {
	const [a, b] = [after.total, before.total];
	return { tech: a.tech - b.tech, project: a.project - b.project };
}

/** How far `c` is from the project that unlocks `item`: what the route adds as the last goal. */
function distance(c: Campaign, { unlock }: Item): EquipmentResearch | null {
	if (unlock.kind !== 'route') return null;
	const script = new ScriptedCampaign(c);
	const status = script.status(unlock.project);
	const goal = script.isGoal(unlock.project);
	const nothing = { status, goal, steps: 0, cost: { tech: 0, project: 0 }, choices: 0 };
	if (status === 'done') return { state: 'complete', ...nothing };
	// Neither project is a step towards the other.
	if (goal) return { state: 'planned', ...nothing };
	const after = withGoals(c, [unlock.project]);
	const { added = [], estimates } = script.route([unlock.project], after);
	return {
		...nothing,
		state: 'additional',
		steps: added.length,
		cost: changeOf(script, new ScriptedCampaign(after)),
		choices: estimates && !pickOf(c.picks) ? 1 : 0
	};
}

// ---- get_equipment ----

const UNLOCK_LABELS: Record<EquipmentUnlock['kind'], string> = {
	starting: 'No research needed',
	route: 'Research needed',
	unavailable: 'Unavailable',
	notBuildable: 'Not buildable',
	unknown: 'Unknown',
	concealed: 'Not shown'
};

const FACET_LABELS: Record<string, string> = {
	unlock: 'Research',
	research: 'Research status',
	driveClass: 'Class',
	propellant: 'Propellant',
	requiredPowerPlant: 'Power plant',
	powerPlantClass: 'Class',
	radiatorType: 'Type',
	slot: 'Slot',
	mode: 'Mode',
	warhead: 'Warhead',
	dispersion: 'Beam',
	function: 'Function',
	tier: 'Tier'
};

function researchFacet(
	unlock: EquipmentUnlock,
	research: EquipmentResearch | null
): EquipmentFacetValue {
	const as = (value: string, label: string) => ({ facet: 'research', value, label });
	if (!research) return as(unlock.kind, UNLOCK_LABELS[unlock.kind]);
	if (research.state === 'complete') return as('complete', 'Researched');
	if (research.state === 'planned') return as('planned', 'In the plan');
	if (research.status === 'available') return as('available', 'Available to research');
	if (research.status === 'notUnlocked') return as('notUnlocked', 'Not unlocked yet');
	return as('locked', 'Needs other research');
}

const normalize = (text: string) => text.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase();

type Facets = EquipmentQuery['facets'];

const matches = (row: EquipmentRow, text: string, facets: Facets) =>
	normalize(row.name).includes(normalize(text.trim())) &&
	Object.entries(facets).every(
		([facet, values]) =>
			!values.length || row.facets.some((f) => f.facet === facet && values.includes(f.value))
	);

/** Every option among `rows`, counted over the rows that match the other facets. */
function facetsOf(rows: EquipmentRow[], query: EquipmentQuery): EquipmentFacet[] {
	const facets = new Map<string, EquipmentFacet>();
	for (const { facet: key, value, label } of rows.flatMap((r) => r.facets)) {
		const facet = facets.get(key) ?? { key, label: FACET_LABELS[key], options: [] };
		facets.set(key, facet);
		if (facet.options.some((o) => o.value === value)) continue;
		const others = { ...query.facets, [key]: [value] };
		const count = rows.filter((r) => matches(r, query.text, others)).length;
		facet.options.push({ value, label, count });
	}
	return [...facets.values()];
}

/** `rows` by the query's sort: those without a value last, in both directions. */
function sorted(rows: EquipmentRow[], query: EquipmentQuery, inCampaign: boolean): EquipmentRow[] {
	const { sort, descending, category } = query;
	if (sort === null) return rows;
	if (sort === 'name') {
		const name = (r: EquipmentRow) => r.name.toLowerCase();
		const byName = rows.toSorted((a, b) => (name(a) < name(b) ? -1 : +(name(a) > name(b))));
		return descending ? byName.reverse() : byName;
	}
	let value: (row: EquipmentRow) => EquipmentCell | null;
	if (inCampaign && (sort === 'researchCost' || sort === 'researchSteps')) {
		value = ({ research, unlock }) => {
			if (!research) return unlock.kind === 'starting' ? 0 : null;
			return sort === 'researchSteps' ? research.steps : research.cost.tech + research.cost.project;
		};
	} else {
		const i = TABLES[category].columns.findIndex((c) => c.key === sort);
		if (i < 0) throw `Can't sort this table by "${sort}"`;
		value = (row) => row.cells[i];
	}
	return rows.toSorted((a, b) => {
		const [x, y] = [value(a), value(b)];
		if (typeof x === 'number' && typeof y === 'number') return descending ? y - x : x - y;
		return +(typeof y === 'number') - +(typeof x === 'number');
	});
}

export function getEquipment({ lang, context, query }: GetEquipment): EquipmentPage {
	const { category, spoilers, thrusters, keys, offset, limit } = query;
	const { columns, items } = TABLES[category];
	const campaign = context.kind === 'campaign' ? context.campaign : null;
	const shown = items.filter((item) => spoilers || !item.spoiler);

	const row = (item: Item): EquipmentRow => {
		const unlock = unlockOf(item, lang, spoilers);
		const research = campaign && distance(campaign, item);
		const base = items.find((i) => i.key === item.upgradesFrom);
		const variant = item.variants.find((v) => v.thrusters === thrusters);
		return {
			entity: itemRef(category, item),
			name: item.name,
			unlock,
			research,
			facets: [
				...item.facets,
				{ facet: 'unlock', value: unlock.kind, label: UNLOCK_LABELS[unlock.kind] },
				...(campaign ? [researchFacet(unlock, research)] : [])
			],
			cells:
				thrusters === null || !item.variants.length
					? item.cells
					: (variant?.cells ?? columns.map((): EquipmentCell => 'notApplicable')),
			variants: item.variants.map((v) => ({
				...v,
				name: itemRef(category, item, v.key).name
			})),
			upgradesFrom: base ? itemRef(category, base) : null
		};
	};

	const rows = shown
		.filter(
			(item) =>
				!keys.length || keys.includes(item.key) || item.variants.some((v) => keys.includes(v.key))
		)
		.map(row);
	const found = sorted(
		rows.filter((r) => matches(r, query.text, query.facets)),
		query,
		campaign !== null
	);
	return {
		category,
		columns,
		rows: found.slice(offset, limit === null ? undefined : offset + limit),
		total: found.length,
		visible: shown.length,
		facets: facetsOf(rows, query)
	};
}

// ---- preview_goals ----

/** A target, and the scripted project it stands for. */
function targetOf(key: EntityKey, script: ScriptedCampaign, { lang, request }: PreviewGoals) {
	const goalState = (goal: Goal): GoalTarget['state'] => {
		if (script.status(goal) === 'done') return 'complete';
		return script.isGoal(goal) ? 'goal' : 'add';
	};
	if (isGoal(key)) {
		const entity = researchRef(key, lang);
		const state = goalState(key);
		const target: GoalTarget = { entity, goal: entity, state, unlock: null, powerPlant: null };
		return { target, goal: key, item: null };
	}
	const found = findItem(key);
	if (!found) throw `${key} is not in the synthetic equipment`;
	const { category, item } = found;
	if (item.spoiler && !request.spoilers) throw 'This entry is hidden by the spoiler setting.';

	const unlock = unlockOf(item, lang, request.spoilers);
	const goal = item.unlock.kind === 'route' ? item.unlock.project : null;
	let state: GoalTarget['state'];
	if (goal) state = goalState(goal);
	else if (unlock.kind === 'starting') state = 'noResearch';
	else if (unlock.kind === 'unavailable' || unlock.kind === 'notBuildable') state = 'unavailable';
	else state = 'unknown';
	const target: GoalTarget = {
		entity: itemRef(category, item, key),
		goal: 'project' in unlock ? unlock.project : null,
		state,
		unlock,
		powerPlant: null
	};
	return { target, goal, item };
}

/** The power plants that fit `item`, with their distance from `after`. */
function plantsFor(
	item: Item | null,
	after: Campaign,
	{ lang, request: { spoilers } }: PreviewGoals
): GoalTarget['powerPlant'] {
	if (!item?.plant) return null;
	const { keys, ...need } = item.plant;
	const fitting = keys && TABLES.powerPlant.items.filter((plant) => keys.includes(plant.key));
	return {
		...need,
		plants:
			fitting &&
			fitting
				.filter((plant) => spoilers || !plant.spoiler)
				.map((plant): EquipmentOption => ({
					entity: itemRef('powerPlant', plant),
					unlock: unlockOf(plant, lang, spoilers),
					research: distance(after, plant)
				}))
	};
}

function choicesOf({ added = [], estimates }: Route, after: Campaign, lang: string): RouteChoice[] {
	if (!estimates) return [];
	const pick = pickOf(after.picks);
	const chosen = pick ?? PLASMA;
	const other = Math.abs(costOf(LASER) - costOf(PLASMA)) * (chosen === PLASMA ? 1 : -1);
	return [
		{
			choice: {
				node: researchRef(TORCH, lang),
				group: 0,
				options: [PLASMA, LASER].map((key, i) => ({
					entity: researchRef(key, lang),
					estimate: estimates[i],
					change: key === chosen ? null : { tech: other, project: 0 }
				})),
				chosen,
				picked: pick !== null,
				auto: PLASMA
			},
			undecided: added.includes(TORCH) && pick === null
		}
	];
}

export function previewGoals(args: PreviewGoals): GoalPreview {
	const { lang, campaign, request } = args;
	const before = new ScriptedCampaign(campaign);
	const targets = request.targets.map((key) => targetOf(key, before, args));
	const goals = [...new Set(targets.flatMap((t) => t.goal ?? []))];

	const picks = [...campaign.picks];
	for (const pick of request.picks) {
		const { node, group, option } = pick;
		if (node !== TORCH || group !== 0 || (option !== PLASMA && option !== LASER))
			throw `${option} is not an option for ${node}`;
		const i = picks.findIndex((p) => p.node === node && p.group === group);
		picks.splice(i < 0 ? picks.length : i, 1, pick);
	}
	const isNew = goals.filter((g) => before.status(g) !== 'done');
	const candidate = { ...withGoals(campaign, isNew), picks };
	const after = new ScriptedCampaign(candidate);

	const route = before.route(goals, candidate);
	const choices = choicesOf(route, candidate, lang);
	const steps = (keys: EntityKey[] = []): PlanStep[] =>
		keys.map((key) => {
			const progress = before.progress(key);
			const entity = researchRef(key, lang);
			return { entity, cost: costOf(key) - progress, progress, active: progress > 0 };
		});
	const refs = (keys: EntityKey[] = []) => keys.map((key) => researchRef(key, lang));

	const unchanged =
		candidate.goals.length === campaign.goals.length &&
		JSON.stringify(picks) === JSON.stringify(campaign.picks);
	let blocked: GoalPreview['blocked'] = null;
	if (targets.some(({ target }) => ['unavailable', 'unknown'].includes(target.state)))
		blocked = 'target';
	else if (unchanged) blocked = 'nothing';
	else if (!request.acceptAuto && choices.some((c) => c.undecided)) blocked = 'choice';

	const total = after.total;
	return {
		targets: targets.map(({ target, item }) => ({
			...target,
			powerPlant: plantsFor(item, candidate, args)
		})),
		candidate: blocked ? null : candidate,
		blocked,
		added: steps(route.added),
		removed: steps(route.removed),
		planned: refs(route.planned),
		complete: refs([...goals.filter((g) => !isNew.includes(g)), ...(route.complete ?? [])]),
		choices,
		change: changeOf(before, after),
		techCost: total.tech,
		projectCost: total.project,
		concealed: 0
	};
}

// ---- the commands ----

/** Answers `createEquipmentApi`'s commands, on copies as IPC does: callers can't change the script. */
export async function equipmentCall<T>(command: string, args: unknown): Promise<T> {
	const answer = () => {
		switch (command) {
			case 'get_equipment':
				return getEquipment(args as GetEquipment);
			case 'preview_goals':
				return previewGoals(args as PreviewGoals);
			default:
				throw new Error(`no synthetic answer for the command ${command}`);
		}
	};
	return JSON.parse(JSON.stringify(answer())) as T;
}
