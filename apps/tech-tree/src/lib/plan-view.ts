// What the frontend shows of the active campaign's plan: statuses, step numbers, goals,
// completion counts, the names and kinds of research the plan mentions, and the planner
// actions on offer, all worked out once per plan (or campaign edit) from the backend's
// `PlanResult`. Plain TypeScript: the campaign store (`#lib/campaign.svelte.ts`) exposes one
// as `campaign.view`, and every planner view (tree marks, hover card, plan panel, detail
// panel, plan menu) reads it, so they word and number things the same way. Also the key of
// what a plan depends on (`planInputKey`).
import { readableKey } from '#lib/format.ts';
import type {
	Campaign,
	DiscoveryEvidence,
	EntityKey,
	EntityKind,
	EntityRef,
	PlanChoice,
	PlanNext,
	PlanOption,
	PlanResult,
	PlanStatus,
	PlanStep
} from '#lib/api.ts';

/**
 * Key of what a campaign's plan depends on: its research state, imported save, scope, the
 * language and the loaded data (`revision`, bumped on every data switch), not its name or save
 * time. The plan and the plan page's path graph are refetched when it changes.
 */
export function planInputKey(c: Campaign | null, lang: string, revision: number): string {
	return JSON.stringify([
		revision,
		c && [c.id, c.scenario, c.faction, c.completed, c.goals, c.picks, c.save, lang]
	]);
}

/** Stands in for the name of research that may not be named (see `PlanView.isHidden`). */
export const HIDDEN_NAME = 'Hidden research';

/** How each status reads, wherever it is shown (see `PlanView.label`). */
const STATUS_LABELS: Record<PlanStatus, string> = {
	done: 'Researched',
	available: 'Prerequisites met',
	notUnlocked: 'Unlock unknown',
	locked: 'Needs other research first',
	unobtainable: "Can't be researched in this scenario and faction"
};

/** How the evidence on a project the save has not unlocked reads, in short. */
export const EVIDENCE_LABELS: Record<DiscoveryEvidence, string> = {
	pending: 'Awaiting discovery',
	missed: 'Previous roll missed',
	unknown: STATUS_LABELS.notUnlocked
};

/** What that evidence means. None of it is a date, a promise or an exclusion. */
const EVIDENCE_HINTS: Record<DiscoveryEvidence, string> = {
	pending: 'Prerequisites met. The game unlocks it by chance, at no set date.',
	missed: 'Prerequisites met, but the last unlock roll failed. The game can roll again.',
	unknown: "Prerequisites met, but the save has not unlocked it, and the reason isn't known."
};

/** What the planner controls (tree menu, detail panel) offer for one tech or project. */
export interface PlanActions {
	/** Its status in the active campaign (undefined: no campaign, no plan yet, or not research of it). */
	status: PlanStatus | undefined;
	/** The campaign's plan hasn't arrived yet, so the status is not known. */
	planPending: boolean;
	goal: boolean;
	/** Every requirement is marked (as of a current plan), so it can be marked alone. */
	canMark: boolean;
	/** Some requirement is not marked: it can be marked with everything it still needs. */
	canMarkWithPrereqs: boolean;
	canUnmark: boolean;
	canAddGoal: boolean;
}

/** What is left to research for a goal. */
export interface GoalRemaining {
	/** Research points of its plan steps and those before it (0 once researched). */
	cost: number;
	/** Earlier goals are not researched yet, so `cost` includes their steps too. */
	withEarlier: boolean;
}

/**
 * Where the plan as a whole stands: `empty` without goals, `ready` with something to research
 * now, `waiting` with steps left but none the save has unlocked, `complete` with every goal
 * researched, `unavailable` if no other goal can be reached, and `pending` while the plan doesn't
 * cover the goals yet.
 */
export type PlanState = 'pending' | 'empty' | 'ready' | 'waiting' | 'complete' | 'unavailable';

/** A step to research next, with the reason for its rank. */
export interface NextStep extends PlanNext {
	step: PlanStep;
}

/** Research-next rows shown per kind before "Show all". */
const NEXT_PREVIEW = 5;

/** How picking `option` changes the whole plan's points, techs and projects together. */
export function planChange(option: PlanOption): number | null {
	return option.change && option.change.tech + option.change.project;
}

/**
 * The option that would save the most over the whole plan compared with the chosen one, if any
 * does: Auto's estimates don't look ahead to later goals and choices.
 */
export function cheaperOption(choice: PlanChoice): PlanOption | null {
	const saving = (o: PlanOption) => Math.round(-(planChange(o) ?? 0));
	return choice.options.reduce<PlanOption | null>(
		(best, o) => (saving(o) > (best ? saving(best) : 0) ? o : best),
		null
	);
}

