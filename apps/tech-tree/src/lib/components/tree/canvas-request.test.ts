import { describe, expect, it } from 'vitest';
import type { TreeFilter } from '#lib/api.ts';
import { canvasId, Lru, requestKey, treeRequest, type RequestContext } from './canvas-request';

const NO_FILTER: TreeFilter = { techs: true, projects: true, categories: [], properties: [] };
const ctx: RequestContext = {
	scope: { scenario: null, faction: null, lang: 'en' },
	campaign: 'c1',
	plan: 'plan-1',
	mergeEdges: true,
	filter: NO_FILTER
};

describe('treeRequest', () => {
	it('carries what each view depends on', () => {
		expect(treeRequest({ kind: 'path' }, ctx)).toEqual({
			kind: 'path',
			campaign: 'c1',
			plan: 'plan-1',
			mergeEdges: true
		});
		expect(treeRequest({ kind: 'focus', root: 'a' }, ctx)).toEqual({
			kind: 'focus',
			scope: ctx.scope,
			root: 'a'
		});
		expect(
			treeRequest({ kind: 'subtree', root: 'a', direction: 'down', alternatives: false }, ctx)
		).toMatchObject({ root: 'a', direction: 'down', alternatives: false, mergeEdges: true });
	});
});

describe('requestKey', () => {
	const full = (filter: TreeFilter, scope = ctx.scope) =>
		requestKey(treeRequest({ kind: 'full', layout: 'layered' }, { ...ctx, scope, filter }));

	it('ignores object key order and the order of filter sets', () => {
		const a = full({ ...NO_FILTER, categories: ['Energy', 'Materials'], properties: ['p', 'q'] });
		const b = full({
			properties: ['q', 'p'],
			categories: ['Materials', 'Energy'],
			projects: true,
			techs: true
		});
		expect(a).toBe(b);
		expect(full(NO_FILTER, { lang: 'en', faction: null, scenario: null })).toBe(full(NO_FILTER));
	});

	it('changes with anything the graph depends on', () => {
		const keys = [
			full(NO_FILTER),
			full({ ...NO_FILTER, techs: false }),
			full({ ...NO_FILTER, categories: ['Energy'] }),
			full(NO_FILTER, { ...ctx.scope, faction: 'f' }),
			full(NO_FILTER, { ...ctx.scope, lang: 'de' }),
			requestKey(treeRequest({ kind: 'full', layout: 'layered' }, { ...ctx, mergeEdges: false })),
			requestKey(treeRequest({ kind: 'focus', root: 'a' }, ctx)),
			requestKey(treeRequest({ kind: 'path' }, ctx)),
			requestKey(treeRequest({ kind: 'path' }, { ...ctx, plan: 'plan-2' }))
		];
		expect(new Set(keys).size).toBe(keys.length);
	});
});

describe('canvasId', () => {
	it("keeps a campaign's path across plan edits, not across campaigns", () => {
		const path = (c: Partial<RequestContext>) =>
			canvasId(treeRequest({ kind: 'path' }, { ...ctx, ...c }));
		expect(path({ plan: 'plan-2' })).toBe(path({}));
		expect(path({ mergeEdges: false })).toBe(path({}));
		expect(path({ campaign: 'c2' })).not.toBe(path({}));
	});

	it('is the request key for the tree views', () => {
		const req = treeRequest({ kind: 'focus', root: 'a' }, ctx);
		expect(canvasId(req)).toBe(requestKey(req));
	});
});

describe('Lru', () => {
	it('evicts the least recently used entry', () => {
		const lru = new Lru<number>(2);
		lru.set('a', 1);
		lru.set('b', 2);
		expect(lru.get('a')).toBe(1); // a is now the most recent
		lru.set('c', 3);
		expect(lru.get('b')).toBeUndefined();
		expect(lru.get('a')).toBe(1);
		expect(lru.get('c')).toBe(3);
	});

	it('replaces a value without growing', () => {
		const lru = new Lru<number>(1);
		lru.set('a', 1);
		lru.set('a', 2);
		expect(lru.get('a')).toBe(2);
	});
});
