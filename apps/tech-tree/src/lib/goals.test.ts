import { describe, expect, it } from 'vitest';
import type { PlanResult } from '#lib/api.ts';
import { canAdd, checkGoals, describeCheck, describeStanding, type ResearchGoal } from './goals';
import { PlanView } from './plan-view';

const status = {
	't:open': 'available',
	't:waiting': 'notUnlocked',
	't:locked': 'locked',
	't:done': 'done',
	't:never': 'unobtainable'
} as const;
const goal = (key: string, repeatable = false) =>
	({ key, name: key.slice(2), repeatable }) as ResearchGoal;
const check = (keys: string[], goals: string[] = []) =>
	checkGoals(keys as ResearchGoal['key'][], status, goals as ResearchGoal['key'][]);

describe('checkGoals', () => {
	it('keeps the order and drops duplicates, goals and researched keys', () => {
		const c = check(['t:locked', 't:done', 't:open', 't:locked', 't:waiting'], ['t:open']);
		expect(c).toEqual({
			add: ['t:locked', 't:waiting'],
			planned: ['t:open'],
			done: ['t:done'],
			unavailable: []
		});
		expect(canAdd(c)).toBe(true);
	});

	it('refuses everything when some of it is unreachable or unknown in the scope', () => {
		expect(canAdd(check(['t:open', 't:never']))).toBe(false);
		expect(check(['t:gone']).unavailable).toEqual(['t:gone']);
	});
});

describe('describeCheck', () => {
	const say = (keys: string[], goals: string[] = [], repeatable = false) =>
		describeCheck(
			check(keys, goals),
			keys.map((k) => goal(k, repeatable)),
			'2026 · Resistance'
		);

	it('explains what cannot be added', () => {
		expect(say(['t:never'])).toBe("Can't be researched in 2026 · Resistance.");
		expect(say(['t:open', 't:never'])).toBe("Can't be researched in 2026 · Resistance: never.");
		expect(say(['t:done'])).toBe('Already researched.');
		expect(say(['t:open'], ['t:open'])).toBe('Already a goal.');
		expect(say(['t:open', 't:done'], ['t:open'])).toContain('already planned or researched');
	});

	it('says what a repeatable goal covers, and which of several are new', () => {
		expect(say(['t:open'])).toBeNull();
		expect(say(['t:open'], [], true)).toContain('first completion');
		expect(say(['t:done'], [], true)).toContain('nothing to add');
		expect(say(['t:open', 't:done'])).toContain('Adds open.');
	});
});

describe('describeStanding', () => {
	const view = new PlanView(
		{
			status,
			discovery: { 't:waiting': 'pending' },
			steps: [{ entity: { key: 't:locked' } }],
			choices: [],
			unreachable: []
		} as unknown as PlanResult,
		{ goals: [], completed: [] }
	);
	const say = (key: string, by = view) =>
		describeStanding(by, check([key]), [goal(key)], '2026 · Resistance');

	it('names the status, the plan step and what an unlock waits for', () => {
		expect(say('t:open')).toBe('Prerequisites met.');
		expect(say('t:locked')).toBe('Step 1 of the plan. Needs other research first.');
		const hint = view.hint('t:waiting' as ResearchGoal['key']);
		expect(hint).toBeTruthy();
		expect(say('t:waiting')).toBe(`${view.label('t:waiting' as ResearchGoal['key'])}. ${hint}`);
	});

	it('never prints a missing status', () => {
		expect(say('t:gone')).toBe("Can't be researched in 2026 · Resistance.");
		// A check newer than the plan on screen, which has no label for the research yet.
		expect(say('t:open', new PlanView(null, { goals: [], completed: [] }))).toBeNull();
	});
});
