// The research routes to the invented equipment, written out by hand for every campaign state
// that equipment can be planned from. There is no planner here: route choice is the Rust tests'
// job. A state that is not listed is an error, so a journey can't pass on a made-up answer.
import type { Campaign, EntityKey, PlanChange, PlanPick, PlanStatus } from '../api.ts';
import { LASER, LOGISTICS, PLASMA, RING, SURVEY, TORCH } from './equipment-items.ts';

export type Goal = typeof TORCH | typeof RING;

interface Stage {
	/** What the campaign has completed of the scripted research. */
	done: EntityKey[];
	status: Record<Goal, PlanStatus>;
	/** Remaining points, global techs and projects, by the open goals. */
	totals: Record<string, [tech: number, project: number]>;
	/** By the open goals, and what is asked for on top. */
	routes: Record<string, Route>;
}

export interface Route {
	added?: EntityKey[];
	removed?: EntityKey[];
	/** On the way, and in the plan already. */
	planned?: EntityKey[];
	/** Completed, and built on directly. */
	complete?: EntityKey[];
	/** What each option of Torch was estimated at, if it is still to be decided. */
	estimates?: [plasma: number, laser: number];
}

const EARLY: [number, number] = [500, 700];
const AFTER_SURVEY: [number, number] = [400, 600];

/** Points of Ring a save has put in already. */
const RING_INVESTED = 120;

const STAGES: Stage[] = [
	{
		done: [],
		status: { [TORCH]: 'locked', [RING]: 'locked' },
		totals: {
			none: [0, 0],
			torch: [500, 1000],
			'torch via laser': [700, 1000],
			ring: [400, 500],
			'ring, torch': [800, 1500],
			'ring, torch via laser': [1000, 1500]
		},
		routes: {
			'none + torch': { added: [SURVEY, PLASMA, TORCH], estimates: EARLY },
			'none + torch via laser': { added: [SURVEY, LASER, TORCH], estimates: EARLY },
			'none + ring': { added: [SURVEY, LOGISTICS, RING] },
			'none + ring, torch': {
				added: [SURVEY, PLASMA, TORCH, LOGISTICS, RING],
				estimates: EARLY
			},
			'none + ring, torch via laser': {
				added: [SURVEY, LASER, TORCH, LOGISTICS, RING],
				estimates: EARLY
			},
			'torch + ring': { added: [LOGISTICS, RING], planned: [SURVEY] },
			'torch + ring via laser': { added: [LOGISTICS, RING], planned: [SURVEY] },
			'ring + torch': {
				added: [PLASMA, TORCH],
				planned: [SURVEY],
				estimates: AFTER_SURVEY
			},
			'ring + torch via laser': {
				added: [LASER, TORCH],
				planned: [SURVEY],
				estimates: AFTER_SURVEY
			},
			// A goal asked for again: nothing new, unless the pick changes.
			'ring + ring': { planned: [SURVEY, LOGISTICS, RING] },
			'torch + torch': { planned: [SURVEY, PLASMA, TORCH], estimates: EARLY },
			'torch + torch via laser': { planned: [SURVEY, LASER, TORCH], estimates: EARLY },
			'torch + torch, now laser': {
				added: [LASER],
				removed: [PLASMA],
				planned: [SURVEY, TORCH],
				estimates: EARLY
			},
			'torch + torch, now plasma': {
				added: [PLASMA],
				removed: [LASER],
				planned: [SURVEY, TORCH],
				estimates: EARLY
			},
			'torch + ring, torch': {
				added: [LOGISTICS, RING],
				planned: [SURVEY, PLASMA, TORCH],
				estimates: EARLY
			},
			'torch + ring, torch via laser': {
				added: [LOGISTICS, RING],
				planned: [SURVEY, LASER, TORCH],
				estimates: EARLY
			},
			'torch + ring, torch, now laser': {
				added: [LASER, LOGISTICS, RING],
				removed: [PLASMA],
				planned: [SURVEY, TORCH],
				estimates: EARLY
			},
			'torch + ring, torch, now plasma': {
				added: [PLASMA, LOGISTICS, RING],
				removed: [LASER],
				planned: [SURVEY, TORCH],
				estimates: EARLY
			}
		}
	},
	// Marked by hand in the manual journey, with both goals planned.
	{
		done: [SURVEY],
		status: { [TORCH]: 'locked', [RING]: 'locked' },
		totals: { 'ring, torch': [700, 1500], 'ring, torch via laser': [900, 1500] },
		routes: {}
	},
	// The older save.
	{
		done: [SURVEY, PLASMA],
		status: { [TORCH]: 'available', [RING]: 'locked' },
		totals: {
			none: [0, 0],
			torch: [0, 1000],
			ring: [300, 500],
			'ring, torch': [300, 1500]
		},
		routes: {
			'none + torch': { added: [TORCH], complete: [PLASMA] },
			'none + ring': { added: [LOGISTICS, RING], complete: [SURVEY] },
			'none + ring, torch': { added: [TORCH, LOGISTICS, RING], complete: [PLASMA, SURVEY] },
			'torch + ring': { added: [LOGISTICS, RING], complete: [SURVEY] },
			'ring + torch': { added: [TORCH], complete: [PLASMA] }
		}
	},
	// The first save: the game has not unlocked Ring.
	{
		done: [SURVEY, PLASMA, LOGISTICS],
		status: { [TORCH]: 'available', [RING]: 'notUnlocked' },
		totals: { none: [0, 0], torch: [0, 1000], ring: [0, 500], 'ring, torch': [0, 1500] },
		routes: {
			'none + torch': { added: [TORCH], complete: [PLASMA] },
			'none + ring': { added: [RING], complete: [LOGISTICS] },
			'none + ring, torch': { added: [TORCH, RING], complete: [PLASMA, LOGISTICS] },
			'torch + ring': { added: [RING], complete: [LOGISTICS] },
			'ring + torch': { added: [TORCH], complete: [PLASMA] }
		}
	},
	// The second save: Ring is begun.
	{
		done: [SURVEY, PLASMA, LOGISTICS, LASER],
		status: { [TORCH]: 'available', [RING]: 'available' },
		totals: { none: [0, 0], torch: [0, 1000], ring: [0, 380], 'ring, torch': [0, 1380] },
		routes: {
			'none + torch': { added: [TORCH], complete: [PLASMA, LASER] },
			'none + ring': { added: [RING], complete: [LOGISTICS] },
			'none + ring, torch': { added: [TORCH, RING], complete: [PLASMA, LASER, LOGISTICS] },
			'torch + ring': { added: [RING], complete: [LOGISTICS] },
			'ring + torch': { added: [TORCH], complete: [PLASMA, LASER] }
		}
	},
	// Torch is completed, for items whose research is done.
	{
		done: [SURVEY, PLASMA, TORCH],
		status: { [TORCH]: 'done', [RING]: 'locked' },
		totals: { none: [0, 0], ring: [300, 500] },
		routes: { 'none + ring': { added: [LOGISTICS, RING], complete: [SURVEY] } }
	}
];

