// The equipment page's stores on a scripted backend: which table is shown when, and planning
// research from a preview.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Campaign, EntityRef } from '#lib/api.ts';
import type { EquipmentPage, GoalPreview, RouteChoice } from '#lib/equipment.ts';

const api = vi.hoisted(() => ({
	listCampaigns: vi.fn(),
	saveCampaign: vi.fn(),
	getPlan: vi.fn()
}));
const equipmentApi = vi.hoisted(() => ({ getEquipment: vi.fn(), previewGoals: vi.fn() }));
vi.mock('#lib/api.ts', () => ({ api, mockMode: false }));
vi.mock('#lib/equipment.ts', async (original) => ({
	...(await original<typeof import('#lib/equipment.ts')>()),
	equipmentApi
}));

const P = 'TIProjectTemplate:P';
const N = 'TIProjectTemplate:N';
const M = 'TIProjectTemplate:M';
const ref = (key: string) => ({ key, name: key, spoiler: false }) as EntityRef;
const stored = (id: string): Campaign => ({
	id,
	name: id,
	scenario: 'S',
	faction: id,
	completed: [],
	goals: [],
	picks: [],
	save: null,
	updated: 10
});
const page = (...keys: string[]) =>
	({
		category: 'drive',
		columns: [],
		rows: keys.map((k) => ({ entity: ref(k), name: k, variants: [], cells: [], facets: [] })),
		total: keys.length,
		visible: keys.length,
		facets: []
	}) as unknown as EquipmentPage;

let campaign: (typeof import('#lib/campaign.svelte.ts'))['campaign'];
let app: (typeof import('#lib/state.svelte.ts'))['app'];
let settings: (typeof import('#lib/settings.svelte.ts'))['settings'];
let equipment: (typeof import('#lib/equipment-table.svelte.ts'))['equipment'];
let goal: (typeof import('#lib/equipment-goal.svelte.ts'))['equipmentGoal'];
const show = () => equipment.loadTable(equipment.request);
const rowsShown = () => equipment.table.page?.rows.map((r) => r.name) ?? null;

beforeEach(async () => {
	vi.resetModules();
	vi.resetAllMocks();
	api.listCampaigns.mockResolvedValue([stored('c1'), stored('c2')]);
	api.saveCampaign.mockImplementation(async (c: Campaign) => ({ ...c, updated: c.updated + 1 }));
	api.getPlan.mockResolvedValue({ status: {}, steps: [], next: [], choices: [], unreachable: [] });
	({ campaign } = await import('#lib/campaign.svelte.ts'));
	({ app } = await import('#lib/state.svelte.ts'));
	({ settings } = await import('#lib/settings.svelte.ts'));
	({ equipment } = await import('#lib/equipment-table.svelte.ts'));
	({ equipmentGoal: goal } = await import('#lib/equipment-goal.svelte.ts'));
	app.page = 'equipment';
	await campaign.load();
	campaign.activate('c1');
});

describe('equipment tables', () => {
	it('never shows one campaign the rows of another, nor a late answer', async () => {
		equipmentApi.getEquipment.mockResolvedValueOnce(page('A'));
		await show();
		expect(rowsShown()).toEqual(['A']);

		const late = Promise.withResolvers<EquipmentPage>();
		equipmentApi.getEquipment.mockReturnValueOnce(late.promise);
		campaign.activate('c2');
		const first = show();
		expect(rowsShown()).toBeNull();

		equipmentApi.getEquipment.mockResolvedValueOnce(page('B'));
		app.equipmentInCampaign = false;
		await show();
		late.resolve(page('late'));
		await first;
		expect(rowsShown()).toEqual(['B']);
		expect(equipmentApi.getEquipment.mock.lastCall?.[1].kind).toBe('sandbox');
	});

	it('loads again after an edit of the campaign, but not for nothing', async () => {
		equipmentApi.getEquipment.mockResolvedValue(page('A'));
		await show();
		await show();
		expect(equipmentApi.getEquipment).toHaveBeenCalledTimes(1);
		await campaign.pick(N, 0, M);
		const again = show();
		expect(rowsShown()).toEqual(['A']);
		await again;
		expect(equipmentApi.getEquipment).toHaveBeenCalledTimes(2);
	});

	it('drops rows it could not update, and retries', async () => {
		equipmentApi.getEquipment.mockResolvedValueOnce(page('A'));
		await show();
		equipmentApi.getEquipment.mockRejectedValueOnce('broken');
		equipment.view.thrusters = 6;
		await show();
		expect([rowsShown(), equipment.table.error]).toEqual([null, 'broken']);
		equipmentApi.getEquipment.mockResolvedValueOnce(page('A'));
		equipment.retry();
		await vi.waitFor(() => expect(rowsShown()).toEqual(['A']));
	});

	it('keeps pins through filters and other scopes, and says which are gone', async () => {
		const rows = page('A', 'B', 'C', 'D', 'E').rows;
		for (const row of rows) equipment.pin(row);
		expect(equipment.view.pins.map((p) => p.key)).toEqual(['A', 'B', 'C', 'D']);
		equipment.unpin('D');
		equipment.comparing = true;
		equipment.view.text = 'nothing';

		equipmentApi.getEquipment.mockResolvedValueOnce(page('C', 'A'));
		await equipment.loadPinned(equipment.pinnedRequest);
		expect(equipmentApi.getEquipment.mock.lastCall?.[3]).toMatchObject({ keys: ['A', 'B', 'C'] });
		expect(equipment.compared.map((c) => [c.pin.key, c.row?.name, c.gone])).toEqual([
			['A', 'A', false],
			['B', undefined, true],
			['C', 'C', false]
		]);

		equipment.category = 'laser';
		expect([equipment.comparing, equipment.view.pins]).toEqual([false, []]);
		equipment.category = 'drive';
		expect(equipment.view.pins).toHaveLength(3);
	});

	it('leaves the comparison when fewer than two are pinned', () => {
		for (const row of page('A', 'B').rows) equipment.pin(row);
		equipment.comparing = true;
		equipment.unpin('A');
		expect(equipment.comparing).toBe(false);
	});
});

