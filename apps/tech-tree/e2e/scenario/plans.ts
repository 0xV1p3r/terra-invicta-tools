// The plan of every campaign state the journeys reach, written out by hand. There is no planner
// here: route choice and arithmetic are the Rust tests' job. A state that is not listed is an
// error, so a journey can't pass on a made-up answer.
import type { Campaign, EntityKey, PlanChoice, PlanResult, PlanStatus } from '#lib/api.ts';
import {
	ALL_RESEARCH,
	costOf,
	entityRef,
	LASER,
	LOGISTICS,
	PLASMA,
	RING,
	SURVEY,
	TORCH
} from './research.ts';
import { SAVE_A, SAVE_B, SAVE_OLD, SAVE_OTHER } from './saves.ts';

interface State {
	/** Game date of the linked save; null = marked by hand. */
	save: string | null;
	done: EntityKey[];
	goals: EntityKey[];
	/** Option picked for Torch, the only choice, if it isn't what Auto takes. */
	pick?: EntityKey;
}

interface Script extends State {
	open: EntityKey[];
	notUnlocked?: EntityKey[];
	unobtainable?: EntityKey[];
	steps?: EntityKey[];
	next?: PlanResult['next'];
	choice?: { chosen: EntityKey; estimates: [plasma: number, laser: number]; change: number };
	/** Points of `key` already put in. */
	invested?: { key: EntityKey; points: number };
	techCost?: number;
	projectCost?: number;
}

const AUTO = { chosen: PLASMA, estimates: [500, 700] as [number, number], change: 200 };

const MANUAL = { save: null, done: [], open: [SURVEY] };
const FROM_A = {
	save: SAVE_A.link.gameDate,
	done: SAVE_A.done,
	open: [LASER, TORCH],
	notUnlocked: [RING]
};

const SCRIPTS: Script[] = [
	{ ...MANUAL, goals: [] },
	{
		...MANUAL,
		goals: [TORCH],
		steps: [SURVEY, PLASMA, TORCH],
		next: [{ key: SURVEY, unblocks: 2, dependent: PLASMA }],
		choice: AUTO,
		techCost: 500,
		projectCost: 1000
	},
	{
		...MANUAL,
		goals: [TORCH],
		pick: LASER,
		steps: [SURVEY, LASER, TORCH],
		next: [{ key: SURVEY, unblocks: 2, dependent: LASER }],
		choice: { ...AUTO, chosen: LASER, change: -200 },
		techCost: 700,
		projectCost: 1000
	},
	{
		...MANUAL,
		goals: [TORCH, RING],
		steps: [SURVEY, PLASMA, TORCH, LOGISTICS, RING],
		next: [{ key: SURVEY, unblocks: 4, dependent: PLASMA }],
		choice: AUTO,
		techCost: 800,
		projectCost: 1500
	},
	{
		...MANUAL,
		goals: [TORCH, RING],
		pick: LASER,
		steps: [SURVEY, LASER, TORCH, LOGISTICS, RING],
		next: [{ key: SURVEY, unblocks: 4, dependent: LASER }],
		choice: { ...AUTO, chosen: LASER, change: -200 },
		techCost: 1000,
		projectCost: 1500
	},
	{
		...MANUAL,
		goals: [RING],
		steps: [SURVEY, LOGISTICS, RING],
		next: [{ key: SURVEY, unblocks: 2, dependent: LOGISTICS }],
		techCost: 400,
		projectCost: 500
	},
	{
		...MANUAL,
		goals: [RING, TORCH],
		steps: [SURVEY, LOGISTICS, RING, PLASMA, TORCH],
		next: [{ key: SURVEY, unblocks: 4, dependent: LOGISTICS }],
		choice: { ...AUTO, estimates: [400, 600] },
		techCost: 800,
		projectCost: 1500
	},
	{
		save: null,
		done: [SURVEY],
		open: [PLASMA, LASER, LOGISTICS],
		goals: [RING, TORCH],
		steps: [LOGISTICS, RING, PLASMA, TORCH],
		next: [
			{ key: LOGISTICS, unblocks: 1, dependent: RING },
			{ key: PLASMA, unblocks: 1, dependent: TORCH }
		],
		choice: { ...AUTO, estimates: [400, 600] },
		techCost: 700,
		projectCost: 1500
	},
	{ ...FROM_A, goals: [] },
	{ ...FROM_A, goals: [RING], steps: [RING], projectCost: 500 },
	{
		...FROM_A,
		goals: [TORCH],
		steps: [TORCH],
		next: [{ key: TORCH, unblocks: 0, dependent: null }],
		projectCost: 1000
	},
	{
		save: SAVE_B.link.gameDate,
		done: SAVE_B.done,
		open: [TORCH, RING],
		goals: [TORCH],
		steps: [TORCH],
		next: [{ key: TORCH, unblocks: 0, dependent: null }],
		projectCost: 1000
	},
	// Another faction's campaign, which can't research Ring.
	{
		save: SAVE_OTHER.link.gameDate,
		done: SAVE_OTHER.done,
		open: [PLASMA, LASER, LOGISTICS],
		unobtainable: [RING],
		goals: []
	},
	{
		save: SAVE_B.link.gameDate,
		done: SAVE_B.done,
		open: [TORCH, RING],
		goals: [RING],
		steps: [RING],
		next: [{ key: RING, unblocks: 0, dependent: null }],
		invested: { key: RING, points: 120 },
		projectCost: 380
	},
	{
		save: SAVE_OLD.link.gameDate,
		done: SAVE_OLD.done,
		open: [LASER, LOGISTICS, TORCH],
		goals: [RING],
		steps: [LOGISTICS, RING],
		next: [{ key: LOGISTICS, unblocks: 1, dependent: RING }],
		techCost: 300,
		projectCost: 500
	}
];

