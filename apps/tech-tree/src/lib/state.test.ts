import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { EntityKind } from '#lib/api.ts';

vi.mock('#lib/api.ts', () => ({ api: {} }));
/** The campaign store as the app state reads it: a plan page with a campaign when `scope` is set. */
const campaign = vi.hoisted(() => ({
	scope: null as { scenario: string; faction: string } | null
}));
vi.mock('#lib/campaign.svelte.ts', () => ({ campaign }));

type State = typeof import('#lib/state.svelte.ts');
let app: State['app'];
let viewKey: State['viewKey'];

beforeEach(async () => {
	vi.resetModules();
	campaign.scope = null;
	({ app, viewKey } = await import('#lib/state.svelte.ts'));
});

const tech = (key: string, kind: EntityKind = 'tech') => ({ key, kind });
const plain = <T>(value: T): T => JSON.parse(JSON.stringify(value));

describe('viewKey', () => {
	it('ignores field order and object identity', () => {
		expect(viewKey({ kind: 'subtree', root: 'a', direction: 'up', alternatives: true })).toBe(
			viewKey({ alternatives: true, direction: 'up', root: 'a', kind: 'subtree' } as const)
		);
	});

	it('tells views apart by every option', () => {
		const keys = [
			viewKey({ kind: 'full', layout: 'layered' }),
			viewKey({ kind: 'full', layout: 'bands' }),
			viewKey({ kind: 'subtree', root: 'a', direction: 'up', alternatives: true }),
			viewKey({ kind: 'subtree', root: 'a', direction: 'down', alternatives: true }),
			viewKey({ kind: 'subtree', root: 'a', direction: 'up', alternatives: false }),
			viewKey({ kind: 'focus', root: 'a' }),
			viewKey({ kind: 'path' })
		];
		expect(new Set(keys).size).toBe(keys.length);
	});
});

describe('history', () => {
	it('can return from a page switch and drops the old forward path after a new switch', () => {
		app.showPage('map');
		app.showPage('map');
		app.goBack();
		expect(app.page).toBe('tree');
		app.goForward();
		expect(app.page).toBe('map');
		app.goBack();
		app.showPage('plan');
		expect(app.forward).toHaveLength(0);
	});

	it('records view changes, and walks back and forward through them', () => {
		app.selected = 'x';
		app.openSubtree('a');
		expect(plain(app.view)).toEqual({
			kind: 'subtree',
			root: 'a',
			direction: 'up',
			alternatives: true
		});
		expect(app.selected).toBe('a');
		expect(app.focus).toBe('a');
		expect(app.back).toHaveLength(1);

		app.goBack();
		expect(app.view.kind).toBe('full');
		expect(app.selected).toBe('x');
		expect(app.forward).toHaveLength(1);

		app.goForward();
		expect(app.view.kind).toBe('subtree');
		expect(app.selected).toBe('a');
		expect(app.back).toHaveLength(1);
		expect(app.forward).toHaveLength(0);
	});

	it('records no step for a move to where the app already is', () => {
		app.go({ kind: 'full', layout: 'layered' });
		app.showFullTree('a');
		expect(app.back).toHaveLength(0);
		expect(app.focus).toBe('a');

		app.openFocus('a');
		app.openFocus('a');
		expect(app.back).toHaveLength(1);
	});

	it('changes view options without a step, and remembers them for the next view', () => {
		app.openSubtree('a');
		app.update({ kind: 'subtree', root: 'a', direction: 'down', alternatives: false });
		expect(app.back).toHaveLength(1);
		app.showFullTree();
		app.openSubtree('b');
		expect(plain(app.view)).toMatchObject({ root: 'b', alternatives: false });
	});

	it('a new step drops the forward history', () => {
		app.openSubtree('a');
		app.goBack();
		app.openFocus('b');
		expect(app.forward).toHaveLength(0);
		expect(app.back).toHaveLength(1);
	});

	it('keeps at most 100 steps', () => {
		for (let i = 0; i < 150; i++) app.navigate(tech(`t${i}`));
		expect(app.back).toHaveLength(100);
		expect(app.back.at(-1)?.selected).toBe('t148');
	});

	it('back centers on the selection when it was in the tree, else on the root', () => {
		app.openSubtree('a');
		app.treeKeys = new Set(['a', 'b']);
		app.selected = 'b';
		app.navigate(tech('org', 'org'));
		app.focus = null;
		app.goBack();
		expect(app.selected).toBe('b');
		expect(app.focus).toBe('b');

		app.treeKeys = new Set();
		app.navigate(tech('org', 'org'));
		app.goBack();
		expect(app.focus).toBe('a');
	});

	it('back reopens the details panel on a selection', () => {
		app.navigate(tech('a'));
		app.navigate(tech('b'));
		app.panelOpen = false;
		app.goBack();
		expect(app.panelOpen).toBe(true);
	});
});

