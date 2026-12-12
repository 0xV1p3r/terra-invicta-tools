import { describe, expect, it } from 'vitest';
import type { Campaign, EntityKind, EntityRef, PlanResult, PlanStep } from '#lib/api.ts';
import { planInputKey, PlanView, type PlanCampaign } from './plan-view';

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
	steps: [
		step('t:2', 10),
		step('TIProjectTemplate:3', 20, 'project'),
		step('t:4', 30),
		step('t:5', 40)
	],
	next: ['t:2'],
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
		expect(view.label('done')).toBe('Researched');
		expect(view.label('available')).toBe('Prerequisites met');
		expect(view.label('locked')).toBe('Needs other research first');
	});

	it('summarizes where research stands', () => {
		expect(view.summary('t:1')).toEqual(['Researched ×2', 'Goal']);
		expect(view.summary('t:2')).toEqual(['Prerequisites met', 'Plan step 1']);
		expect(view.summary('TIProjectTemplate:3')).toEqual([
			'Prerequisites met, but the save has not unlocked it yet',
			'Plan step 2'
		]);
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
