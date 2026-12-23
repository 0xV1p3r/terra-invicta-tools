// A campaign planned by hand: goals, choices, order and marks, kept over a restart.
import type { Page } from '@playwright/test';
import { expect, test } from './harness/test.ts';
import { PlanPage } from './plan-page.ts';
import { LASER, RING, SURVEY, TORCH } from './scenario/research.ts';
import type { Scenario } from './scenario/scenario.ts';
import { WikiPage } from './wiki-page.ts';

test('plans a manual campaign and keeps it over a restart', async ({ page, scenario, shot }) => {
	const plan = new PlanPage(page);
	await plan.open();

	await test.step('create', async () => {
		await page.getByRole('button', { name: 'New campaign' }).click();
		await plan.dialog.getByLabel('Name').fill('By hand');
		await plan.dialog.getByLabel('Faction').click();
		await page.getByRole('option', { name: 'Example Faction' }).click();
		await plan.dialog.getByRole('button', { name: 'Create' }).click();
		await expect(plan.dialog).toBeHidden();
		await expect(plan.panel).toContainText('to add goals');
	});

	await test.step('choose a goal', async () => {
		await plan.addGoal('Example Torch');
		await plan.expectTotals('500', '1k');
		await expect(plan.next).toHaveText(/Example Survey.*Unblocks 2 steps, first Example Plasma/s);
	});

	await test.step('override the choice', async () => {
		await expect(plan.choice('Example Torch')).toHaveText('Auto: Example Plasma');
		await plan.choose('Example Torch', 'Example Laser');
		await expect(plan.choice('Example Torch')).toHaveText('Example Laser');
		await expect(plan.panel).toContainText('Your pick. Auto would take Example Plasma.');
		await plan.expectTotals('700', '1k');
		expect(scenario.stored('By hand').picks).toEqual([{ node: TORCH, group: 0, option: LASER }]);
		await shot('manual-choice-overridden');
	});

	await test.step('reset it to Auto', async () => {
		await plan.choose('Example Torch', 'Auto: Example Plasma');
		await expect(plan.choice('Example Torch')).toHaveText('Auto: Example Plasma');
		await plan.expectTotals('500', '1k');
		expect(scenario.stored('By hand').picks).toEqual([]);
	});

	await test.step('reorder goals', async () => {
		await plan.addGoal('Example Ring');
		await plan.expectTotals('800', '1.5k');
		await expect(plan.goals).toHaveText([/Example Torch/, /Example Ring/]);
		await plan.goals
			.filter({ hasText: 'Example Ring' })
			.getByRole('button', { name: 'Move up' })
			.click();
		await expect(plan.goals).toHaveText([/Example Ring/, /Example Torch/]);
		await expect(plan.next).toHaveText(/first Example Logistics/);
	});

	await test.step('mark research', async () => {
		await plan.next.getByRole('button', { name: 'Mark researched' }).click();
		await expect(plan.next).toHaveText([/Example Logistics/, /Example Plasma/]);
		await plan.expectTotals('700', '1.5k');
	});

	await test.step('restart', async () => {
		await page.reload();
		await plan.show();
		await expect(page.getByRole('button', { name: 'Campaign: By hand' })).toBeVisible();
		await expect(plan.goals).toHaveText([/Example Ring/, /Example Torch/]);
		await expect(plan.next).toHaveText([/Example Logistics/, /Example Plasma/]);
		await plan.expectTotals('700', '1.5k');
		expect(scenario.stored('By hand')).toMatchObject({
			goals: [RING, TORCH],
			picks: [],
			completed: [{ key: SURVEY, count: 1 }]
		});
	});
});

