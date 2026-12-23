// From comparing equipment to research goals and back, on invented items and research
// (`src/lib/mock/equipment-items.ts`).
import { EquipmentPage } from './equipment-page.ts';
import { expect, expectFits, test } from './harness/test.ts';
import { PlanPage } from './plan-page.ts';
import { LASER, PLASMA, RING, TORCH } from './scenario/research.ts';
import { SAVE_A } from './scenario/saves.ts';
import { WikiPage } from './wiki-page.ts';

const SPARK = 'Example Spark Drive';
const TORCH_DRIVE = 'Example Torch Drive';
const EMBER = 'Example Ember Drive';
const RING_DRIVE = 'Example Ring Drive with an Uncommonly Long Descriptive Name';
const REACTOR = 'Example Ring Reactor';
const IMPORTED = `Example ${SAVE_A.link.gameDate}`;

test('compares three drives, plans one and returns to see it planned', async ({
	page,
	scenario,
	shot
}) => {
	const equipment = new EquipmentPage(page);
	const plan = new PlanPage(page);
	const wiki = new WikiPage(page);
	const { dialog, comparison } = equipment;
	const empty = scenario.seedManual('By hand', []);
	await equipment.open('By hand');

	await test.step('browse, search and filter', async () => {
		await expect(equipment.names).toHaveCount(7);
		await expect(equipment.row(TORCH_DRIVE)).toContainText('1.5k');
		await expect(equipment.row(RING_DRIVE)).toContainText('Unknown');
		await shot('equipment-table');

		// Accents and case don't matter.
		await equipment.search.fill('ELAN');
		await expect(equipment.names).toHaveText(['Example Élan Drive']);
		await expect(equipment.row('Example Élan Drive')).toContainText('Other factions only');
		await equipment.search.fill('no such drive');
		await expect(equipment.main).toContainText('No drives match the filters.');
		await shot('equipment-no-match');
		await equipment.main.getByRole('button', { name: 'Reset filters' }).last().click();
		await expect(equipment.names).toHaveCount(7);
	});

	await test.step('sort: missing values last, both ways', async () => {
		const header = equipment.table().getByRole('columnheader', { name: /^Exhaust velocity/ });
		await header.getByRole('button').click();
		await expect(header).toHaveAttribute('aria-sort', 'descending');
		await expect(equipment.names.first()).toHaveText('Example Quiet Drive');
		await expect(equipment.names.last()).toHaveText('Example Typo Drive');
		await header.getByRole('button').click();
		await expect(header).toHaveAttribute('aria-sort', 'ascending');
		await expect(equipment.names.first()).toHaveText(SPARK);
		await expect(equipment.names.last()).toHaveText('Example Typo Drive');
	});

	await test.step('pin three, one of them filtered out again', async () => {
		await equipment.pin(SPARK, TORCH_DRIVE, RING_DRIVE);
		await equipment.filter('Propellant', 'Water');
		await expect(equipment.pinBox(TORCH_DRIVE)).toBeHidden();
		await expect(equipment.pins.getByRole('listitem')).toHaveText([SPARK, TORCH_DRIVE, RING_DRIVE]);
		await equipment.compare();
	});

	await test.step('side by side', async () => {
		await expect(comparison.getByRole('columnheader')).toHaveCount(3 + 3); // and three groups
		await expect(equipment.compared('Thrust')).toHaveText([/^900/, /^120/, /^50/]);
		// A known zero is not the same as no data.
		await expect(equipment.compared('Required power')).toHaveText([/^0/, /^3/, /^Unknown/]);
		await expect(equipment.compared('Status')).toHaveText([
			/No research needed/,
			/Example Torch/,
			/Example Ring/
		]);
		await expect(equipment.compared('Additional research')).toHaveText([
			/^\s*0 RP/,
			/1,500 RP.*Techs 500 · Projects 1,000.*3\s+steps, 1 with a choice/s,
			/900 RP.*Techs 400 · Projects 500.*3\s+steps/s
		]);
		await shot('equipment-comparison');
	});

	await test.step('read about one in the wiki and come back', async () => {
		await comparison.getByRole('button', { name: `Open ${TORCH_DRIVE} in the wiki` }).click();
		await expect(wiki.heading(`${TORCH_DRIVE} x1`)).toBeVisible();
		await expect(wiki.dialog.getByRole('definition').first()).toHaveText('120000 N');
		await wiki.dialog.getByRole('button', { name: /^(.+ icon )?Example Torch$/ }).click();
		await expect(wiki.heading('Example Torch')).toBeVisible();
		await wiki.close();
		await expect(comparison).toBeVisible();
	});

	await test.step('preview with Auto and a power plant', async () => {
		await equipment.plan(TORCH_DRIVE);
		const add = dialog.getByRole('button', { name: 'Add to By hand' });
		await expect(dialog).toContainText('choose one');
		await expect(add).toBeDisabled();
		await equipment.expectChange('+500', '+1k', '+3');
		await expectFits(page, '[role="dialog"]');
		await shot('equipment-preview');

		await equipment.route('Auto: Example Plasma').click();
		await expect(add).toBeEnabled();
		await dialog.getByRole('checkbox', { name: new RegExp(REACTOR) }).click();
		await equipment.expectChange('+800', '+1.5k', '+5');
		expect(scenario.stored('By hand')).toEqual(empty);
		await shot('equipment-preview-with-reactor');
		await add.click();
		await expect(dialog).toContainText('Added to the plan');
		expect(scenario.stored('By hand')).toMatchObject({ goals: [TORCH, RING], picks: [] });
		expect(scenario.backend.callsOf('save_campaign')).toHaveLength(1);
	});

	await test.step('the plan is what the preview said', async () => {
		await dialog.getByRole('button', { name: 'View plan' }).click();
		await expect(plan.goals).toHaveText([/Example Torch/, /Example Ring/]);
		await plan.expectTotals('800', '1.5k');
		await shot('equipment-plan');
	});

	await test.step('back in the comparison, up to date', async () => {
		await page.getByRole('button', { name: 'Back to comparison' }).click();
		await expect(comparison).toBeVisible();
		await expect(equipment.compared('Status')).toHaveText([
			/No research needed/,
			/Goal\s*Example Torch/,
			/Goal\s*Example Ring/
		]);
		await expect(equipment.compared('Additional research')).toHaveText([
			/^\s*0 RP/,
			/^\s*0 RP/,
			/^\s*0 RP/
		]);
		await shot('equipment-returned');

		// The table is as it was left, too. Another drive of the same project is planned with it.
		// The pointer rests on the toolbar, whose tooltip covers the button.
		await page.mouse.move(600, 500);
		await page.getByRole('button', { name: 'All drives' }).click();
		await expect(equipment.names).toHaveText([SPARK, EMBER, 'Example Typo Drive']);
		await expect(equipment.row(EMBER)).toContainText('Goal');
	});
});

