import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Campaign, ResearchPreview, SaveLink } from '#lib/api.ts';

const api = vi.hoisted(() => ({
	listCampaigns: vi.fn(),
	saveCampaign: vi.fn(),
	deleteCampaign: vi.fn(),
	getPlan: vi.fn(),
	saveDir: vi.fn(),
	pickSaveFile: vi.fn(),
	previewSave: vi.fn(),
	previewUndo: vi.fn(),
	recentSaves: vi.fn()
}));
vi.mock('#lib/api.ts', () => ({ api }));

const link = (path: string): SaveLink => ({
	path,
	gameDate: '2030-02-03',
	saveVersion: null,
	researchSpeed: 1,
	scenarioInferred: false,
	modded: false,
	imported: 0,
	progress: [],
	available: []
});

const stored = (id: string): Campaign => ({
	id,
	name: id,
	scenario: 'S',
	faction: 'F',
	completed: [],
	goals: ['TITechTemplate:G'],
	picks: [],
	save: link('/saves/a.gz'),
	updated: 10
});

/** The backend's preview of updating `c` from `path`. */
const previewOf = (path: string, c: Campaign): ResearchPreview => ({
	candidate: {
		...c,
		completed: [{ key: 'TITechTemplate:A', count: 1 }],
		save: link(path),
		previous: { completed: c.completed, save: c.save }
	},
	kind: 'update',
	completions: [{ item: { key: 'TITechTemplate:A', entity: null }, from: 0, to: 1, manual: false }],
	manualKnown: true,
	newlyAvailable: [],
	noLongerAvailable: [],
	discovery: [],
	addsDiscovery: false,
	progress: [],
	older: false,
	otherPlaythrough: false
});

/** A promise settled by the test. */
function deferred<T>() {
	let resolve!: (value: T) => void;
	let reject!: (reason: unknown) => void;
	const promise = new Promise<T>((res, rej) => ((resolve = res), (reject = rej)));
	return { promise, resolve, reject };
}

let campaign: (typeof import('#lib/campaign.svelte.ts'))['campaign'];
let dataRevision: (typeof import('#lib/data.svelte.ts'))['dataRevision'];
let update: (typeof import('#lib/save-update.svelte.ts'))['saveUpdate'];

beforeEach(async () => {
	vi.resetModules();
	vi.resetAllMocks();
	api.listCampaigns.mockResolvedValue([stored('c1'), stored('c2')]);
	api.saveCampaign.mockImplementation(async (c: Campaign) => ({ ...c, updated: c.updated + 1 }));
	api.getPlan.mockReturnValue(new Promise(() => {}));
	api.previewSave.mockImplementation(async (_lang: string, path: string, c: Campaign) =>
		previewOf(path, c)
	);
	api.saveDir.mockResolvedValue('/saves');
	({ campaign } = await import('#lib/campaign.svelte.ts'));
	({ dataRevision } = await import('#lib/data.svelte.ts'));
	({ saveUpdate: update } = await import('#lib/save-update.svelte.ts'));
	await campaign.load();
	campaign.activate('c1');
});

describe('previewing', () => {
	it('changes nothing until applied, and cancelling drops the preview', async () => {
		await update.previewSave('/saves/b.gz');
		expect(update.canApply).toBe(true);
		update.close();
		expect(update.campaignId).toBeNull();
		await update.apply();
		expect(api.saveCampaign).not.toHaveBeenCalled();
		expect(campaign.active?.save?.path).toBe('/saves/a.gz');
	});

	it('drops the answer of a preview cancelled while the save was read', async () => {
		const slow = deferred<ResearchPreview>();
		api.previewSave.mockReturnValueOnce(slow.promise);
		const loading = update.previewSave('/saves/b.gz');
		await vi.waitFor(() => expect(api.previewSave).toHaveBeenCalled());
		update.close();
		slow.resolve(previewOf('/saves/b.gz', stored('c1')));
		await loading;
		expect(update.preview).toBeNull();
	});

	it('waits for queued edits, so the preview starts from the campaign as saved', async () => {
		const renaming = campaign.rename('c1', 'Renamed');
		await update.previewSave('/saves/b.gz');
		await renaming;
		expect(update.preview?.candidate.name).toBe('Renamed');
		expect(update.stale).toBe(false);
	});

	it('offers another file when the linked save is gone', async () => {
		api.previewSave.mockRejectedValueOnce('There is no save at /saves/a.gz');
		await update.refresh();
		expect(update.error).toContain('no save');
		expect(update.canApply).toBe(false);
		// cancelling the picker keeps the error; picking a file previews it
		api.pickSaveFile.mockResolvedValueOnce(null).mockResolvedValueOnce('/moved/a.gz');
		await update.browse();
		expect(update.error).toContain('no save');
		await update.browse();
		expect(update.error).toBeNull();
		expect(update.preview?.candidate.save?.path).toBe('/moved/a.gz');
	});

	it('lists recent saves of the folder the linked save is in', async () => {
		api.recentSaves.mockResolvedValueOnce([]);
		await update.choose();
		expect(api.saveDir).toHaveBeenCalledWith('/saves/a.gz');
		expect(update.saves).toEqual([]);
		api.recentSaves.mockRejectedValueOnce('Could not read /saves');
		await update.choose();
		expect(update.error).toBe('Could not read /saves');
	});
});