/** The campaign state a plan view reads besides the plan. */
export type PlanCampaign = Pick<Campaign, 'goals' | 'completed'>;

export class PlanView {
	/** Plan of the campaign (null without a campaign, or while its first plan loads). */
	readonly plan: PlanResult | null;
	/** There is a campaign (its plan may still be loading). */
	readonly hasCampaign: boolean;
	/** Completed research. */
	readonly done: ReadonlySet<EntityKey>;
	/**
	 * Research that can be researched now (status `available`). Research whose prerequisites
	 * are met but the imported save hasn't unlocked yet (`notUnlocked`) is not in it: it can't
	 * be started in the game, so the tree gives it no "available" ring.
	 */
	readonly available: ReadonlySet<EntityKey>;
	/** The campaign's goals, in priority order. */
	readonly goals: readonly EntityKey[];

	private readonly stepIndex: ReadonlyMap<EntityKey, number>;
	private readonly goalSet: ReadonlySet<EntityKey>;
	private readonly counts: ReadonlyMap<EntityKey, number>;
	private readonly refs: ReadonlyMap<EntityKey, EntityRef>;
	private readonly spoilers: ReadonlySet<EntityKey>;

	/**
	 * `campaign` null: no campaign (any `plan` is ignored). `plan` null with a campaign: its plan
	 * hasn't arrived yet. Both are copied, so later edits don't leak in.
	 */
	constructor(plan: PlanResult | null, campaign: PlanCampaign | null) {
		this.hasCampaign = campaign !== null;
		this.plan = campaign ? plan : null;
		const done = new Set<EntityKey>();
		const available = new Set<EntityKey>();
		for (const [key, status] of Object.entries(this.plan?.status ?? {})) {
			if (status === 'done') done.add(key);
			else if (status === 'available') available.add(key);
		}
		this.done = done;
		this.available = available;
		this.goals = [...(campaign?.goals ?? [])];
		this.goalSet = new Set(this.goals);
		this.counts = new Map((campaign?.completed ?? []).map((c) => [c.key, c.count]));
		this.stepIndex = new Map((this.plan?.steps ?? []).map((s, i) => [s.entity.key, i]));
		const refs = new Map<EntityKey, EntityRef>();
		for (const s of this.plan?.steps ?? []) refs.set(s.entity.key, s.entity);
		for (const r of this.plan?.unreachable ?? []) refs.set(r.key, r);
		for (const c of this.plan?.choices ?? []) {
			refs.set(c.node.key, c.node);
			for (const o of c.options) refs.set(o.entity.key, o.entity);
		}
		this.refs = refs;
		this.spoilers = new Set(this.plan?.spoilers);
	}

	/** Status of a tech or project (undefined: no campaign, no plan yet, or not research of it). */
	status(key: EntityKey): PlanStatus | undefined {
		return this.plan?.status[key];
	}

	/** Its plan step, if the plan still has it to research. */
	step(key: EntityKey): PlanStep | undefined {
		const i = this.stepIndex.get(key);
		return i === undefined ? undefined : this.plan?.steps[i];
	}

	/** Its step number as shown (1 = first step), if the plan still has it to research. */
	stepNumber(key: EntityKey): number | undefined {
		const i = this.stepIndex.get(key);
		return i === undefined ? undefined : i + 1;
	}

	get state(): PlanState {
		const plan = this.plan;
		if (!plan) return 'pending';
		if (!this.goals.length) return 'empty';
		if (plan.next.length) return 'ready';
		if (plan.steps.length) return 'waiting';
		const open = this.goals.filter((key) => this.status(key) !== 'done');
		if (!open.length) return 'complete';
		const lost = new Set([...plan.unknown, ...plan.unreachable.map((r) => r.key)]);
		// A goal just added is in neither: its plan is on the way.
		return open.every((key) => lost.has(key)) ? 'unavailable' : 'pending';
	}

	/**
	 * Techs or projects to research next, most unblocking first (ties in plan order). Unless
	 * `all`, only the first few and what is being researched already.
	 */
	next(kind: 'tech' | 'project', all = true): NextStep[] {
		return (this.plan?.next ?? [])
			.flatMap((n) => {
				const step = this.step(n.key);
				return step?.entity.kind === kind ? [{ ...n, step }] : [];
			})
			.filter((n, i) => all || i < NEXT_PREVIEW || n.step.active);
	}

	/**
	 * The first step whose prerequisites are met but which the save has not unlocked. Null if
	 * there is none, or only ones that may not be named (`spoilers` off).
	 */
	blocker(spoilers: boolean): EntityRef | null {
		const step = this.plan?.steps.find(
			({ entity }) => this.status(entity.key) === 'notUnlocked' && (spoilers || !entity.spoiler)
		);
		return step?.entity ?? null;
	}

