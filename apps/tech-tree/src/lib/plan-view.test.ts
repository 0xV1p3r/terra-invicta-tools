import { describe, expect, it } from 'vitest';
import type {
	Campaign,
	DiscoveryEvidence,
	EntityKind,
	EntityRef,
	PlanChoice,
	PlanResult,
	PlanStep
} from '#lib/api.ts';
import { cheaperOption, planChange, planInputKey, PlanView, type PlanCampaign } from './plan-view';

const ref = (key: string, kind: EntityKind = 'tech') =>
	({ key, kind, name: `Name of ${key}` }) as EntityRef;
const step = (key: string, cost: number, kind: EntityKind = 'tech') =>
	({ entity: ref(key, kind), cost }) as PlanStep;

// t:1 done (twice), t:2 available, p:3 prerequisites met but not unlocked, t:4 and t:5 locked,
// t:6 unobtainable. The plan: t:2, p:3, t:4, then goal t:5.
const plan = {
	status: {
		't:1': 'done',
		't:2': 'available',
		'TIProjectTemplate:3': 'notUnlocked',
		't:4': 'locked',
		't:5': 'locked',
		't:6': 'unobtainable'
	},
	discovery: {},
	steps: [
		step('t:2', 10),
		step('TIProjectTemplate:3', 20, 'project'),
		step('t:4', 30),
		step('t:5', 40)
	],
	next: [{ key: 't:2', unblocks: 2, dependent: 't:4' }],
	choices: [],
	unreachable: [ref('t:6')],
	unknown: []
} as unknown as PlanResult;
const campaign: PlanCampaign = {
	goals: ['t:4', 't:5', 't:1'],
	completed: [{ key: 't:1', count: 2 }]
};
const view = new PlanView(plan, campaign);

