import { describe, expect, it } from 'vitest';
import type { EntityRef } from '#lib/api.ts';
import type { EquipmentColumn, EquipmentPage, EquipmentRow } from '#lib/equipment.ts';
import {
	bestCells,
	CATEGORY_GROUPS,
	CATEGORY_LABELS,
	columnBasis,
	columnLabel,
	emptyView,
	formatCell,
	nextSort,
	pinnedRows,
	pruneFacets,
	safeName,
	tableQuery,
	unitSymbol,
	unlockText,
	usefulColumns
} from './equipment-view';

const column = (key: string, more: Partial<EquipmentColumn> = {}): EquipmentColumn => ({
	key,
	label: key,
	unit: 'none',
	symbol: '',
	better: 'higher',
	note: null,
	...more
});
const row = (key: string, cells: EquipmentRow['cells'], variants: string[] = []) =>
	({
		entity: { key, name: key, spoiler: false } as EntityRef,
		name: key,
		cells,
		variants: variants.map((v, i) => ({ key: v, thrusters: i + 1, name: v, cells })),
		facets: []
	}) as unknown as EquipmentRow;
const page = (columns: EquipmentColumn[], rows: EquipmentRow[]): EquipmentPage => ({
	category: 'habModule',
	columns,
	rows,
	total: rows.length,
	visible: rows.length,
	facets: []
});

it('offers every category once', () => {
	const offered = CATEGORY_GROUPS.flatMap((g) => g.categories);
	expect(offered.toSorted()).toEqual(Object.keys(CATEGORY_LABELS).toSorted());
});

describe('values', () => {
	it('uses one scale per unit and keeps gaps apart from zero', () => {
		expect(unitSymbol(column('thrust', { unit: 'newton', symbol: 'N' }))).toBe('kN');
		expect(formatCell(2_500_000, 'newton')).toBe('2,500');
		expect(formatCell(12, 'newton')).toBe('0.012');
		expect(formatCell(0.25, 'fraction')).toBe('25');
		expect(formatCell(0.00002, 'tonnePerGigawatt')).toBe('0.00002');
		expect(formatCell(-40, 'megawatt')).toBe('−40');
		expect(formatCell(0, 'gigawatt')).toBe('0');
		expect(formatCell('missing', 'gigawatt')).toBe('Unknown');
		expect(formatCell('notApplicable', 'gigawatt')).toBe('n/a');
	});

	it('marks the better value of a stat, unless it is a trade-off or all are equal', () => {
		expect(bestCells('drive', column('a'), [1, 3, 'missing', 3])).toEqual([
			false,
			true,
			false,
			true
		]);
		expect(bestCells('drive', column('a', { better: 'lower' }), [0, 3])).toEqual([true, false]);
		expect(bestCells('drive', column('a', { better: 'neutral' }), [1, 3])).toEqual([false, false]);
		expect(bestCells('drive', column('a'), [2, 2])).toEqual([false, false]);
		expect(bestCells('drive', column('a'), [2, 'missing'])).toEqual([false, false]);
	});

	it('says what missile damage and armor resistance are based on', () => {
		const damage = columnBasis('missile', column('damage', { note: 'short' }));
		expect(damage).toMatch(/reference.*full delta-v.*wiki lists the warhead alone/is);
		expect(columnLabel('missile', column('damage'))).toBe('Damage at full delta-v');
		expect(bestCells('missile', column('damage'), [1, 3])).toEqual([false, false]);
		expect(columnBasis('gun', column('damage', { note: 'At muzzle velocity' }))).toBe(
			'At muzzle velocity'
		);
		expect(columnBasis('armor', column('kineticResistance'))).toMatch(/0\.75 reads as 25%/);
	});
});

describe('filters', () => {
	const view = {
		...emptyView(),
		text: ' torch ',
		facets: {
			driveClass: [{ value: 'Fusion', label: 'Fusion' }],
			propellant: [],
			research: [{ value: 'planned', label: 'In the plan' }],
			unlock: [{ value: 'starting', label: 'Starting' }]
		},
		sort: 'researchCost'
	};

	it('asks for research distances only in a campaign', () => {
		expect(tableQuery(view, true)).toMatchObject({
			text: 'torch',
			facets: { driveClass: ['Fusion'], research: ['planned'] },
			sort: 'researchCost'
		});
		const sandbox = tableQuery(view, false);
		expect(sandbox.facets).toEqual({ driveClass: ['Fusion'], unlock: ['starting'] });
		expect(sandbox.sort).toBeNull();
	});

	it('drops choices the scope lacks, but not a status nothing has right now', () => {
		const p = page([], []);
		p.facets = [{ key: 'driveClass', label: 'Class', options: [] }];
		const pruned = pruneFacets(view.facets, p);
		expect(pruned.driveClass).toEqual([]);
		expect(pruned.research).toEqual(view.facets.research);
	});

	it('sorts the better way first, then reversed, then not at all', () => {
		const first = nextSort(emptyView(), 'thrust', true);
		expect(first).toEqual({ sort: 'thrust', descending: true });
		const second = nextSort(first, 'thrust', true);
		expect(second).toEqual({ sort: 'thrust', descending: false });
		expect(nextSort(second, 'thrust', true).sort).toBeNull();
	});
});

it('leaves out what few rows of a wide table use, but never the sorted column', () => {
	const columns = Array.from({ length: 20 }, (_, i) => column(`c${i}`));
	const used = (n: number) => columns.map((_, i) => (i === 0 || (i === 1 && n === 0) ? 5 : 0));
	const rows = Array.from({ length: 8 }, (_, n) => row(`r${n}`, used(n)));
	expect(usefulColumns(page(columns, rows), null)).toEqual(['c0']);
	expect(usefulColumns(page(columns, rows), 'c1')).toEqual(['c0', 'c1']);
	expect(usefulColumns(page(columns.slice(0, 5), rows), null)).toHaveLength(5);
});

it('finds pinned drives by any thruster variant, in pin order', () => {
	const rows = [row('Ax1', [1], ['Ax1', 'Ax2']), row('B', [2])];
	const pins = ['B', 'gone', 'Ax2'].map((key) => ({ key, name: key, spoiler: false }));
	expect(pinnedRows(pins, page([], rows)).map((r) => r?.name)).toEqual(['B', undefined, 'Ax1']);
});

it('names no spoiler while they are off, and no reason it cannot be sure of', () => {
	expect(safeName({ name: 'Secret', spoiler: true }, false)).not.toContain('Secret');
	expect(safeName({ name: 'Secret', spoiler: true }, true)).toBe('Secret');
	expect(unlockText({ kind: 'concealed' }).hint).toContain('spoiler');
	expect(unlockText({ kind: 'unknown', reason: 'missingProject' }).label).toBe('Unlock unknown');
});
