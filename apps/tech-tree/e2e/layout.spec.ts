// The planner with a long localized name, at each window size (see `playwright.config.ts`): the
// screenshots are for people to look at, the checks catch text that sticks out.
import { expect, expectFits, test } from './harness/test.ts';
import { PlanPage } from './plan-page.ts';
import { nameOf, RING, TORCH } from './scenario/research.ts';
import { SAVE_A } from './scenario/saves.ts';
import { WikiPage } from './wiki-page.ts';

const LONG = nameOf(RING, 'de');
const PANEL = 'aside[aria-label="Research plan"]';

test.beforeEach(async ({ page }) => {
	await page.addInitScript(() =>
		localStorage.setItem(
			'ti-tech-tree:scope',
			JSON.stringify({ scenario: null, faction: null, lang: 'de' })
		)
	);
});

test('choice selector with a long name', async ({ page, scenario, shot }) => {
	const plan = new PlanPage(page);
	scenario.seedManual('Lange Namen', [TORCH, RING]);
	await plan.open();
	await page.getByRole('main').getByRole('button', { name: 'Lange Namen' }).click();
	await expect(plan.goals.last()).toContainText(LONG);
	await plan.choice(nameOf(TORCH, 'de')).click();
	await expect(page.getByRole('option')).toHaveCount(3);
	await expectFits(page, `${PANEL}, [role="listbox"]`);
	await shot('long-name-choice');
});

test('a long name leaves room for why it is blocked', async ({ page, scenario }) => {
	const plan = new PlanPage(page);
	scenario.seedImported(SAVE_A.path, [RING]);
	await plan.open();
	await page
		.getByRole('main')
		.getByRole('button', { name: /Example/ })
		.click();
	await expect(plan.panel).toContainText('No step is ready');
	// Exactly: the icon's text for screen readers says more, and is never in view.
	const status = plan.panel.getByText('Unlock unknown', { exact: true }).first();
	await expect(status).toBeInViewport({ ratio: 1 });
});

test('a long spoiler name shows only once spoilers do', async ({ page, scenario, shot }) => {
	const plan = new PlanPage(page);
	const wiki = new WikiPage(page);
	scenario.spoilers.add(RING);
	scenario.seedImported(SAVE_A.path, [RING]);
	await plan.open();
	await page
		.getByRole('main')
		.getByRole('button', { name: /Example/ })
		.click();
	const status = plan.panel.getByText('Unlock unknown', { exact: true }).first();

	await expect(plan.goals).toHaveText(/Spoiler hidden/);
	await expect(status).toBeInViewport({ ratio: 1 });
	expect(await plan.panel.evaluate((el) => el.outerHTML)).not.toContain(LONG);
	// The chip says why, in a tooltip that isn't cut off by the panel.
	await plan.goals.getByText('Spoiler hidden').hover();
	const tooltip = page.locator('[data-slot="tooltip-content"]');
	await expect(tooltip).toContainText('Enable spoilers');
	await expect(tooltip).toBeInViewport({ ratio: 1 });
	await expect(tooltip).not.toContainText(LONG);
	await expectFits(page, PANEL);
	await shot('long-name-spoiler-hidden');

	await wiki.open();
	await wiki.showSpoilers(true);
	await wiki.close();
	await expect(plan.goals).toContainText(LONG);
	await expect(status).toBeInViewport({ ratio: 1 });
	await expectFits(page, PANEL);
});

test('blocked plan, preview and undo with a long name', async ({ page, scenario, shot }) => {
	const plan = new PlanPage(page);
	scenario.seedImported(SAVE_A.path, [RING]);
	await plan.open();
	await page
		.getByRole('main')
		.getByRole('button', { name: /Example/ })
		.click();
	await plan.select(LONG);
	await expect(plan.panel).toContainText('No step is ready');
	await expectFits(page, PANEL);
	await shot('long-name-blocked');

	await plan.menu('Choose another save…');
	await plan.dialog.getByRole('button', { name: /Second\.gz/ }).click();
	await expect(plan.dialog).toContainText(LONG);
	await expectFits(page, '[role="dialog"]');
	await shot('long-name-preview');
	await plan.dialog.getByRole('button', { name: 'Update campaign' }).click();
	await expect(plan.dialog).toBeHidden();

	await page.getByRole('button', { name: /^Campaign: / }).click();
	await expect(page.getByRole('menuitem', { name: 'Undo last save update…' })).toBeVisible();
	await shot('long-name-undo-action');
	await page.getByRole('menuitem', { name: 'Undo last save update…' }).click();
	await expect(plan.dialog).toContainText(LONG);
	await expectFits(page, '[role="dialog"]');
	await shot('long-name-undo');
});
