import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Campaign, PlanResult, PlanStatus } from '#lib/api.ts';
import type { ResearchGoal } from './goals';

const api = vi.hoisted(() => ({
	listCampaigns: vi.fn(),
	saveCampaign: vi.fn(),
	deleteCampaign: vi.fn(),
	getPlan: vi.fn()
}));
vi.mock('#lib/api.ts', () => ({ api }));

const A = 'TITechTemplate:A';
const B = 'TITechTemplate:B';
const G = 'TITechTemplate:G';
const goals = (...keys: ResearchGoal['key'][]) => keys.map((key) => ({ key, name: key }));

const stored = (id: string, faction = 'F'): Campaign => ({
	id,
	name: id,
	scenario: 'S',
	faction,
	completed: [],
	goals: [G],
	picks: [],
	save: null,
	updated: 10
});
/** The plan in the campaign's scope: B is for faction F only. */
const planOf = (c: Campaign) =>
	({
		status: {
			[A]: 'available',
			[G]: 'locked',
			...(c.faction === 'F' && { [B]: 'locked' })
		} as Record<string, PlanStatus>,
		steps: [],
		next: [],
		choices: [],
		unreachable: [],
		unknown: []
	}) as unknown as PlanResult;

let campaign: (typeof import('#lib/campaign.svelte.ts'))['campaign'];
let request: (typeof import('#lib/goal-request.svelte.ts'))['goalRequest'];
const goalsOf = (id: string) => campaign.list?.find((c) => c.id === id)?.goals;

beforeEach(async () => {
	vi.resetModules();
	vi.resetAllMocks();
	api.listCampaigns.mockResolvedValue([stored('c1'), stored('c2', 'X')]);
	api.saveCampaign.mockImplementation(async (c: Campaign) => ({ ...c, updated: c.updated + 1 }));
	api.getPlan.mockImplementation(async (_lang: string, c: Campaign) => planOf(c));
	({ campaign } = await import('#lib/campaign.svelte.ts'));
	({ goalRequest: request } = await import('#lib/goal-request.svelte.ts'));
	await campaign.load();
	campaign.activate(null);
});

describe('campaign.addGoals', () => {
	it('adds the same ordered goals as the tree does', async () => {
		campaign.activate('c1');
		await campaign.addGoal(A);
		await campaign.addGoal(B);
		const fromTree = [...goalsOf('c1')!];
		await campaign.removeGoal(A);
		await campaign.removeGoal(B);
		await campaign.addGoals('c1', [A, B]);
		expect(goalsOf('c1')).toEqual(fromTree);
		expect(fromTree).toEqual([G, A, B]);
	});

	it('saves several goals once, and a repeated click not at all', async () => {
		await Promise.all([campaign.addGoals('c1', [A, B]), campaign.addGoals('c1', [A, B])]);
		expect(goalsOf('c1')).toEqual([G, A, B]);
		expect(api.saveCampaign).toHaveBeenCalledTimes(1);
	});

	it('adds none of them when one is not for the faction', async () => {
		const check = await campaign.addGoals('c2', [A, B]);
		expect(check.unavailable).toEqual([B]);
		expect(goalsOf('c2')).toEqual([G]);
		expect(api.saveCampaign).not.toHaveBeenCalled();
	});

	it('rejects and keeps the goals when saving fails', async () => {
		api.saveCampaign.mockRejectedValueOnce('disk full');
		await expect(campaign.addGoals('c1', [A])).rejects.toBe('disk full');
		expect(goalsOf('c1')).toEqual([G]);
		await expect(campaign.addGoals('gone', [A])).rejects.toThrow('no longer exists');
	});
});

describe('choosing a campaign', () => {
	it('changes nothing until added, then activates the destination', async () => {
		request.ask(goals(A));
		expect(request.campaignId).toBeNull();
		await request.choose('c1');
		expect(request.canAdd).toBe(true);
		request.close();
		await request.add();
		expect(campaign.activeId).toBeNull();
		expect(api.saveCampaign).not.toHaveBeenCalled();

		request.ask(goals(A));
		await request.choose('c1');
		await Promise.all([request.add(), request.add()]);
		expect(goalsOf('c1')).toEqual([G, A]);
		expect(api.saveCampaign).toHaveBeenCalledTimes(1);
		expect(campaign.activeId).toBe('c1');
		expect(request.open).toBe(false);
	});

	it('checks in the destination, not the active campaign, and drops a slower answer', async () => {
		campaign.activate('c1');
		let answer!: () => void;
		api.getPlan.mockImplementationOnce(
			(_lang: string, c: Campaign) => new Promise((resolve) => (answer = () => resolve(planOf(c))))
		);
		request.ask(goals(B));
		await vi.waitFor(() => expect(answer).toBeDefined());
		await request.choose('c2');
		answer();
		await Promise.resolve();
		expect(request.check?.unavailable).toEqual([B]);
		expect(request.canAdd).toBe(false);
		await request.add();
		expect(campaign.activeId).toBe('c1');
		expect(api.saveCampaign).not.toHaveBeenCalled();
	});

	it('stays open when saving fails, to try again', async () => {
		request.ask(goals(A));
		await request.choose('c1');
		api.saveCampaign.mockRejectedValueOnce('disk full');
		await request.add();
		expect(request.error).toBe('disk full');
		expect(request.open).toBe(true);
		expect(campaign.activeId).toBeNull();
		await request.add();
		expect(goalsOf('c1')).toEqual([G, A]);
	});

	it('reports a failed check, and a campaign deleted meanwhile', async () => {
		request.ask(goals(A));
		api.getPlan.mockRejectedValueOnce('no data');
		await request.choose('c1');
		expect(request.error).toBe('no data');
		request.retry();
		await vi.waitFor(() => expect(request.canAdd).toBe(true));
		await campaign.remove('c1');
		expect(request.canAdd).toBe(false);
	});
});