describe('navigate', () => {
	it('focuses research in the full tree, one step per entity', () => {
		app.navigate(tech('a'));
		app.navigate(tech('a'));
		expect(app.selected).toBe('a');
		expect(app.focus).toBe('a');
		expect(app.panelOpen).toBe(true);
		expect(app.back).toHaveLength(1);
	});

	it('stays in a sub-tree that has the research, else shows the full tree', () => {
		app.openSubtree('a');
		app.treeKeys = new Set(['a', 'b']);
		app.navigate(tech('b'));
		expect(app.view.kind).toBe('subtree');
		app.navigate(tech('c'));
		expect(app.view.kind).toBe('full');
		expect(app.selected).toBe('c');
		app.goBack();
		expect(app.view.kind).toBe('subtree');
		expect(app.selected).toBe('b');
	});

	it('re-roots the focus view', () => {
		app.openFocus('a');
		app.navigate(tech('b', 'project'));
		expect(plain(app.view)).toEqual({ kind: 'focus', root: 'b' });
		expect(app.selected).toBe('b');
	});

	it('opens space bodies on the map, and back returns to the tree', () => {
		app.navigate(tech('a'));
		app.navigate(tech('TISpaceBodyTemplate:Mars', 'other'));
		expect(app.page).toBe('map');
		expect(app.mapFocus).toBe('TISpaceBodyTemplate:Mars');
		app.goBack();
		expect(app.page).toBe('tree');
		expect(app.selected).toBe('a');
	});

	it('shows other entities in the panel on the current page', () => {
		app.page = 'map';
		app.navigate(tech('org:1', 'org'));
		expect(app.page).toBe('map');
		expect(app.selected).toBe('org:1');
		expect(app.back).toHaveLength(1);
	});

	it('brings research to the tree page from another page', () => {
		app.page = 'map';
		app.selected = 'a';
		app.navigate(tech('a'));
		expect(app.page).toBe('tree');
		expect(app.back).toHaveLength(1);
		app.goBack();
		expect(app.page).toBe('map');
	});
});

describe('the plan page', () => {
	beforeEach(() => {
		campaign.scope = { scenario: 's', faction: 'f' };
		app.page = 'plan';
		app.setPlanCanvas('path');
	});

	it('keeps research on its canvas, switching to the full tree when it is off the path', () => {
		app.treeKeys = new Set(['a']);
		app.navigate(tech('a'));
		expect(app.page).toBe('plan');
		expect(app.planCanvas).toBe('path');
		expect(app.canvasView).toEqual({ kind: 'path' });

		app.navigate(tech('b'));
		expect(app.planCanvas).toBe('full');
		expect(app.canvasView.kind).toBe('full');
		expect(app.focus).toBe('b');

		app.goBack();
		expect(app.planCanvas).toBe('path');
		expect(app.selected).toBe('a');
	});

	it('stays on the path while it loads, leaving the focus to the canvas', () => {
		app.treeKeys = new Set();
		app.navigate(tech('a'));
		expect(app.planCanvas).toBe('path');
		expect(app.selected).toBe('a');
		expect(app.focus).toBe('a');
	});

	it('shows the campaign scope with the settings language', () => {
		expect(app.planning).toBe(true);
		expect(app.dataScope).toEqual({ scenario: 's', faction: 'f', lang: app.scope.lang });
		expect(app.root).toBeNull();
	});

	it('opening a sub-tree goes to the tree page, and back returns to the plan', () => {
		app.openSubtree('a');
		expect(app.page).toBe('tree');
		app.goBack();
		expect(app.page).toBe('plan');
	});
});

it('resetData forgets the view, selection, history and filters', () => {
	app.openSubtree('a');
	app.page = 'map';
	app.categories = ['Energy'];
	app.treeKeys = new Set(['a']);
	app.resetData();
	expect(app.page).toBe('tree');
	expect(app.view.kind).toBe('full');
	expect(app.selected).toBeNull();
	expect(app.back).toHaveLength(0);
	expect(app.forward).toHaveLength(0);
	expect(app.treeKeys.size).toBe(0);
	expect(app.filtersActive).toBe(false);
});
