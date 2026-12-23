import { expect, it } from 'vitest';

import type { Campaign, EntityKey } from '../api';
import {
	createEquipmentApi,
	EQUIPMENT_CATEGORIES,
	type EquipmentContext,
	type EquipmentPage,
	type GoalPreview
} from '../equipment';
import { equipmentCall } from './equipment';
import { HUSH, LASER, LOGISTICS, PLASMA, RING, SURVEY, TORCH } from './equipment-items';

const api = createEquipmentApi(equipmentCall);
const sandbox: EquipmentContext = { kind: 'sandbox', scenario: 'S', faction: null };

const DRIVE = 'TIDriveTemplate:E2eTorchx1';
const REACTOR = 'TIPowerPlantTemplate:E2eRing';

const started = (goals: EntityKey[] = [], done: EntityKey[] = []): Campaign => ({
	id: 'c1',
	name: 'Run',
	scenario: 'S',
	faction: 'F',
	// The sample campaign of `pnpm dev` has research the script doesn't know.
	completed: ['TITechTemplate:Elsewhere', ...done].map((key) => ({ key, count: 1 })),
	goals,
	picks: [],
	save: null,
	updated: 3
});

const inCampaign = (campaign: Campaign): EquipmentContext => ({ kind: 'campaign', campaign });
const laser = { node: TORCH, group: 0, option: LASER };
const names = (page: EquipmentPage) => page.rows.map((r) => r.name.split(' ')[1]);
const keys = (steps: GoalPreview['added']) => steps.map((s) => s.entity.key);

it('has a starting and a researchable item, with every cell, in each category', async () => {
	for (const category of EQUIPMENT_CATEGORIES) {
		const { columns, rows } = await api.getEquipment('en', sandbox, category, { spoilers: true });
		const kinds = rows.map((r) => r.unlock.kind);
		expect(kinds, category).toEqual(expect.arrayContaining(['starting', 'route']));
		for (const row of rows)
			for (const { cells } of [row, ...row.variants])
				expect(cells, row.name).toHaveLength(columns.length);
	}
});

it('filters by name and facets, counting options over the other filters', async () => {
	const page = await api.getEquipment('en', sandbox, 'drive', {
		text: ' ELAN',
		facets: { driveClass: ['E2eTorch'], propellant: [] }
	});
	expect([names(page), page.total, page.visible]).toEqual([['Élan'], 1, 7]);

	const { facets } = await api.getEquipment('en', sandbox, 'drive', {
		facets: { driveClass: ['E2eTorch'] }
	});
	const counts = (key: string) =>
		facets.find((f) => f.key === key)?.options.map((o) => [o.label, o.count]);
	expect(counts('driveClass')).toEqual([
		['Example chemical', 2],
		['Example torch', 3],
		['Example exotic', 2]
	]);
	expect(counts('propellant')).toEqual([
		['Water', 1],
		['Hydrogen', 2]
	]);
});

it('sorts all rows by raw values, those without one last both ways', async () => {
	const sort = async (descending: boolean) =>
		names(await api.getEquipment('en', sandbox, 'drive', { sort: 'exhaustVelocity', descending }));
	expect(await sort(false)).toEqual(['Spark', 'Ember', 'Torch', 'Élan', 'Ring', 'Quiet', 'Typo']);
	expect(await sort(true)).toEqual(['Quiet', 'Ring', 'Élan', 'Torch', 'Ember', 'Spark', 'Typo']);

	const options = { sort: 'thrust', thrusters: 2, offset: 1, limit: 2 };
	const paged = await api.getEquipment('en', sandbox, 'drive', options);
	expect([names(paged), paged.total]).toEqual([['Ember', 'Spark'], 7]);
	expect(paged.rows[0].cells[0]).toBe(400_000);

	const byCost = { sort: 'researchCost' };
	await expect(api.getEquipment('en', sandbox, 'drive', byCost)).rejects.toContain("Can't sort");
	const page = await api.getEquipment('en', inCampaign(started()), 'drive', byCost);
	expect(names(page).slice(0, 4)).toEqual(['Spark', 'Ring', 'Torch', 'Ember']);
});

it('finds pins by the key of any thruster variant', async () => {
	const pins = ['TIDriveTemplate:E2eEmberx2', 'TIDriveTemplate:E2ePhantomx1'];
	const page = await api.getEquipment('en', sandbox, 'drive', { keys: pins });
	expect([names(page), page.visible]).toEqual([['Ember'], 7]);
});

it('hides spoilers until they are asked for', async () => {
	const hidden = await api.getEquipment('en', inCampaign(started()), 'drive');
	const quiet = hidden.rows.find((r) => r.name === 'Example Quiet Drive');
	expect(quiet).toMatchObject({ unlock: { kind: 'concealed' }, research: null });
	expect(JSON.stringify(hidden)).not.toMatch(new RegExp(`Phantom|${HUSH}`));

	const all = await api.getEquipment('en', sandbox, 'drive', { spoilers: true });
	expect([all.visible, names(all).at(-1)]).toEqual([8, 'Phantom']);

	const [phantom, secret] = ['TIDriveTemplate:E2ePhantomx1', 'TIDriveTemplate:E2eHushx1'];
	await expect(api.previewGoals('en', started(), [phantom])).rejects.toContain('spoiler setting');
	const preview = await api.previewGoals('en', started(), [secret]);
	expect(preview).toMatchObject({ blocked: 'target', candidate: null });
	expect(preview.targets[0]).toMatchObject({ state: 'unknown', goal: null });
});