test('plans the route the player picks', async ({ page, scenario, shot }) => {
	const equipment = new EquipmentPage(page);
	const plan = new PlanPage(page);
	const { dialog } = equipment;
	const empty = scenario.seedManual('By hand', []);
	await equipment.open('By hand');
	await equipment.plan(TORCH_DRIVE);
	await equipment.route('Example Laser').click();
	await equipment.expectChange('+700', '+1k', '+3');
	await dialog.getByRole('checkbox', { name: new RegExp(REACTOR) }).click();
	await equipment.expectChange('+1k', '+1.5k', '+5');
	await shot('equipment-preview-laser');

	await test.step('cancelling changes nothing', async () => {
		await dialog.getByRole('button', { name: 'Cancel' }).click();
		await expect(dialog).toBeHidden();
		expect(scenario.stored('By hand')).toEqual(empty);
	});

	await equipment.plan(TORCH_DRIVE);
	await equipment.route('Example Laser').click();
	await dialog.getByRole('checkbox', { name: new RegExp(REACTOR) }).click();
	await equipment.expectChange('+1k', '+1.5k', '+5');

	await test.step('a failed write can be tried again', async () => {
		scenario.backend.failNext('save_campaign', 'Could not save the campaign: disk full');
		await dialog.getByRole('button', { name: 'Add to By hand' }).click();
		await expect(dialog.getByRole('alert')).toContainText('disk full');
		await expect(dialog.getByRole('alert')).toBeInViewport({ ratio: 1 });
		await expect(dialog.getByRole('alert')).toContainText('The campaign is unchanged.');
		await shot('equipment-not-saved');
		expect(scenario.stored('By hand')).toEqual(empty);
		await dialog.getByRole('button', { name: 'Add to By hand' }).click();
	});

	await dialog.getByRole('button', { name: 'View plan' }).click();
	await expect(plan.choice('Example Torch')).toHaveText('Example Laser');
	await plan.expectTotals('1k', '1.5k');
	expect(scenario.stored('By hand')).toMatchObject({
		goals: [TORCH, RING],
		picks: [{ node: TORCH, group: 0, option: LASER }]
	});
	await page.getByRole('button', { name: 'Back to equipment' }).click();
	await expect(equipment.row(TORCH_DRIVE)).toContainText('Goal');
});

