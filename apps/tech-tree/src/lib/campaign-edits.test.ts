import { describe, expect, it, vi } from 'vitest';
import type { Campaign, EntityKey } from '#lib/api.ts';
import { CampaignEdits, type EditTarget } from './campaign-edits';

const sample: Campaign = {
	id: 'c1',
	name: 'Test',
	scenario: 'S',
	faction: 'F',
	completed: [],
	goals: [],
	picks: [],
	save: null,
	updated: 0
};

/** A campaign list like the store's, saving to a fake backend. */
function store() {
	const saved = new Map<string, Campaign>([[sample.id, sample]]);
	let shown = new Map<string, Campaign>([[sample.id, sample]]);
	const target: EditTarget = {
		get: (id) => structuredClone(shown.get(id) ?? null),
		show: (c) => {
			shown = new Map(shown).set(c.id, c);
		},
		save: vi.fn(async (c: Campaign) => {
			saved.set(c.id, c);
			return c;
		}),
		remove: async (id) => {
			saved.delete(id);
			shown = new Map(shown);
			shown.delete(id);
		}
	};
	return { target, saved, shown: () => shown };
}

/** A backend mark whose answers arrive when the test says so. */
function slowMark() {
	const answers: (() => void)[] = [];
	const mark = (c: Campaign, key: EntityKey) =>
		new Promise<Campaign>((resolve) =>
			answers.push(() => resolve({ ...c, completed: [...c.completed, { key, count: 1 }] }))
		);
	/** Answer the oldest waiting call, once it has been made. */
	const answer = async () => {
		await vi.waitFor(() => expect(answers.length).toBeGreaterThan(0));
		answers.shift()!();
	};
	return { mark, answer, waiting: () => answers.length };
}

describe('CampaignEdits', () => {
	it('starts each edit from the one before, so overlapping marks both stay', async () => {
		const { target, saved } = store();
		const edits = new CampaignEdits(target);
		const backend = slowMark();
		const a = edits.edit('c1', (c) => backend.mark(c, 'TITechTemplate:A'));
		const b = edits.edit('c1', (c) => backend.mark(c, 'TITechTemplate:B'));
		const goal = edits.edit('c1', (c) => ({ ...c, goals: ['TITechTemplate:G'] }));
		await backend.answer();
		// the second mark reaches the backend only once the first is saved
		await backend.answer();
		await Promise.all([a, b, goal]);
		const c = saved.get('c1')!;
		expect(c.completed.map((x) => x.key)).toEqual(['TITechTemplate:A', 'TITechTemplate:B']);
		expect(c.goals).toEqual(['TITechTemplate:G']);
	});

	it('drops edits of a campaign deleted meanwhile', async () => {
		const { target, saved, shown } = store();
		const edits = new CampaignEdits(target);
		const backend = slowMark();
		const marking = edits.edit('c1', (c) => backend.mark(c, 'TITechTemplate:A'));
		const removing = edits.remove('c1');
		const late = edits.edit('c1', (c) => backend.mark(c, 'TITechTemplate:B'));
		await backend.answer();
		await Promise.all([marking, removing]);
		expect(await late).toBeNull();
		expect(backend.waiting()).toBe(0);
		expect(saved.has('c1')).toBe(false);
		expect(shown().has('c1')).toBe(false);
	});

	it('shows the campaign as it was when the save fails, and goes on with the next edit', async () => {
		const { target, shown } = store();
		const edits = new CampaignEdits(target);
		vi.mocked(target.save).mockRejectedValueOnce('disk full');
		const failing = edits.edit('c1', (c) => ({ ...c, goals: ['TITechTemplate:A'] }));
		const next = edits.edit('c1', (c) => ({ ...c, name: 'Renamed' }));
		await expect(failing).rejects.toBe('disk full');
		expect((await next)?.goals).toEqual([]);
		expect(shown().get('c1')?.name).toBe('Renamed');
	});

	it('rolls back an edit that changed the campaign in place before its save failed', async () => {
		// A target whose `get` hands out the shown campaign itself, not a copy.
		let shown: Campaign = structuredClone(sample);
		const edits = new CampaignEdits({
			get: () => shown,
			show: (c) => (shown = c),
			save: async () => {
				throw 'disk full';
			},
			remove: async () => {}
		});
		await expect(
			edits.edit('c1', (c) => {
				c.goals.push('TITechTemplate:A');
				return c;
			})
		).rejects.toBe('disk full');
		expect(shown.goals).toEqual([]);
	});
});
