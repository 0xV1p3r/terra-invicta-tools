import { expect, it, vi } from 'vitest';

import type { Campaign } from './api';
import {
	canPlan,
	cellValue,
	createEquipmentApi,
	equipmentApi,
	equipmentContext,
	type EquipmentContext
} from './equipment';

const campaign: Campaign = {
	id: 'c1',
	name: 'Run',
	scenario: 'S',
	faction: 'F',
	completed: [],
	goals: [],
	picks: [],
	save: null,
	updated: 3
};
const sandbox: EquipmentContext = { kind: 'sandbox', scenario: 'S', faction: null };

function recorded() {
	const call = vi.fn().mockResolvedValue(null);
	return { call, api: createEquipmentApi(call) };
}

it('asks for the whole table without spoilers unless told otherwise', async () => {
	const { call, api } = recorded();
	await api.getEquipment('en', sandbox, 'drive');
	const query = {
		category: 'drive',
		spoilers: false,
		keys: [],
		text: '',
		facets: {},
		thrusters: null,
		sort: null,
		descending: false,
		offset: 0,
		limit: null
	};
	expect(call).toHaveBeenLastCalledWith('get_equipment', { lang: 'en', context: sandbox, query });
	await api.getEquipment('en', sandbox, 'drive', { sort: 'thrust', thrusters: 6 });
	expect(call.mock.lastCall?.[1].query).toEqual({ ...query, sort: 'thrust', thrusters: 6 });
});

it('requires a route choice unless a pick or Auto is passed', async () => {
	const { call, api } = recorded();
	const targets = ['TIDriveTemplate:Ax1'];
	const request = { targets, picks: [], acceptAuto: false, spoilers: false };
	await api.previewGoals('en', campaign, targets);
	expect(call).toHaveBeenLastCalledWith('preview_goals', { lang: 'en', campaign, request });
	await api.previewGoals('en', campaign, targets, { acceptAuto: true });
	expect(call.mock.lastCall?.[1].request).toEqual({ ...request, acceptAuto: true });
});

it('takes the scope from the campaign, and makes no claims without one', () => {
	const scope = { scenario: 'Other', faction: null };
	expect(equipmentContext(campaign, scope)).toEqual({ kind: 'campaign', campaign });
	expect(equipmentContext(null, scope)).toEqual({ kind: 'sandbox', ...scope });
});

it('tells a known zero from a gap', () => {
	expect([0, 2.5, 'missing', 'notApplicable'].map((c) => cellValue(c as never))).toEqual([
		0,
		2.5,
		null,
		null
	]);
});

it('plans only verified routes', () => {
	expect(canPlan({ kind: 'starting' })).toBe(false);
	expect(canPlan({ kind: 'concealed' })).toBe(false);
	expect(canPlan({ kind: 'unknown', reason: 'missingProject' })).toBe(false);
});

it('lists invented equipment in the browser', async () => {
	const page = await equipmentApi.getEquipment('en', sandbox, 'gun');
	expect(page.rows.map((r) => r.name)).toEqual([
		'Example Small Autocannon',
		'Example Big Autocannon'
	]);
});