test('replans a goal on another route, for a campaign chosen on the way', async ({
	page,
	scenario
}) => {
	const equipment = new EquipmentPage(page);
	const plan = new PlanPage(page);
	const { dialog } = equipment;
	scenario.seedManual('By hand', [TORCH]);
	await equipment.open();

	// Without a campaign the page says nothing about research left.
	await expect(equipment.campaign).toHaveAccessibleName(/Without a campaign/);
	await expect(equipment.table().getByRole('columnheader', { name: 'Unlocked by' })).toBeVisible();
	await expect(equipment.table().getByRole('columnheader', { name: /RP/ })).toHaveCount(0);

	await equipment.plan(TORCH_DRIVE);
	await dialog.getByRole('button', { name: /^By hand/ }).click();
	await expect(dialog).toContainText('Its project is a goal already.');
	await expect(dialog.getByRole('button', { name: 'View plan' })).toBeVisible();

	await equipment.route('Example Laser').click();
	await equipment.expectChange('+200', '±0', '±0');
	await expect(dialog).toContainText('No longer needed');
	await dialog.getByRole('checkbox', { name: new RegExp(REACTOR) }).click();
	await equipment.expectChange('+500', '+500', '+2');
	await dialog.getByRole('button', { name: 'Add to By hand' }).click();
	await dialog.getByRole('button', { name: 'View plan' }).click();
	await plan.expectTotals('1k', '1.5k');
	await expect(plan.choice('Example Torch')).toHaveText('Example Laser');
	expect(scenario.stored('By hand').goals).toEqual([TORCH, RING]);
});

test("starts from the campaign's own choice, which outlives its goal", async ({
	page,
	scenario,
	shot
}) => {
	const equipment = new EquipmentPage(page);
	const plan = new PlanPage(page);
	const { dialog } = equipment;
	scenario.seedManual('By hand', [TORCH]);
	await plan.open();
	await page.getByRole('main').getByRole('button', { name: 'By hand' }).click();
	await plan.choose('Example Torch', 'Example Laser');
	await plan.expectTotals('700', '1k');
	await plan.goals.getByRole('button', { name: 'Remove goal' }).click();
	await expect(plan.goals).toHaveCount(0);
	const picked = [{ node: TORCH, group: 0, option: LASER }];
	expect(scenario.stored('By hand')).toMatchObject({ goals: [], picks: picked });

	await test.step('kept unless another is picked', async () => {
		await equipment.show();
		await equipment.plan(TORCH_DRIVE);
		await expect(equipment.route('Example Laser')).toBeChecked();
		await expect(equipment.route('Auto')).toHaveCount(0);
		await expect(dialog).toContainText('own choice. It stays unless you pick another.');
		await equipment.expectChange('+700', '+1k', '+3');
		await expect(dialog.getByRole('button', { name: 'Add to By hand' })).toBeEnabled();
	});

	await test.step('replaced', async () => {
		await equipment.route('Example Plasma').click();
		await expect(dialog).toContainText('own choice, Example Laser.');
		await equipment.expectChange('+500', '+1k', '+3');
		await shot('equipment-saved-choice');
		await dialog.getByRole('button', { name: 'Add to By hand' }).click();
		await dialog.getByRole('button', { name: 'View plan' }).click();
		await plan.expectTotals('500', '1k');
		await expect(plan.choice('Example Torch')).toHaveText('Example Plasma');
		expect(scenario.stored('By hand')).toMatchObject({
			goals: [TORCH],
			picks: [{ node: TORCH, group: 0, option: PLASMA }]
		});
	});

	await test.step('and back again, with a power plant', async () => {
		await page.getByRole('button', { name: 'Back to equipment' }).click();
		// A goal's row has nothing left to plan. Without a campaign on the page, any item has.
		await expect(equipment.row(TORCH_DRIVE)).toContainText('Goal');
		await expect(
			equipment.row(TORCH_DRIVE).getByRole('button', { name: /^Plan research/ })
		).toHaveCount(0);
		await equipment.choose('Without a campaign');
		await equipment.plan(TORCH_DRIVE);
		await dialog.getByRole('button', { name: /^By hand/ }).click();
		await expect(equipment.route('Example Plasma')).toBeChecked();
		await equipment.route('Example Laser').click();
		await dialog.getByRole('checkbox', { name: new RegExp(REACTOR) }).click();
		await equipment.expectChange('+500', '+500', '+2');
		await dialog.getByRole('button', { name: 'Add to By hand' }).click();
		await dialog.getByRole('button', { name: 'View plan' }).click();
		await plan.expectTotals('1k', '1.5k');
		expect(scenario.stored('By hand')).toMatchObject({ goals: [TORCH, RING], picks: picked });
	});
});

