// Research from the wiki to a campaign's goals: adding, choosing the campaign, and coming back.
import { expect, test } from './harness/test.ts';
import { PlanPage } from './plan-page.ts';
import { RING, TORCH } from './scenario/research.ts';
import { SAVE_OTHER } from './scenario/saves.ts';
import { WikiPage } from './wiki-page.ts';

const OTHER = `Example ${SAVE_OTHER.link.gameDate}`;

test('adds goals from the wiki and returns to the same place', async ({ page, scenario, shot }) => {
	const wiki = new WikiPage(page);
	const plan = new PlanPage(page);
	scenario.seedManual('By hand', []);
	// Low enough for the page to scroll.
	await page.setViewportSize({ width: 1100, height: 560 });
	await plan.open();
	await page.getByRole('main').getByRole('button', { name: 'By hand' }).click();
	await wiki.open();

	await test.step('names the campaign, then adds', async () => {
		await wiki.dialog.getByRole('button', { name: /^Projects/ }).click();
		await wiki.filter.fill('torch');
		await wiki.entry('Example Torch').click();
		await expect(wiki.heading('Example Torch')).toBeVisible();
		await expect(wiki.goal).toContainText('By hand · Example Start · Example Faction');
		await expect(wiki.goal.getByRole('button', { name: 'View plan' })).toBeHidden();
		await shot('wiki-goal');
		await wiki.goal.getByRole('button', { name: 'Add goal' }).dblclick();
		await expect(wiki.goal).toContainText('Already a goal.');
		await expect(wiki.goal.getByRole('button', { name: 'Remove goal' })).toBeVisible();
		expect(scenario.stored('By hand').goals).toEqual([TORCH]);
		expect(scenario.backend.callsOf('save_campaign')).toHaveLength(1);
	});

	await test.step('view the plan and come back', async () => {
		const viewport = wiki.dialog.locator('[data-slot="scroll-area-viewport"]').last();
		await viewport.evaluate((el) => el.scrollTo(0, 60));
		const top = () => viewport.evaluate((el) => el.scrollTop);
		expect(await top()).toBe(60);
		await wiki.goal.getByRole('button', { name: 'View plan' }).click();
		await expect(wiki.dialog).toBeHidden();
		await expect(plan.goals).toHaveText([/Example Torch/]);
		await plan.expectTotals('500', '1k');

		await page.getByRole('button', { name: 'Back to wiki' }).click();
		await expect(wiki.heading('Example Torch')).toBeVisible();
		await expect(wiki.filter).toHaveValue('torch');
		await expect.poll(top).toBe(60);
	});

	await test.step('the same goals in the same order as from the planner', async () => {
		await wiki.find('Example Ring');
		await wiki.goal.getByRole('button', { name: 'Add goal' }).click();
		await expect(wiki.goal).toContainText('Already a goal.');
		await wiki.close();
		await plan.expectTotals('800', '1.5k');

		scenario.seedManual('Planner', []);
		await page.reload();
		await plan.show();
		await plan.switchTo('Planner');
		await plan.addGoal('Example Torch');
		await plan.addGoal('Example Ring');
		expect(scenario.stored('Planner').goals).toEqual(scenario.stored('By hand').goals);
		expect(scenario.stored('Planner').goals).toEqual([TORCH, RING]);
	});
});

test('creates the campaign on the way, or changes nothing', async ({ page, scenario }) => {
	const wiki = new WikiPage(page);
	await page.goto('/');
	await wiki.open();
	await wiki.find('Example Torch');
	await wiki.goal.getByRole('button', { name: 'Add to a campaign…' }).click();
	const dialog = page.getByRole('dialog', { name: 'Add goal' });
	await expect(dialog).toContainText('There are no campaigns yet.');

	const create = page.getByRole('dialog', { name: 'New campaign' });
	await dialog.getByRole('button', { name: 'New campaign…' }).click();
	await create.getByRole('button', { name: 'Cancel' }).click();
	await dialog.getByRole('button', { name: 'Cancel' }).click();
	await expect(dialog).toBeHidden();
	expect(scenario.campaigns.size).toBe(0);
	await expect(wiki.heading('Example Torch')).toBeVisible();

	await wiki.goal.getByRole('button', { name: 'Add to a campaign…' }).click();
	await dialog.getByRole('button', { name: 'New campaign…' }).click();
	await create.getByLabel('Name').fill('From the wiki');
	await create.getByLabel('Faction').click();
	await page.getByRole('option', { name: 'Example Faction' }).click();
	await create.getByRole('button', { name: 'Create' }).click();
	await expect(create).toBeHidden();
	expect(scenario.stored('From the wiki').goals).toEqual([]);

	scenario.backend.failNext('save_campaign', 'Could not save the campaign: disk full');
	await dialog.getByRole('button', { name: 'Add to From the wiki' }).click();
	await expect(dialog).toContainText('disk full');
	expect(scenario.stored('From the wiki').goals).toEqual([]);
	await dialog.getByRole('button', { name: 'Add to From the wiki' }).click();
	await expect(dialog).toBeHidden();
	await expect(wiki.goal).toContainText('Already a goal.');
	expect(scenario.stored('From the wiki').goals).toEqual([TORCH]);
});

test('checks the research in the campaign chosen last', async ({ page, scenario, shot }) => {
	const wiki = new WikiPage(page);
	const plan = new PlanPage(page);
	const manual = scenario.seedManual('By hand', []);
	const other = scenario.seedImported(SAVE_OTHER.path, []);
	await plan.open();
	await page.getByRole('main').getByRole('button', { name: 'By hand' }).click();
	await wiki.open();
	await wiki.find('Example Ring');
	await wiki.goal.getByRole('button', { name: 'Other campaign…' }).click();
	const dialog = page.getByRole('dialog', { name: 'Add goal' });

	await dialog.getByRole('radio', { name: new RegExp(OTHER) }).click();
	await expect(dialog).toContainText("Can't be researched in Example Start · Other Faction.");
	await expect(dialog.getByRole('button', { name: `Add to ${OTHER}` })).toBeDisabled();
	await shot('wiki-other-faction');

	// The first answer comes after another campaign was chosen: it is dropped.
	const slow = scenario.backend.hold('get_plan', ({ campaign }) => campaign.id === other.id);
	await dialog.getByRole('radio', { name: /By hand/ }).click();
	await dialog.getByRole('radio', { name: new RegExp(OTHER) }).click();
	await slow.arrived;
	await dialog.getByRole('radio', { name: /By hand/ }).click();
	slow.release();
	await expect.poll(() => scenario.backend.settled('get_plan')).toBe(true);
	await expect(dialog).not.toContainText("Can't be researched");
	expect(scenario.stored('By hand')).toEqual(manual);
	await dialog.getByRole('button', { name: 'Add to By hand' }).click();
	await expect(dialog).toBeHidden();
	expect(scenario.stored('By hand').goals).toEqual([RING]);
	expect(scenario.stored(OTHER)).toEqual(other);
});
