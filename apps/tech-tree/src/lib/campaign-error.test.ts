// Which failures the campaign store reports, and for how long.
import { beforeEach, expect, it, vi } from 'vitest';
import type { Campaign } from '#lib/api.ts';

const api = vi.hoisted(() => ({
	listCampaigns: vi.fn(),
	saveCampaign: vi.fn(),
	getPlan: vi.fn()
}));
vi.mock('#lib/api.ts', () => ({ api }));

const stored: Campaign = {
	id: 'c1',
	name: 'c1',
	scenario: 'S',
	faction: 'F',
	completed: [],
	goals: ['TITechTemplate:A', 'TITechTemplate:B'],
	picks: [],
	save: null,
	updated: 1
};

let campaign: (typeof import('#lib/campaign.svelte.ts'))['campaign'];
/** The refetch that every change of the shown campaign starts. */
const refetch = () => campaign.refresh(stored, 'en', 'key');

beforeEach(async () => {
	vi.resetModules();
	vi.resetAllMocks();
	api.listCampaigns.mockResolvedValue([stored]);
	api.saveCampaign.mockImplementation(async (c: Campaign) => c);
	api.getPlan.mockResolvedValue({ status: {} });
	({ campaign } = await import('#lib/campaign.svelte.ts'));
	await campaign.load();
	campaign.activate('c1');
});

it('keeps the error of a failed write when the plan is loaded again', async () => {
	api.saveCampaign.mockRejectedValueOnce('disk full');
	await campaign.removeGoal('TITechTemplate:A');
	await refetch();
	expect(campaign.error).toBe('disk full');
	expect(campaign.active?.goals).toEqual(stored.goals);

	await campaign.removeGoal('TITechTemplate:A');
	expect(campaign.error).toBeNull();
});

it('keeps the error of a failed write when an edit queued behind it is saved', async () => {
	api.saveCampaign.mockRejectedValueOnce('disk full');
	await Promise.all([
		campaign.removeGoal('TITechTemplate:A'),
		campaign.removeGoal('TITechTemplate:B')
	]);
	expect(campaign.active?.goals).toEqual(['TITechTemplate:A']);
	expect(campaign.error).toBe('disk full');
});

it('drops the error of a plan once it loads, and any on switching or dismissing', async () => {
	api.getPlan.mockRejectedValueOnce('no data');
	await refetch();
	expect(campaign.error).toBe('no data');
	await refetch();
	expect(campaign.error).toBeNull();

	campaign.error = 'shown';
	campaign.error = null;
	expect(campaign.error).toBeNull();
	campaign.error = 'shown';
	campaign.activate(null);
	expect(campaign.error).toBeNull();
});