describe('PlanView', () => {
	it('knows nothing without a campaign', () => {
		for (const v of [new PlanView(null, null), new PlanView(plan, null)]) {
			expect(v.status('t:1')).toBeUndefined();
			expect(v.stepNumber('t:2')).toBeUndefined();
			expect(v.done.size).toBe(0);
			expect(v.isGoal('t:4')).toBe(false);
			expect(v.actions('t:2', true).planPending).toBe(false);
		}
	});

	it('is pending while the first plan of a campaign loads', () => {
		const pending = new PlanView(null, campaign);
		expect(pending.status('t:2')).toBeUndefined();
		expect(pending.isGoal('t:5')).toBe(true);
		expect(pending.actions('t:2', false)).toMatchObject({ planPending: true, canMark: false });
	});

	it('numbers plan steps from 1', () => {
		expect(view.stepNumber('t:2')).toBe(1);
		expect(view.stepNumber('t:5')).toBe(4);
		expect(view.stepNumber('t:1')).toBeUndefined();
		expect(view.step('TIProjectTemplate:3')?.cost).toBe(20);
	});

	it('rings only research that can be researched now, not research the save has not unlocked', () => {
		expect([...view.done]).toEqual(['t:1']);
		expect([...view.available]).toEqual(['t:2']);
	});

	it('copies the campaign, so later edits do not leak in', () => {
		const c = structuredClone(campaign);
		const v = new PlanView(plan, c);
		c.goals.push('t:2');
		c.completed[0].count = 5;
		expect(v.isGoal('t:2')).toBe(false);
		expect(v.completions('t:1')).toBe(2);
		expect(v.completions('t:2')).toBe(0);
	});

	it('words every status one way', () => {
		expect(view.label('t:1')).toBe('Researched');
		expect(view.label('t:2')).toBe('Prerequisites met');
		expect(view.label('t:4')).toBe('Needs other research first');
		expect(view.label('t:9')).toBeUndefined();
	});

	it('tells why a project is not unlocked, as far as the plan does', () => {
		const p = 'TIProjectTemplate:3';
		const known = (evidence: DiscoveryEvidence) =>
			new PlanView({ ...plan, discovery: { [p]: evidence, 't:2': evidence } }, campaign);
		expect([known('pending'), known('missed'), view].map((v) => v.label(p))).toEqual([
			'Awaiting discovery',
			'Previous roll missed',
			'Unlock unknown'
		]);
		expect(known('missed').summary(p)).toEqual(['Previous roll missed', 'Plan step 2']);
		expect(known('missed').hint(p)).toContain('can roll again');
		expect(view.hint(p)).toContain("isn't known");
		// evidence never overrides that research can be started
		expect(known('missed').label('t:2')).toBe('Prerequisites met');
		expect(known('missed').hint('t:2')).toBeNull();
	});

	it('summarizes where research stands', () => {
		expect(view.summary('t:1')).toEqual(['Researched ×2', 'Goal']);
		expect(view.summary('t:2')).toEqual(['Prerequisites met', 'Plan step 1']);
		expect(view.summary('TIProjectTemplate:3')).toEqual(['Unlock unknown', 'Plan step 2']);
		// Locked and unobtainable research is most of the tree: no status words.
		expect(view.summary('t:4')).toEqual(['Plan step 3', 'Goal']);
		expect(view.summary('t:6')).toEqual([]);
		expect(
			new PlanView(plan, { goals: [], completed: [{ key: 't:1', count: 1 }] }).summary('t:1')
		).toEqual(['Researched']);
	});

	it('names research the plan mentions and knows its kind from the key otherwise', () => {
		expect(view.ref('t:6')?.name).toBe('Name of t:6');
		expect(view.kind('TIProjectTemplate:3')).toBe('project');
		expect(view.ref('t:1')).toBeUndefined();
		expect(view.kind('t:1')).toBe('tech');
		expect(view.kind('TIProjectTemplate:9')).toBe('project');
	});

	it('names spoilers only when they are shown', () => {
		const spoiler = { ...ref('TIProjectTemplate:3', 'project'), spoiler: true };
		const v = new PlanView({ ...plan, unreachable: [spoiler] }, campaign);
		expect(v.isHidden(spoiler.key, false)).toBe(true);
		expect(v.name(spoiler.key, false)).toBe('Hidden research');
		expect(v.name(spoiler.key, true)).toBe('Name of TIProjectTemplate:3');
	});

	it('hides researched, unplanned and unknown spoilers too, which the plan has only keys of', () => {
		const v = new PlanView({ ...plan, spoilers: ['t:1', 't:6', 't:gone'] }, campaign);
		for (const key of ['t:1', 't:6', 't:gone']) {
			expect(v.name(key, false)).toBe('Hidden research');
			expect(v.name(key, true)).not.toBe('Hidden research');
		}
		expect(v.name('t:2', false)).toBe('Name of t:2');
	});

	it('names no research until the plan tells what is a spoiler', () => {
		const pending = new PlanView(null, campaign);
		expect(pending.name('t:2', false)).toBe('Hidden research');
		expect(pending.isHidden('t:2', true)).toBe(false);
		// Without a campaign nothing is planned, and nothing hidden.
		expect(new PlanView(null, null).isHidden('t:2', false)).toBe(false);
	});

	it('works out what is left for a goal, with earlier goals', () => {
		expect(view.goalRemaining('t:4')).toEqual({ cost: 60, withEarlier: false });
		expect(view.goalRemaining('t:5')).toEqual({ cost: 100, withEarlier: true });
		expect(view.goalRemaining('t:1')).toEqual({ cost: 0, withEarlier: false });
		expect(view.goalRemaining('t:2')).toBeNull();
	});

	it('includes earlier goals even when the save has not unlocked them', () => {
		const v = new PlanView(plan, { ...campaign, goals: ['TIProjectTemplate:3', 't:5'] });
		expect(v.goalRemaining('t:5')).toEqual({ cost: 100, withEarlier: true });
	});

	it('offers the planner actions a status allows', () => {
		expect(view.actions('t:2', true)).toEqual({
			status: 'available',
			planPending: false,
			goal: false,
			canMark: true,
			canMarkWithPrereqs: false,
			canUnmark: false,
			canAddGoal: true
		});
		// Marking alone waits for a current plan (a requirement may have just been un-marked).
		expect(view.actions('t:2', false).canMark).toBe(false);
		expect(view.actions('TIProjectTemplate:3', true).canMark).toBe(true);
		expect(view.actions('t:4', true)).toMatchObject({
			canMark: false,
			canMarkWithPrereqs: true,
			goal: true,
			canAddGoal: false
		});
		expect(view.actions('t:1', true)).toMatchObject({ canUnmark: true, canAddGoal: false });
		expect(view.actions('t:6', true)).toMatchObject({
			canMark: false,
			canMarkWithPrereqs: false,
			canAddGoal: false
		});
	});
});