test('switching campaigns keeps the pins and never mixes up distances', async ({
	page,
	scenario
}) => {
	const equipment = new EquipmentPage(page);
	const manual = scenario.seedManual('By hand', []);
	const imported = scenario.seedImported(SAVE_A.path, []);
	await equipment.open('By hand');
	await equipment.pin(TORCH_DRIVE, RING_DRIVE);
	await equipment.compare();
	const research = equipment.compared('Additional research');
	await expect(research).toHaveText([/1,500 RP/, /900 RP/]);

	const slow = scenario.backend.hold(
		'get_equipment',
		({ context, query }) =>
			context.kind === 'campaign' && context.campaign.id === imported.id && query.keys.length > 0
	);
	await equipment.choose(IMPORTED);
	await slow.arrived;
	await expect(equipment.main).not.toContainText(/1,500 RP|900 RP/);
	// Its answer comes after switching back: it is dropped.
	await equipment.choose('By hand');
	await expect(research).toHaveText([/1,500 RP/, /900 RP/]);
	slow.release();
	await expect.poll(() => scenario.backend.settled('get_equipment')).toBe(true);
	await expect(research).toHaveText([/1,500 RP/, /900 RP/]);

	await equipment.choose(IMPORTED);
	await expect(research).toHaveText([/1,000 RP/, /500 RP/]);
	await expect(equipment.compared('Status').last()).toContainText('Unlock unknown');
	await equipment.choose('Without a campaign');
	await expect(research).toHaveCount(0);
	await expect(equipment.compared('Unlocked by')).toHaveText([/Example Torch/, /Example Ring/]);
	expect(scenario.stored('By hand')).toEqual(manual);
	expect(scenario.stored(IMPORTED)).toEqual(imported);
});

test('a save update refreshes what research is left', async ({ page, scenario }) => {
	const equipment = new EquipmentPage(page);
	const plan = new PlanPage(page);
	scenario.seedImported(SAVE_A.path, []);
	await equipment.open(IMPORTED);
	await equipment.plan(TORCH_DRIVE);
	await equipment.expectChange('±0', '+1k', '+1');
	await equipment.dialog.getByRole('button', { name: `Add to ${IMPORTED}` }).click();
	await equipment.dialog.getByRole('button', { name: 'Back to the table' }).click();
	await expect(equipment.row(RING_DRIVE)).toContainText('Unlock unknown');
	await expect(equipment.row(RING_DRIVE)).toContainText('500');

	await plan.show();
	await plan.expectTotals('0', '1k');
	await plan.menu('Choose another save…');
	await plan.dialog.getByRole('button', { name: /Second\.gz/ }).click();
	await plan.dialog.getByRole('button', { name: 'Update campaign' }).click();
	await expect(plan.dialog).toBeHidden();

	await equipment.show();
	await expect(equipment.row(RING_DRIVE)).toContainText('Prerequisites met');
	await expect(equipment.row(RING_DRIVE)).toContainText('380');
	await expect(equipment.row(TORCH_DRIVE)).toContainText('Goal');
});