describe('planning equipment', () => {
	const item = { key: 'TIDriveTemplate:X', name: 'X', spoiler: false };
	const choice = (picked: string | null): RouteChoice => ({
		undecided: picked === null,
		choice: {
			node: ref(P),
			group: 0,
			options: [N, M].map((k) => ({ entity: ref(k), estimate: 1, change: null })),
			chosen: picked ?? N,
			picked: picked !== null,
			auto: N
		}
	});
	/** As the backend: P's requirement is asked for until picked, and saving is up to the caller. */
	const answer = async (
		_lang: string,
		c: Campaign,
		_targets: string[],
		{ picks = [], acceptAuto = false }: { picks?: Campaign['picks']; acceptAuto?: boolean }
	): Promise<GoalPreview> => {
		const route = choice(picks[0]?.option ?? null);
		const blocked = route.undecided && !acceptAuto ? 'choice' : null;
		return {
			targets: [
				{ entity: ref(item.key), goal: ref(P), state: 'add', unlock: null, powerPlant: null }
			],
			candidate: blocked ? null : { ...c, goals: [...c.goals, P], picks },
			blocked,
			added: [],
			removed: [],
			planned: [],
			complete: [],
			choices: [route],
			change: { tech: 0, project: 0 },
			techCost: 0,
			projectCost: 0,
			concealed: 0
		};
	};
	const ready = () => vi.waitFor(() => expect(goal.loading).toBe(false));

	beforeEach(() => {
		equipmentApi.previewGoals.mockImplementation(answer);
	});

	it('waits for the route, then saves goal and pick as one edit', async () => {
		goal.ask(item);
		await ready();
		expect(goal.canApply).toBe(false);
		expect(goal.decision(goal.preview!.choices[0])).toBeNull();
		goal.decide(goal.preview!.choices[0], M);
		await ready();
		await goal.apply();
		expect(api.saveCampaign).toHaveBeenCalledTimes(1);
		expect(campaign.active).toMatchObject({
			goals: [P],
			picks: [{ node: P, group: 0, option: M }]
		});
		expect(goal.added?.map((g) => g.key)).toEqual([P]);
	});

	it('leaves the route to Auto only when told to', async () => {
		goal.ask(item);
		await ready();
		goal.decide(goal.preview!.choices[0], 'auto');
		await ready();
		expect(goal.canApply).toBe(true);
		await goal.apply();
		expect(campaign.active).toMatchObject({ goals: [P], picks: [] });
	});

	it('keeps the campaign’s own pick, which only another option can replace', async () => {
		const saved = { node: P, group: 0, option: M };
		await campaign.pick(P, 0, M);
		// As the backend: picks of the request go over the campaign's.
		equipmentApi.previewGoals.mockImplementation((lang, c, targets, options) =>
			answer(lang, c, targets, { ...options, picks: [...options.picks, ...c.picks].slice(0, 1) })
		);
		goal.ask(item);
		await ready();
		const route = () => goal.preview!.choices[0];
		expect([goal.savedPick(route()), goal.decision(route()), goal.canApply]).toEqual([M, M, true]);
		goal.decide(route(), N);
		await ready();
		expect([goal.savedPick(route()), goal.decision(route())]).toEqual([M, N]);
		expect(campaign.active?.picks).toEqual([saved]);
		goal.decide(route(), M);
		await ready();
		await goal.apply();
		expect(campaign.active).toMatchObject({ goals: [P], picks: [saved] });
	});

	it('offers Auto where the campaign’s pick can’t be followed', async () => {
		await campaign.pick(P, 0, 'TIProjectTemplate:Gone');
		goal.ask(item);
		await ready();
		expect(goal.savedPick(goal.preview!.choices[0])).toBeNull();
		goal.decide(goal.preview!.choices[0], 'auto');
		await ready();
		expect(goal.canApply).toBe(true);
	});

	it('refuses a preview the campaign or the spoiler setting has moved on from', async () => {
		goal.ask(item);
		await ready();
		goal.decide(goal.preview!.choices[0], M);
		await ready();
		settings.wikiSpoilers = true;
		expect([goal.stale, goal.canApply]).toEqual([true, false]);
		settings.wikiSpoilers = false;
		await campaign.addGoal(N).catch(() => {});
		await campaign.rename('c1', 'Renamed');
		expect(goal.stale).toBe(true);
		api.saveCampaign.mockClear();
		await goal.apply();
		expect(api.saveCampaign).not.toHaveBeenCalled();
		campaign.activate('c2');
		expect(goal.gone).toBe(true);
	});

	it('stays open, with the campaign unchanged, when saving fails', async () => {
		goal.ask(item);
		await ready();
		goal.decide(goal.preview!.choices[0], M);
		await ready();
		api.saveCampaign.mockRejectedValueOnce('disk full');
		await goal.apply();
		expect([goal.open, goal.error, goal.added]).toEqual([true, 'disk full', null]);
		expect(campaign.active?.goals).toEqual([]);
	});

	it('asks for a campaign first on a page without one', async () => {
		app.equipmentInCampaign = false;
		goal.ask(item);
		expect(goal.campaignId).toBeNull();
		expect(equipmentApi.previewGoals).not.toHaveBeenCalled();
		goal.choose('c2');
		await ready();
		expect([campaign.activeId, app.equipmentInCampaign]).toEqual(['c2', true]);
		expect(goal.preview).not.toBeNull();
	});
});