describe('plan state', () => {
	const of = (p: Partial<PlanResult>, goals = campaign.goals) =>
		new PlanView({ ...plan, ...p }, { ...campaign, goals });
	const idle = { next: [], steps: [], unreachable: [], unknown: [] };

	it('tells why there is nothing to research now', () => {
		expect(new PlanView(null, campaign).state).toBe('pending');
		expect(of(idle, []).state).toBe('empty');
		expect(view.state).toBe('ready');
		expect(of({ next: [] }).state).toBe('waiting');
		expect(of(idle, ['t:1']).state).toBe('complete');
		expect(of({ ...idle, unreachable: [ref('t:6')] }, ['t:1', 't:6']).state).toBe('unavailable');
		expect(of({ ...idle, unknown: ['t:9'] }, ['t:9']).state).toBe('unavailable');
		// a goal added since the plan was made
		expect(of(idle, ['t:1', 't:5']).state).toBe('pending');
	});

	it('names the first blocker only when it may be named', () => {
		const project = plan.steps[1];
		expect(view.blocker(false)?.key).toBe('TIProjectTemplate:3');
		const entity = { ...project.entity, spoiler: true };
		const hidden = of({ steps: [plan.steps[0], { ...project, entity }] });
		expect(hidden.blocker(false)).toBeNull();
		expect(hidden.blocker(true)).toBe(entity);
		expect(of({ steps: [plan.steps[0]] }).blocker(true)).toBeNull();
	});

	it('previews the first steps and keeps what is being researched', () => {
		const keys = [1, 2, 3, 4, 5, 6, 7].map((i) => `n:${i}`);
		const v = of({
			steps: keys.map((key) => ({ ...step(key, 1), active: key === 'n:7' })),
			next: keys.map((key) => ({ key, unblocks: 0, dependent: null }))
		});
		expect(v.next('tech').map((n) => n.key)).toEqual(keys);
		expect(v.next('tech', false).map((n) => n.key)).toEqual([...keys.slice(0, 5), 'n:7']);
		expect(v.next('project')).toEqual([]);
	});
});

describe('choices', () => {
	const option = (key: string, estimate: number, tech: number | null, project = 0) => ({
		entity: ref(key),
		estimate,
		change: tech === null ? null : { tech, project }
	});
	const choice = (options: PlanChoice['options']) => ({ options }) as PlanChoice;

	it('adds techs and projects up for the whole plan', () => {
		expect(planChange(option('a', 5, 4500, -500))).toBe(4000);
		expect(planChange(option('a', 5, null))).toBeNull();
	});

	it('points out the option that saves the most, if any does', () => {
		const chosen = option('b', 500, null);
		expect(cheaperOption(choice([option('a', 5000, 4500), chosen]))).toBeNull();
		expect(cheaperOption(choice([option('a', 500, -0.2), chosen]))).toBeNull();
		const best = option('d', 600, -200, -50);
		expect(cheaperOption(choice([option('c', 550, -200), chosen, best]))).toBe(best);
	});
});

describe('planInputKey', () => {
	const c: Campaign = {
		id: 'c1',
		name: 'One',
		scenario: 's',
		faction: 'f',
		completed: [{ key: 't:1', count: 1 }],
		goals: ['t:5'],
		picks: [],
		save: null,
		updated: 1
	};
	const key = planInputKey(c, 'en', 0);

	it('ignores the name and save time', () => {
		expect(planInputKey({ ...c, name: 'Renamed', updated: 2 }, 'en', 0)).toBe(key);
	});

	it('changes with the research state, scope, imported save and language', () => {
		const changed: Campaign[] = [
			{ ...c, id: 'c2' },
			{ ...c, scenario: 't' },
			{ ...c, faction: 'g' },
			{ ...c, completed: [] },
			{ ...c, goals: [] },
			{ ...c, picks: [{ node: 't:5', group: 0, option: 't:4' }] },
			{ ...c, save: { path: 'x.gz' } as Campaign['save'] }
		];
		for (const other of changed) expect(planInputKey(other, 'en', 0)).not.toBe(key);
		expect(planInputKey(c, 'de', 0)).not.toBe(key);
		expect(planInputKey(null, 'en', 0)).not.toBe(key);
	});

	it('changes with the loaded data, with or without a campaign', () => {
		expect(planInputKey(c, 'en', 1)).not.toBe(key);
		expect(planInputKey(null, 'en', 1)).not.toBe(planInputKey(null, 'en', 0));
	});
});
