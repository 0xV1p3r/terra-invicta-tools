// A campaign imported from one save, updated from a later one, and restored.
import { expect, test } from './harness/test.ts';
import { PlanPage } from './plan-page.ts';
import { RING, TORCH } from './scenario/research.ts';
import { SAVE_A, SAVE_B, SAVE_DIR, SAVE_OLD, SAVE_OTHER } from './scenario/saves.ts';

const NAME = `Example ${SAVE_A.link.gameDate}`;

test('previews, applies and undoes an update from a second save', async ({
	page,
	scenario,
	shot
}) => {
	const plan = new PlanPage(page);
	const { dialog, panel } = plan;
	const recent = dialog.getByRole('list', { name: 'Recent saves' });
	await plan.open();

	await test.step('import the first save', async () => {
		scenario.pickedFile = SAVE_A.path;
		await page.getByRole('button', { name: 'Import from save…' }).click();
		await expect(panel).toContainText(`From save · ${SAVE_A.link.gameDate}`);
		await plan.addGoal('Example Ring');
	});
	const imported = scenario.stored(NAME);

	/** Plan, details and tree agree that Ring waits for the game to unlock it. */
	const expectBlocked = async () => {
		await expect(plan.next).toHaveCount(0);
		await expect(panel).toContainText('No step is ready');
		await expect(panel).toContainText('Unlock unknown');
		await expect(panel).toContainText('the save has not unlocked it');
		await plan.expectTotals('0', '500');
		await expect(plan.status).toContainText('Unlock unknown');
		await expect(plan.treeSummary).toContainText('Unlock unknown');
	};
	await test.step('the goal is blocked', async () => {
		await expectBlocked();
		await shot('save-blocked');
	});

	await test.step('a save of another faction is refused', async () => {
		await plan.menu('Choose another save…');
		await expect(recent.getByRole('listitem')).toHaveCount(4);
		const other = recent.getByRole('button', { name: /OtherFaction\.gz/ });
		await expect(other).toBeDisabled();
		await expect(other).toContainText('not the campaign');
		await shot('save-recent');
		// Past the list, through the file picker.
		scenario.pickedFile = SAVE_OTHER.path;
		await dialog.getByRole('button', { name: 'Browse…' }).click();
		await expect(dialog.getByRole('alert')).toContainText('This save is a');
		await expect(dialog.getByRole('alert')).toContainText('The campaign is unchanged.');
		await dialog.getByRole('button', { name: 'Choose another save…' }).click();
	});

	await test.step('previewing and cancelling changes nothing', async () => {
		await recent.getByRole('button', { name: /Second\.gz/ }).click();
		await expect(dialog).toContainText(SAVE_A.link.gameDate);
		await expect(dialog).toContainText(SAVE_B.link.gameDate);
		await expect(dialog.getByRole('group').filter({ hasText: 'Newly completed' })).toContainText(
			'Example Laser'
		);
		await expect(
			dialog.getByRole('group').filter({ hasText: 'Newly available projects' })
		).toContainText('Example Ring');
		await expect(dialog).toContainText('0 → 120 RP');
		await shot('save-preview');
		await dialog.getByRole('button', { name: 'Cancel' }).click();
		await expect(dialog).toBeHidden();
		await expectBlocked();
		expect(scenario.stored(NAME)).toEqual(imported);
	});

	await test.step('a failed write keeps the preview to retry', async () => {
		await plan.menu('Choose another save…');
		await recent.getByRole('button', { name: /Second\.gz/ }).click();
		scenario.backend.failNext('save_campaign', 'Could not save the campaign: disk full');
		await dialog.getByRole('button', { name: 'Update campaign' }).click();
		await expect(dialog.getByRole('alert')).toContainText('disk full');
		expect(scenario.stored(NAME)).toEqual(imported);
	});

	const expectReady = async () => {
		await expect(plan.next).toHaveText(/Example Ring/);
		await plan.expectTotals('0', '380');
	};
	await test.step('apply', async () => {
		await dialog.getByRole('button', { name: 'Update campaign' }).click();
		await expect(dialog).toBeHidden();
		await expect(panel).toContainText(`From save · ${SAVE_B.link.gameDate}`);
		await expectReady();
		await expect(plan.status).toContainText('Prerequisites met');
		await expect(plan.status).not.toContainText('Unlock unknown');
		await expect(plan.treeSummary).toContainText('Prerequisites met');
		await expect(plan.treeSummary).not.toContainText('Unlock unknown');
		expect(scenario.stored(NAME)).toMatchObject({
			id: imported.id,
			goals: [RING],
			save: { path: SAVE_B.path },
			previous: { save: { path: SAVE_A.path } }
		});
	});

	await test.step('undo after a restart', async () => {
		await page.reload();
		await plan.show();
		await expectReady();
		await plan.menu('Undo last save update…');
		await expect(dialog).toContainText('Undo the last save update');
		await expect(
			dialog.getByRole('group').filter({ hasText: 'No longer completed' })
		).toContainText('Example Laser');
		await shot('save-undo');
		await dialog.getByRole('button', { name: 'Undo update' }).click();
		await expect(dialog).toBeHidden();
		await expect(panel).toContainText(`From save · ${SAVE_A.link.gameDate}`);
		await plan.select('Example Ring');
		await expectBlocked();
		expect(scenario.stored(NAME)).toMatchObject({
			completed: imported.completed,
			goals: imported.goals,
			save: imported.save,
			previous: null
		});
	});

	// Every read of the save folder went through the commands above, on the scripted folder.
	expect(new Set(scenario.backend.callsOf('recent_saves').map((c) => c.dir))).toEqual(
		new Set([SAVE_DIR])
	);
});