const describe = (s: State) =>
	JSON.stringify({
		save: s.save,
		done: [...s.done].sort(),
		goals: s.goals,
		pick: s.pick ?? null
	});

/** What `c` has picked for Torch. A pick outlives its goal, but only counts with it. */
const pickOf = (c: Campaign) => (c.goals.includes(TORCH) ? c.picks[0]?.option : undefined);

function scriptFor(c: Campaign): Script {
	const pick = pickOf(c);
	const state = describe({
		save: c.save?.gameDate ?? null,
		done: c.completed.map((x) => x.key),
		goals: c.goals,
		pick: pick === AUTO.chosen ? undefined : pick
	});
	const script = SCRIPTS.find((s) => describe(s) === state);
	if (!script) throw new Error(`no scripted plan for ${state}`);
	return script;
}

/** The research left in the plan of `c`. */
export const stepsOf = (c: Campaign) => scriptFor(c).steps ?? [];

export function planOf(c: Campaign, lang: string): PlanResult {
	const s = scriptFor(c);
	const status = (key: EntityKey): PlanStatus => {
		if (s.done.includes(key)) return 'done';
		if (s.open.includes(key)) return 'available';
		if (s.unobtainable?.includes(key)) return 'unobtainable';
		return s.notUnlocked?.includes(key) ? 'notUnlocked' : 'locked';
	};
	const choices: PlanChoice[] = [];
	if (s.choice) {
		const { chosen, estimates, change } = s.choice;
		choices.push({
			node: entityRef(TORCH, lang),
			group: 0,
			options: [PLASMA, LASER].map((key, i) => ({
				entity: entityRef(key, lang),
				estimate: estimates[i],
				change: key === chosen ? null : { tech: change, project: 0 }
			})),
			chosen,
			picked: pickOf(c) !== undefined,
			auto: PLASMA
		});
	}
	return {
		// The saves don't record why a project is not unlocked: "Unlock unknown".
		discovery: {},
		status: Object.fromEntries(ALL_RESEARCH.map((key) => [key, status(key)])),
		steps: (s.steps ?? []).map((key) => {
			const progress = s.invested?.key === key ? s.invested.points : 0;
			return {
				entity: entityRef(key, lang),
				cost: costOf(key) - progress,
				progress,
				active: progress > 0
			};
		}),
		next: s.next ?? [],
		choices,
		techCost: s.techCost ?? 0,
		projectCost: s.projectCost ?? 0,
		researchSpeed: 1,
		unreachable: [],
		unknown: [],
		spoilers: []
	};
}
