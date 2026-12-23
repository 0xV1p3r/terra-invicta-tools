// Checks research against a campaign before it becomes a goal, and says what it found. Plain
// TypeScript, shared by the campaign store (which adds the goals) and the goal controls.
import type { EntityKey, PlanResult } from '#lib/api.ts';
import type { PlanView } from '#lib/plan-view.ts';

/** Research offered as a goal, named as the page offering it does. */
export interface ResearchGoal {
	key: EntityKey;
	name: string;
	/** It can be completed more than once. */
	repeatable?: boolean;
}

/** Where each piece of research stands in one campaign: every key is in exactly one list. */
export interface GoalCheck {
	/** Can become goals, in the order given. */
	add: EntityKey[];
	/** Are goals already. */
	planned: EntityKey[];
	done: EntityKey[];
	/** Can't be researched in the campaign's scenario and faction, or not in the loaded data. */
	unavailable: EntityKey[];
}

/** `status` is the plan's, worked out in the campaign's own scope, whatever scope is on screen. */
export function checkGoals(
	keys: readonly EntityKey[],
	status: PlanResult['status'],
	goals: readonly EntityKey[]
): GoalCheck {
	const check: GoalCheck = { add: [], planned: [], done: [], unavailable: [] };
	for (const key of new Set(keys)) {
		const s = status[key];
		if (s === 'done') check.done.push(key);
		else if (s === undefined || s === 'unobtainable') check.unavailable.push(key);
		else if (goals.includes(key)) check.planned.push(key);
		else check.add.push(key);
	}
	return check;
}

/** All or nothing: research that can't be reached keeps the rest from being added too. */
export const canAdd = (check: GoalCheck) => !check.unavailable.length && check.add.length > 0;

/** What there is to know before adding `goals` to a campaign with this scope, if anything. */
export function describeCheck(
	check: GoalCheck,
	goals: readonly ResearchGoal[],
	scope: string
): string | null {
	const names = (keys: EntityKey[]) =>
		keys.map((key) => goals.find((g) => g.key === key)?.name ?? key).join(', ');
	const several = goals.length > 1;
	if (check.unavailable.length)
		return `Can't be researched in ${scope}${several ? `: ${names(check.unavailable)}` : ''}.`;
	if (!check.add.length) {
		if (several) return 'All of it is already planned or researched.';
		if (check.planned.length) return 'Already a goal.';
		return goals[0]?.repeatable
			? 'Already completed. A goal only covers the first completion, so there is nothing to add.'
			: 'Already researched.';
	}
	if (check.planned.length || check.done.length)
		return `Adds ${names(check.add)}. The rest is already planned or researched.`;
	if (!several && goals[0]?.repeatable) return 'Repeatable: the goal covers its first completion.';
	return null;
}

/**
 * Where `goals` stand in the active campaign (`view`), in sentences: what adding them would do,
 * and for a single one its plan step or status. Null when there is nothing to say.
 */
export function describeStanding(
	view: PlanView,
	check: GoalCheck,
	goals: readonly ResearchGoal[],
	scope: string
): string | null {
	const said = describeCheck(check, goals, scope);
	if (goals.length !== 1) return said;
	const { key } = goals[0];
	const step = view.stepNumber(key);
	const parts = [said, step === undefined ? null : `Step ${step} of the plan.`];
	if (canAdd(check)) {
		// No label: the plan doesn't know the research.
		const label = view.label(key);
		parts.push(label ? `${label}.` : null, view.hint(key));
	}
	return parts.filter(Boolean).join(' ') || null;
}