test('an older save has to be confirmed', async ({ page, scenario }) => {
	const plan = new PlanPage(page);
	scenario.seedImported(SAVE_A.path, [RING]);
	await plan.open();
	await page.getByRole('main').getByRole('button', { name: NAME }).click();
	await plan.menu('Choose another save…');
	await plan.dialog.getByRole('button', { name: /Older\.gz/ }).click();
	await expect(plan.dialog).toContainText('Its in-game date is before the current save.');
	await expect(plan.dialog).toContainText('1 completion in the campaign is missing from it.');
	const replace = plan.dialog.getByRole('button', { name: 'Replace progress' });
	await expect(replace).toBeDisabled();
	await plan.dialog.getByRole('checkbox').check();
	await replace.click();
	await expect(plan.dialog).toBeHidden();
	await plan.expectTotals('300', '500');
	expect(scenario.stored(NAME).save?.path).toBe(SAVE_OLD.path);
});

test('a missing linked save can be replaced by another file', async ({ page, scenario }) => {
	const plan = new PlanPage(page);
	const linked = scenario.seedImported(SAVE_A.path, [RING]);
	await plan.open();
	await page.getByRole('main').getByRole('button', { name: NAME }).click();
	scenario.backend.failNext('preview_save', `There is no save at ${SAVE_A.path}`);
	await page.getByRole('button', { name: 'Update from save' }).click();
	await expect(plan.dialog.getByRole('alert')).toContainText('There is no save at');
	expect(scenario.stored(NAME)).toEqual(linked);
	await plan.dialog.getByRole('button', { name: 'Choose another save…' }).click();
	await expect(plan.dialog.getByRole('button', { name: /Second\.gz/ })).toBeEnabled();
});

test("switching campaigns never shows another campaign's totals", async ({ page, scenario }) => {
	const plan = new PlanPage(page);
	const manual = scenario.seedManual('By hand', [TORCH]);
	const imported = scenario.seedImported(SAVE_A.path, [RING]);
	await plan.open();
	await page.getByRole('main').getByRole('button', { name: 'By hand' }).click();
	await plan.expectTotals('500', '1k');

	// While the other plan is worked out, nothing of the first one is left.
	const slow = scenario.backend.hold('get_plan', ({ campaign }) => campaign.id === imported.id);
	await plan.switchTo(NAME);
	await slow.arrived;
	await expect(plan.panel).toContainText(NAME);
	await expect(plan.panel).toContainText('Planning…');
	await expect(plan.panel).not.toContainText(/Techs \d|Projects \d|Example Torch/);

	// Its answer comes after switching back: it is dropped.
	await plan.switchTo('By hand');
	await plan.expectTotals('500', '1k');
	slow.release();
	await expect.poll(() => scenario.backend.settled('get_plan')).toBe(true);
	await plan.expectTotals('500', '1k');
	await expect(plan.goals).toHaveText(/Example Torch/);

	await plan.switchTo(NAME);
	await plan.expectTotals('0', '500');
	await expect(plan.goals).toHaveText(/Example Ring/);
	expect(scenario.stored('By hand')).toEqual(manual);
	expect(scenario.stored(NAME)).toEqual(imported);
});