const NAMES: Record<Goal, string> = { [RING]: 'ring', [TORCH]: 'torch' };
const GOALS = [RING, TORCH] as const;

/** Only the scripted research counts: anything else in the campaign is ignored. */
const names = (keys: readonly EntityKey[]) =>
	GOALS.filter((g) => keys.includes(g))
		.map((g) => NAMES[g])
		.join(', ') || 'none';

export const pickOf = (picks: readonly PlanPick[]) =>
	picks.find((p) => p.node === TORCH && p.group === 0)?.option ?? null;

/** What the script says of `c`. */
export class ScriptedCampaign {
	private readonly stage: Stage;
	private readonly open: Goal[];

	constructor(private readonly c: Campaign) {
		const scripted: EntityKey[] = [SURVEY, PLASMA, LASER, LOGISTICS, TORCH, RING];
		const done = c.completed.filter((x) => x.count > 0).map((x) => x.key);
		const known = scripted.filter((key) => done.includes(key));
		const stage = STAGES.find(
			(s) => s.done.length === known.length && s.done.every((key) => known.includes(key))
		);
		if (!stage) throw new Error(`no scripted equipment research after ${known.join(', ')}`);
		this.stage = stage;
		this.open = GOALS.filter((g) => c.goals.includes(g) && !stage.done.includes(g));
	}

	status = (goal: Goal) => this.stage.status[goal];
	isGoal = (goal: Goal) => this.c.goals.includes(goal);
	/** Points put into `key` already. */
	progress = (key: EntityKey) =>
		key === RING && this.stage.status[RING] === 'available' ? RING_INVESTED : 0;

	get total(): PlanChange {
		const via = this.open.includes(TORCH) && this.viaLaser(this.c) ? ' via laser' : '';
		const key = names(this.open) + via;
		const total = this.stage.totals[key];
		if (!total) throw this.unscripted(key);
		return { tech: total[0], project: total[1] };
	}

	/** The way to `goals` (some of them goals already) if the campaign becomes `after`. */
	route(goals: readonly Goal[], after: Campaign): Route {
		const wanted = goals.filter((g) => !this.stage.done.includes(g));
		if (!wanted.length) return {};
		const [was, is] = [this.viaLaser(this.c), this.viaLaser(after)];
		const planned = this.open.includes(TORCH);
		let via = '';
		if (planned && was !== is) via = `, now ${is ? 'laser' : 'plasma'}`;
		else if (is && (planned || wanted.includes(TORCH))) via = ' via laser';
		const key = `${names(this.open)} + ${names(wanted)}${via}`;
		const route = this.stage.routes[key];
		if (!route) throw this.unscripted(key);
		return route;
	}

	/** Torch's requirement is met by completed research: a pick makes no difference. */
	private viaLaser(c: Campaign) {
		return !this.stage.done.includes(PLASMA) && pickOf(c.picks) === LASER;
	}

	private unscripted(what: string) {
		return new Error(
			`no scripted equipment research for "${what}" after ${this.stage.done.join(', ') || 'nothing'}`
		);
	}
}