describe('applying', () => {
	it('saves the previewed campaign once, even when submitted twice', async () => {
		await update.previewSave('/saves/b.gz');
		await Promise.all([update.apply(), update.apply()]);
		expect(api.saveCampaign).toHaveBeenCalledTimes(1);
		expect(campaign.active?.save?.path).toBe('/saves/b.gz');
		expect(campaign.active?.previous?.save?.path).toBe('/saves/a.gz');
		expect(campaign.active?.goals).toEqual(['TITechTemplate:G']);
		expect(update.campaignId).toBeNull();
	});

	it('refuses the same candidate a second time', async () => {
		await update.previewSave('/saves/b.gz');
		const { candidate } = update.preview!;
		expect(await campaign.applyPreview(candidate, dataRevision.current)).toBe(true);
		expect(await campaign.applyPreview(candidate, dataRevision.current)).toBe(false);
		expect(api.saveCampaign).toHaveBeenCalledTimes(1);
	});

	it('refuses a preview overtaken by a queued edit', async () => {
		await update.previewSave('/saves/b.gz');
		const editing = campaign.removeGoal('TITechTemplate:G');
		await update.apply();
		await editing;
		expect(campaign.active).toMatchObject({ goals: [], save: { path: '/saves/a.gz' } });
		expect(update.stale).toBe(true);
		expect(update.canApply).toBe(false);
		await update.retry();
		await update.apply();
		expect(campaign.active).toMatchObject({ goals: [], save: { path: '/saves/b.gz' } });
	});

	it('refuses after a data switch, a campaign switch or a delete', async () => {
		await update.previewSave('/saves/b.gz');
		dataRevision.current++;
		expect(update.stale).toBe(true);
		await update.apply();

		await update.retry();
		const { candidate } = update.preview!;
		campaign.activate('c2');
		expect(update.gone).toBe(true);
		expect(await campaign.applyPreview(candidate, dataRevision.current)).toBe(false);

		campaign.activate('c1');
		await campaign.remove('c1');
		expect(update.gone).toBe(true);
		expect(await campaign.applyPreview(candidate, dataRevision.current)).toBe(false);
		expect(api.saveCampaign).not.toHaveBeenCalled();
	});

	it('keeps the campaign and the preview when saving fails, to try again', async () => {
		await update.previewSave('/saves/b.gz');
		api.saveCampaign.mockRejectedValueOnce('disk full');
		await update.apply();
		expect(update.error).toBe('disk full');
		expect(campaign.active?.save?.path).toBe('/saves/a.gz');
		expect(campaign.active?.previous).toBeUndefined();
		expect(update.canApply).toBe(true);
		await update.apply();
		expect(campaign.active?.save?.path).toBe('/saves/b.gz');
	});

	it('asks before going back or losing completions, but not to undo', async () => {
		const risky = (change: Partial<ResearchPreview>) =>
			api.previewSave.mockImplementationOnce(async (_l: string, path: string, c: Campaign) => ({
				...previewOf(path, c),
				...change
			}));
		const lost = {
			item: { key: 'TITechTemplate:B' as const, entity: null },
			from: 2,
			to: 1,
			manual: false
		};
		for (const change of [{ older: true }, { otherPlaythrough: true }, { completions: [lost] }]) {
			risky(change);
			await update.previewSave('/saves/b.gz');
			expect(update.canApply).toBe(false);
			update.confirmed = true;
			expect(update.canApply).toBe(true);
		}
		risky({ kind: 'unchanged' });
		await update.previewSave('/saves/a.gz');
		expect(update.canApply).toBe(false);

		api.previewUndo.mockImplementationOnce(async (_l: string, c: Campaign) => ({
			...previewOf('/saves/a.gz', c),
			kind: 'undo',
			completions: [lost]
		}));
		await update.previewUndo();
		expect(update.canApply).toBe(true);
	});
});