test('spoilers stay hidden until asked for, pinned ones too', async ({ page, scenario, shot }) => {
	const equipment = new EquipmentPage(page);
	const wiki = new WikiPage(page);
	const PHANTOM = 'Example Phantom Drive';
	const setSpoilers = async (on: boolean) => {
		await wiki.open();
		await wiki.showSpoilers(on);
		await wiki.close();
	};
	scenario.seedManual('By hand', []);
	await equipment.open('By hand');
	await expect(equipment.row('Example Quiet Drive')).toContainText('Unlock hidden');
	await expect(page.locator('body')).not.toContainText(/Phantom|Hush/);

	await setSpoilers(true);
	await expect(equipment.row(PHANTOM)).toContainText('Not for this faction');
	await expect(equipment.row('Example Quiet Drive')).toContainText('Not researchable');
	await equipment.pin(TORCH_DRIVE, PHANTOM);
	await equipment.compare();

	await setSpoilers(false);
	const header = equipment.comparison.getByRole('columnheader', { name: /Hidden item/ });
	await expect(header).toContainText('It stays pinned for when it is back.');
	await expect(page.locator('body')).not.toContainText(/Phantom|Hush/);
	expect(await page.content()).not.toMatch(/Phantom|Hush/);
	await shot('equipment-spoiler-hidden');

	await setSpoilers(true);
	await expect(equipment.comparison).toContainText(PHANTOM);
});

test('works from the keyboard', async ({ page, scenario }) => {
	const equipment = new EquipmentPage(page);
	const { dialog } = equipment;
	const press = (key: string) => page.keyboard.press(key);
	scenario.seedManual('By hand', []);
	await equipment.open('By hand');

	await equipment.pinBox(SPARK).focus();
	await press('Space');
	await press('ArrowDown');
	await expect(equipment.pinBox(TORCH_DRIVE)).toBeFocused();
	await press('Space');
	await press('Tab');
	await expect(
		equipment.row(TORCH_DRIVE).getByRole('button', { name: TORCH_DRIVE }).first()
	).toBeFocused();

	// Opening and leaving the preview returns to the button.
	await press('Tab');
	const planButton = equipment.row(TORCH_DRIVE).getByRole('button', { name: /^Plan research/ });
	await expect(planButton).toBeFocused();
	await press('Enter');
	await expect(dialog).toContainText('choose one');
	await press('Escape');
	await expect(dialog).toBeHidden();
	await expect(planButton).toBeFocused();

	await equipment.pins.getByRole('button', { name: 'Compare 2' }).focus();
	await press('Enter');
	await expect(page.getByRole('heading', { name: 'Compare drives' })).toBeFocused();

	await equipment.comparison.getByRole('button', { name: /^Plan research/ }).focus();
	await press('Enter');
	await equipment.route('Auto').focus();
	await press('Space');
	await expect(equipment.route('Auto')).toBeChecked();
	const add = dialog.getByRole('button', { name: 'Add to By hand' });
	await expect(add).toBeEnabled();
	await add.focus();
	await press('Enter');
	await expect(dialog).toContainText('Added to the plan');
	expect(scenario.stored('By hand').goals).toEqual([TORCH]);
	await dialog.getByRole('button', { name: 'Back to the comparison' }).focus();
	await press('Enter');
	await expect(equipment.compared('Status').last()).toContainText('Goal');

	await page.getByRole('button', { name: 'All drives' }).focus();
	await press('Enter');
	await expect(page.getByRole('heading', { name: 'Drives', exact: true })).toBeFocused();
});