	isGoal(key: EntityKey): boolean {
		return this.goalSet.has(key);
	}

	/** Times it was completed (0: not marked). */
	completions(key: EntityKey): number {
		return this.counts.get(key) ?? 0;
	}

	/**
	 * Why the save has not unlocked a project whose prerequisites are met, as far as it may be
	 * told (`unknown` otherwise). Null for research of any other status.
	 */
	evidence(key: EntityKey): DiscoveryEvidence | null {
		if (this.status(key) !== 'notUnlocked') return null;
		return this.plan?.discovery[key] ?? 'unknown';
	}

	/**
	 * How the status of research reads ("Researched", "Awaiting discovery", …), the same
	 * everywhere. Undefined where `status` is.
	 */
	label(key: EntityKey): string | undefined {
		const evidence = this.evidence(key);
		if (evidence) return EVIDENCE_LABELS[evidence];
		const status = this.status(key);
		return status && STATUS_LABELS[status];
	}

	/** What a project that is not unlocked waits for, in a sentence. Null for other research. */
	hint(key: EntityKey): string | null {
		const evidence = this.evidence(key);
		return evidence && EVIDENCE_HINTS[evidence];
	}

	/** Reference of research the plan mentions (steps, choices, unreachable goals). */
	ref(key: EntityKey): EntityRef | undefined {
		return this.refs.get(key);
	}

	/**
	 * It is a spoiler and spoilers are off (`spoilers`): neither its name nor its key may show.
	 * So is all research until the campaign's plan tells which of it is a spoiler.
	 */
	isHidden(key: EntityKey, spoilers: boolean): boolean {
		if (spoilers || !this.hasCampaign) return false;
		return !this.plan || this.spoilers.has(key) || !!this.refs.get(key)?.spoiler;
	}

	/** Its name, for text and tooltips. Researched goals only have a key. */
	name(key: EntityKey, spoilers: boolean): string {
		if (this.isHidden(key, spoilers)) return HIDDEN_NAME;
		return this.refs.get(key)?.name ?? readableKey(key);
	}

	/**
	 * Kind of research, also when the plan only has its key (e.g. a researched goal): keys are
	 * `<template>:<dataName>`, and only projects use `TIProjectTemplate`.
	 */
	kind(key: EntityKey): EntityKind {
		return this.refs.get(key)?.kind ?? (key.startsWith('TIProjectTemplate:') ? 'project' : 'tech');
	}

	/**
	 * Where it stands, in words: status, plan step and goal ("Researched ×3", "Plan step 4",
	 * "Goal"). Leaves out `locked` and `unobtainable`, which most of the tree is.
	 */
	summary(key: EntityKey): string[] {
		const out: string[] = [];
		const status = this.status(key);
		const count = this.completions(key);
		const label = this.label(key);
		if (status === 'done' && count > 1) out.push(`Researched ×${count}`);
		else if (label && status !== 'locked' && status !== 'unobtainable') out.push(label);
		const step = this.stepNumber(key);
		if (step !== undefined) out.push(`Plan step ${step}`);
		if (this.isGoal(key)) out.push('Goal');
		return out;
	}

	/**
	 * What is left for a goal: its steps and those before it (the plan works through goals in
	 * order). Null for research that isn't a goal, or a goal the plan has no steps for.
	 */
	goalRemaining(key: EntityKey): GoalRemaining | null {
		if (!this.isGoal(key)) return null;
		if (this.status(key) === 'done') return { cost: 0, withEarlier: false };
		const i = this.stepIndex.get(key);
		if (i === undefined || !this.plan) return null;
		const earlier = this.goals.slice(0, this.goals.indexOf(key));
		return {
			cost: this.plan.steps.slice(0, i + 1).reduce((sum, s) => sum + s.cost, 0),
			withEarlier: earlier.some((g) => this.stepIndex.has(g))
		};
	}

	/**
	 * The planner actions on offer. `current`: the plan matches the campaign as it is now (a
	 * shown plan may predate the latest edit, e.g. a requirement just un-marked), which marking
	 * alone needs.
	 */
	actions(key: EntityKey, current: boolean): PlanActions {
		const status = this.status(key);
		const goal = this.isGoal(key);
		const open = status === 'available' || status === 'notUnlocked';
		return {
			status,
			planPending: this.hasCampaign && this.plan === null,
			goal,
			canMark: current && open,
			canMarkWithPrereqs: status === 'locked',
			canUnmark: status === 'done',
			canAddGoal: !goal && (open || status === 'locked')
		};
	}
}
