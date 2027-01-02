// What the tree canvas loads for a view, and the identities it keys its caches with: the
// request (same key = same graph) and the canvas spot (same id = same camera and node set).
import type { ScopeArgs, TreeFilter } from '#lib/api.ts';
import type { CanvasView } from '#lib/state.svelte.ts';

/** Everything besides the view a request depends on. */
export interface RequestContext {
	scope: ScopeArgs;
	campaign: string | null;
	plan: string;
	mergeEdges: boolean;
	/** The filter the full tree is loaded with (no filter in highlight mode or on the plan page). */
	filter: TreeFilter;
}

export function treeRequest(view: CanvasView, ctx: RequestContext) {
	const { scenario, faction, lang } = ctx.scope;
	const scope = { scenario, faction, lang };
	const { mergeEdges } = ctx;
	const { kind } = view;
	switch (kind) {
		case 'path':
			return { kind, campaign: ctx.campaign, plan: ctx.plan, mergeEdges };
		case 'subtree':
			return {
				kind,
				scope,
				root: view.root,
				direction: view.direction,
				alternatives: view.alternatives,
				mergeEdges
			};
		case 'focus':
			return { kind, scope, root: view.root };
		case 'full': {
			const { techs, projects, categories, properties } = ctx.filter;
			const filter = {
				techs,
				projects,
				categories: [...categories].sort(),
				properties: [...properties].sort()
			};
			return { kind, scope, layout: view.layout, filter, mergeEdges };
		}
	}
}

type TreeRequest = ReturnType<typeof treeRequest>;

// treeRequest fixes the field and set order before the request is sent or cached.
export const requestKey = (req: TreeRequest) => JSON.stringify(req);

/**
 * Identity of the spot the canvas shows, for its camera and node set: the request's, except
 * that a campaign's path keeps one across plan edits (marking research doesn't refit it).
 */
export function canvasId(req: TreeRequest): string {
	return req.kind === 'path' ? JSON.stringify(['path', req.campaign]) : requestKey(req);
}

/** A small least-recently-used map. */
export class Lru<V> {
	private entries = new Map<string, V>();

	constructor(private readonly size: number) {}

	get(key: string): V | undefined {
		const value = this.entries.get(key);
		if (value !== undefined) this.set(key, value);
		return value;
	}

	set(key: string, value: V) {
		this.entries.delete(key);
		this.entries.set(key, value);
		if (this.entries.size > this.size) this.entries.delete(this.entries.keys().next().value!);
	}
}