// Below the app's smallest window: what zooming in does to the layout.
test('fits a narrow window', async ({ page, scenario, shot }) => {
	const equipment = new EquipmentPage(page);
	await page.setViewportSize({ width: 760, height: 620 });
	scenario.seedManual('By hand', []);
	await equipment.open('By hand');
	await equipment.pin(SPARK, TORCH_DRIVE, RING_DRIVE);
	await expectFits(page, 'main');
	await shot('narrow-table');

	await equipment.compare();
	await expectFits(page, 'main');
	await shot('narrow-comparison');
	await equipment.plan(TORCH_DRIVE);
	await expectFits(page, '[role="dialog"]');
	await expect(equipment.dialog.getByRole('button', { name: 'Add to By hand' })).toBeInViewport();
	await shot('narrow-preview');
	await equipment.dialog.getByRole('button', { name: 'Cancel' }).click();

	await page.getByRole('button', { name: 'All drives' }).click();
	await page.getByRole('combobox', { name: 'Category: Drives' }).click();
	await page.getByRole('option', { name: 'Hab modules' }).click();
	await expect(equipment.table('Hab modules')).toContainText('Example Ring Lab');
	await expectFits(page, 'main');
});

test('explains what cannot be planned, and recovers from errors', async ({ page, scenario }) => {
	const equipment = new EquipmentPage(page);
	scenario.seedManual('By hand', []);
	// Any one of the drives' requests.
	scenario.backend.failNext('get_equipment', 'The equipment data is damaged');
	await equipment.open();
	await expect(equipment.main.getByRole('alert')).toContainText('Could not load drives.');
	await expect(equipment.main.getByRole('alert')).toContainText('damaged');
	await equipment.main.getByRole('button', { name: 'Retry' }).click();
	await expect(equipment.names).toHaveCount(7);

	await equipment.choose('By hand');
	const typo = equipment.row('Example Typo Drive');
	await expect(typo).toContainText('Unlock unknown');
	for (const name of ['Example Typo Drive', 'Example Élan Drive', 'Example Quiet Drive', SPARK])
		await expect(equipment.row(name).getByRole('button', { name: /^Plan/ })).toHaveCount(0);

	scenario.backend.failNext('preview_goals', 'The research data is damaged');
	await equipment.plan(TORCH_DRIVE);
	await expect(equipment.dialog.getByRole('alert')).toContainText('No preview');
	await equipment.dialog.getByRole('button', { name: 'Preview again' }).click();
	await expect(equipment.dialog).toContainText('choose one');
});

test('has a table and a comparison for every category', async ({ page, scenario, shot }) => {
	const equipment = new EquipmentPage(page);
	const nav = page.getByRole('navigation', { name: 'Equipment categories' });
	scenario.seedManual('By hand', []);
	await equipment.open('By hand');
	const items: Record<string, [string, string]> = {
		'Power plants': ['Example Starter Plant', REACTOR],
		Radiators: ['Example Fin', 'Example Ring Radiator'],
		Batteries: ['Example Cell', 'Example Torch Capacitor'],
		Armor: ['Example Plate', 'Example Weave'],
		Lasers: ['Example Small Laser', 'Example Big Laser'],
		'Magnetic guns': ['Example Small Railgun', 'Example Big Railgun'],
		Guns: ['Example Small Autocannon', 'Example Big Autocannon'],
		Missiles: ['Example Small Missile', 'Example Big Missile'],
		'Particle weapons': ['Example Small Particle Beam', 'Example Big Particle Beam'],
		'Plasma weapons': ['Example Small Plasma Gun', 'Example Big Plasma Gun'],
		'Hab modules': ['Example Lab', 'Example Ring Lab']
	};
	for (const [category, pair] of Object.entries(items)) {
		await nav.getByRole('button', { name: new RegExp(`^${category}`) }).click();
		await expect(equipment.table(category)).toBeVisible();
		await equipment.pin(...pair);
		if (category === 'Hab modules') await shot('equipment-habs');
		await equipment.compare();
		for (const name of pair) await expect(equipment.comparison).toContainText(name);
		await expect(equipment.comparison).toContainText('Stats');
	}
	await expect(equipment.compared('Upgrade of')).toHaveText(['–', 'Example Lab']);
	await shot('equipment-habs-comparison');
});