it('plans a drive and its power plant once the route is decided', async () => {
	const campaign = started();
	const first = await api.previewGoals('en', campaign, [DRIVE]);
	expect(first).toMatchObject({ blocked: 'choice', candidate: null, techCost: 500 });
	expect(keys(first.added)).toEqual([SURVEY, PLASMA, TORCH]);
	const plants = first.targets[0].powerPlant?.plants;
	expect(plants?.map((p) => [p.entity.key, p.unlock.kind, p.research?.steps])).toEqual([
		[REACTOR, 'route', 2],
		['TIPowerPlantTemplate:E2eHush', 'concealed', undefined]
	]);

	const auto = await api.previewGoals('en', campaign, [DRIVE], { acceptAuto: true });
	expect(auto.candidate).toEqual({ ...campaign, goals: [TORCH] });
	const picked = await api.previewGoals('en', campaign, [DRIVE, REACTOR], { picks: [laser] });
	expect(picked.candidate).toEqual({ ...campaign, goals: [TORCH, RING], picks: [laser] });
	expect(picked.change).toEqual({ tech: 1000, project: 1500 });
	expect(picked.choices[0]).toMatchObject({ undecided: false, choice: { chosen: LASER } });
	expect(campaign).toEqual(started());

	// Back on the table, everything the goals unlock is in the plan.
	const status = async (c: Campaign) => {
		const page = await api.getEquipment('en', inCampaign(c), 'drive');
		return page.rows.flatMap(({ research: r }) => (r ? [[r.state, r.steps, r.choices]] : []));
	};
	const [far, planned] = [
		['additional', 3, 1],
		['planned', 0, 0]
	];
	expect(await status(campaign)).toEqual([far, far, ['additional', 3, 0]]);
	expect(await status(auto.candidate!)).toEqual([planned, planned, ['additional', 2, 0]]);
	expect(await status(picked.candidate!)).toEqual([planned, planned, planned]);
});

it('blocks what cannot or need not be planned, and refuses foreign picks', async () => {
	const ask = async (key: EntityKey, campaign = started()) => {
		const { targets, blocked } = await api.previewGoals('en', campaign, [key]);
		return [targets[0].state, blocked];
	};
	expect(await ask('TIDriveTemplate:E2eSparkx1')).toEqual(['noResearch', 'nothing']);
	expect(await ask('TIDriveTemplate:E2eElanx1')).toEqual(['unavailable', 'target']);
	expect(await ask('TIDriveTemplate:E2eTypox1')).toEqual(['unknown', 'target']);
	expect(await ask('TIHabModuleTemplate:E2eWreck')).toEqual(['unavailable', 'target']);
	expect(await ask(DRIVE, started([TORCH]))).toEqual(['goal', 'nothing']);
	expect(await ask(DRIVE, started([], [SURVEY, PLASMA, TORCH]))).toEqual(['complete', 'nothing']);

	const picks = [{ ...laser, option: LOGISTICS }];
	await expect(api.previewGoals('en', started(), [DRIVE], { picks })).rejects.toContain('option');
	await expect(ask('TIDriveTemplate:Real')).rejects.toContain('not in the synthetic equipment');
	await expect(ask(DRIVE, started([], [LASER]))).rejects.toThrow('no scripted');
});

it('scripts routes whose points add up', async () => {
	const states: [EntityKey[], EntityKey[][]][] = [
		[[], [[], [TORCH], [RING]]],
		[
			[SURVEY, PLASMA],
			[[], [TORCH], [RING]]
		],
		[
			[SURVEY, PLASMA, LOGISTICS],
			[[], [TORCH], [RING]]
		],
		[
			[SURVEY, PLASMA, LOGISTICS, LASER],
			[[], [TORCH], [RING]]
		],
		[[SURVEY, PLASMA, TORCH], [[]]]
	];
	const sum = (steps: GoalPreview['added'], kind: string) =>
		steps.filter((s) => s.entity.kind === kind).reduce((points, s) => points + s.cost, 0);
	for (const [done, goals] of states)
		for (const had of goals)
			for (const targets of [[TORCH], [RING], [TORCH, RING]])
				for (const picks of [[], [laser]]) {
					// Asking for a goal again is scripted for a new campaign only, one goal at a time.
					if (had.some((g) => targets.includes(g)) && (done.length || had[0] !== targets[0]))
						continue;
					// Torch's pick can only change with Torch among the targets.
					if (had.includes(TORCH) && !targets.includes(TORCH) && picks.length) continue;
					const p = await api.previewGoals('en', started(had, done), targets, { picks });
					expect(p.change, JSON.stringify({ done, had, targets, picks })).toEqual({
						tech: sum(p.added, 'tech') - sum(p.removed, 'tech'),
						project: sum(p.added, 'project') - sum(p.removed, 'project')
					});
				}
});