test("the first goal's path is in view", async ({ page, scenario, shot }) => {
	const plan = new PlanPage(page);
	const wiki = new WikiPage(page);
	const canvas = page.getByRole('main').locator('canvas').first();
	/** What the canvas shows once the camera has come to rest. */
	const atRest = async () => {
		const pixels = () => canvas.evaluate((el: HTMLCanvasElement) => el.toDataURL());
		let last = '';
		await expect
			.poll(async () => last === (last = await pixels()), { intervals: [200] })
			.toBe(true);
		return last;
	};
	scenario.seedManual('By hand', []);
	await page.goto('/');
	await expect(page.getByRole('button', { name: 'Fit tree' })).toBeVisible();

	// Leave the tree somewhere far from its research.
	await canvas.hover();
	await page.mouse.down();
	await page.mouse.move(5, 5, { steps: 5 });
	await page.mouse.up();
	for (let i = 0; i < 4; i++) await page.getByRole('button', { name: 'Zoom in' }).click();

	await plan.show();
	await page.getByRole('main').getByRole('button', { name: 'By hand' }).click();
	await expect(plan.panel).toContainText('to add goals');
	const empty = scenario.backend.callsOf('get_plan_graph').length;
	expect(empty).toBeGreaterThan(0);
	// From the wiki: selecting research would center it, wherever the camera was.
	await wiki.open();
	await wiki.find('Example Torch');
	await wiki.goal.getByRole('button', { name: 'Add goal' }).click();
	await expect(wiki.goal).toContainText('Already a goal.');
	await wiki.close();
	await expect(plan.goals).toHaveText([/Example Torch/]);
	expect(scenario.backend.callsOf('get_plan_graph').length).toBeGreaterThan(empty);
	await expect.poll(() => scenario.backend.settled('get_plan_graph')).toBe(true);
	await page.mouse.move(5, 5);
	await expect(page.getByRole('radio', { name: 'Path', exact: true })).toBeChecked();
	const shown = await atRest();
	await shot('manual-first-goal-path');

	// Fitting it changes nothing: it was fitted already.
	await page.getByRole('button', { name: 'Fit tree' }).click();
	expect((await atRest()) === shown, 'the path was fitted').toBe(true);
});

/** Pick another option while the campaign can't be saved. */
async function failToPick(page: Page, scenario: Scenario) {
	const plan = new PlanPage(page);
	const campaign = scenario.seedManual('By hand', [TORCH]);
	await plan.open();
	await page.getByRole('main').getByRole('button', { name: 'By hand' }).click();
	await plan.expectTotals('500', '1k');
	scenario.backend.failNext('save_campaign', 'Could not save the campaign: disk full');
	await plan.choose('Example Torch', 'Example Laser');
	await expect.poll(() => scenario.backend.callsOf('save_campaign').length).toBe(1);
	return { plan, campaign };
}

test('a failed write leaves the campaign as it was', async ({ page, scenario }) => {
	const { plan, campaign } = await failToPick(page, scenario);
	await expect(plan.choice('Example Torch')).toHaveText('Auto: Example Plasma');
	await plan.expectTotals('500', '1k');
	expect(scenario.stored('By hand')).toEqual(campaign);
});

// Going back to the campaign as it was refetches its plan, which must not clear the error.
test('a failed write is reported', async ({ page, scenario }) => {
	const { plan } = await failToPick(page, scenario);
	await expect(plan.panel.getByRole('alert')).toContainText('disk full');
	// The refetch is over, and picking again works and clears the error.
	await expect(plan.choice('Example Torch')).toHaveText('Auto: Example Plasma');
	await expect.poll(() => scenario.backend.settled('get_plan')).toBe(true);
	await expect(plan.panel.getByRole('alert')).toContainText('disk full');
	await plan.choose('Example Torch', 'Example Laser');
	await plan.expectTotals('700', '1k');
	await expect(plan.panel.getByRole('alert')).toHaveCount(0);
});

test('a failed write is reported, and can be retried, with the plan panel closed', async ({
	page,
	scenario,
	shot
}) => {
	const plan = new PlanPage(page);
	const error = page.getByRole('alert').filter({ hasText: 'disk full' });
	const addGoal = async () => {
		await page.getByRole('application', { name: 'Research tree' }).press('Shift+F10');
		await page.getByRole('menuitem', { name: 'Add as goal' }).click();
	};
	scenario.seedManual('By hand', [TORCH]);
	await plan.open();
	await page.getByRole('main').getByRole('button', { name: 'By hand' }).click();
	await plan.select('Example Ring');
	await page.getByRole('button', { name: 'Close plan panel' }).click();
	await expect(plan.panel).toBeHidden();

	scenario.backend.failNext('save_campaign', 'Could not save the campaign: disk full');
	await addGoal();
	await expect(error).toBeInViewport({ ratio: 1 });
	await shot('manual-not-saved-panel-closed');
	// The panel takes it over, so it is told once.
	await page.getByRole('button', { name: 'Plan panel', exact: true }).click();
	await expect(plan.panel.getByRole('alert')).toContainText('disk full');
	await expect(error).toHaveCount(1);
	await page.getByRole('button', { name: 'Close plan panel' }).click();
	await expect(error).toBeVisible();

	await addGoal();
	await expect.poll(() => scenario.stored('By hand').goals).toEqual([TORCH, RING]);
	await expect(error).toHaveCount(0);
});
