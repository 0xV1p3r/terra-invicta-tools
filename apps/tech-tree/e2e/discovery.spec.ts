// What the plan says of projects the game has not unlocked, and of spoilers.
import { expect, test } from './harness/test.ts';
import { PlanPage } from './plan-page.ts';
import { PLASMA, RING, TORCH } from './scenario/research.ts';
import { SAVE_A, SAVE_B } from './scenario/saves.ts';
import { WikiPage } from './wiki-page.ts';

const NAME = `Example ${SAVE_A.link.gameDate}`;

test('tells why a project is not unlocked, until it is', async ({ page, scenario, shot }) => {
	const plan = new PlanPage(page);
	scenario.seedImported(SAVE_A.path, [RING]);
	scenario.discovery = { [RING]: 'pending' };
	await plan.open();
	await page.getByRole('main').getByRole('button', { name: NAME }).click();
	await expect(plan.panel).toContainText('Awaiting discovery');
	await expect(plan.next).toHaveCount(0);
	await shot('discovery-pending');

	scenario.discovery = { [RING]: 'missed' };
	await page.reload();
	await plan.show();
	await expect(plan.panel).toContainText('Previous roll missed');
	await expect(plan.panel).not.toContainText('Awaiting discovery');
	await expect(plan.next).toHaveCount(0);

	scenario.discovery = {};
	await plan.menu('Choose another save…');
	await plan.dialog.getByRole('button', { name: /Second\.gz/ }).click();
	await plan.dialog.getByRole('button', { name: 'Update campaign' }).click();
	await expect(plan.dialog).toBeHidden();
	await expect(plan.next).toHaveText(/Example Ring/);
	await expect(plan.panel).not.toContainText('Previous roll missed');
	expect(scenario.stored(NAME).save?.path).toBe(SAVE_B.path);
});

test('names spoilers in the plan only when they are shown', async ({ page, scenario, shot }) => {
	const plan = new PlanPage(page);
	const wiki = new WikiPage(page);
	const hidden = /Example (Plasma|Ring)|E2e(Plasma|Ring)/;
	/** Neither text nor tooltips and labels in `area` name a spoiler. Options keep their key as value. */
	const expectMasked = async (area: typeof plan.panel) =>
		expect(
			await area.evaluate((el) => el.outerHTML.replaceAll(/ data-value="[^"]*"/g, ''))
		).not.toMatch(hidden);
	scenario.spoilers.add(PLASMA).add(RING);
	scenario.seedManual('By hand', [TORCH, RING]);
	scenario.seedImported(SAVE_A.path, [RING]);
	await plan.open();

	await test.step('goals, steps and choices', async () => {
		await page.getByRole('main').getByRole('button', { name: 'By hand' }).click();
		await expect(plan.choice('Example Torch')).toHaveText('Auto: Hidden research');
		await expect(plan.goals).toHaveText([/Example Torch/, /Spoiler hidden/]);
		await expectMasked(plan.panel);
		await plan.choice('Example Torch').click();
		const options = page.getByRole('listbox');
		await expect(options.getByRole('option')).toHaveText([
			/Auto: Hidden research/,
			/Hidden research/,
			/Example Laser/
		]);
		await expectMasked(options);
		await shot('spoilers-plan-hidden');
		await page.keyboard.press('Escape');
	});

	await test.step('a blocked project and the save preview', async () => {
		await plan.switchTo(NAME);
		await expect(plan.panel).toContainText('No step is ready');
		await expectMasked(plan.panel);
		await plan.menu('Choose another save…');
		await plan.dialog.getByRole('button', { name: /Second\.gz/ }).click();
		await expect(plan.dialog).toContainText('Newly available projects');
		await expect(plan.dialog).toContainText('Spoiler hidden');
		await expectMasked(plan.dialog);
		await shot('spoilers-preview-hidden');
		await plan.dialog.getByRole('button', { name: 'Cancel' }).click();
	});

	await test.step('shown on request', async () => {
		await wiki.open();
		await wiki.showSpoilers(true);
		await wiki.close();
		await expect(plan.goals).toHaveText(/Example Ring/);
		await plan.switchTo('By hand');
		await expect(plan.choice('Example Torch')).toHaveText('Auto: Example Plasma');
	});
});

test('names no spoiler in the plan tree, its menu, details or search', async ({
	page,
	scenario,
	shot
}) => {
	const plan = new PlanPage(page);
	const tree = page.getByRole('application', { name: 'Research tree' });
	const secret = /Example Ring|E2eRing/;
	const text = () => page.locator('body').evaluate((el) => el.outerHTML);
	/** What was written on canvases since the last call. */
	const drawn = () =>
		page.evaluate(() => (globalThis as unknown as { drawn: string[] }).drawn.splice(0).join('\n'));
	const redraw = () => page.getByRole('button', { name: 'Fit tree' }).click();
	await page.addInitScript(() => {
		const drawn: string[] = [];
		Object.assign(globalThis, { drawn });
		const { fillText } = CanvasRenderingContext2D.prototype;
		CanvasRenderingContext2D.prototype.fillText = function (...args) {
			drawn.push(args[0]);
			return fillText.apply(this, args);
		};
	});
	scenario.spoilers.add(RING);
	scenario.seedImported(SAVE_A.path, [RING]);

	await test.step('the sandbox tree names everything', async () => {
		await page.goto('/');
		await expect.poll(drawn).toContain('Example Ring');
	});

	await test.step('card, hover card, announcement and details', async () => {
		await plan.show();
		await page.getByRole('main').getByRole('button', { name: NAME }).click();
		await expect(plan.goals).toHaveText(/Spoiler hidden/);
		await expect.poll(drawn).toContain('Hidden');
		await redraw();
		await tree.hover();
		await expect(page.locator('main [data-slot="card-title"]')).toHaveText('Hidden research');
		await shot('spoilers-tree-hidden');
		await tree.click();
		await expect(plan.treeSummary).toContainText('Hidden research');
		await expect(page.getByRole('button', { name: 'Enable spoilers' })).toBeVisible();
		await redraw();
		expect(await text()).not.toMatch(secret);
		expect(await drawn()).not.toMatch(secret);
		await shot('spoilers-details-hidden');
	});

	await test.step('menu', async () => {
		await tree.press('Shift+F10');
		await expect(page.getByRole('menu')).toContainText('Hidden research');
		expect(await text()).not.toMatch(secret);
		await page.keyboard.press('Escape');
	});

	await test.step('search', async () => {
		await page.getByRole('button', { name: 'Search entities' }).click();
		await page.getByRole('combobox', { name: 'Search entities' }).fill('Example');
		await expect(page.getByRole('option')).toHaveCount(5);
		await expect(page.getByRole('option', { name: secret })).toHaveCount(0);
		await page.keyboard.press('Escape');
	});

	await test.step('shown on request', async () => {
		await page.getByRole('button', { name: 'Enable spoilers' }).click();
		await expect(plan.treeSummary).toContainText('Example Ring');
		await expect(page.getByRole('heading', { name: 'Example Ring', exact: true })).toBeVisible();
		await redraw();
		await expect.poll(drawn).toContain('Example Ring');
	});
});
