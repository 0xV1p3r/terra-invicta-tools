// Entity details for the expanded hover card, cached across hovers; dropped when the scope or
// the game data changes.
import { api, type EntityDetail, type EntityKey, type ScopeArgs } from '#lib/api.ts';
import { onDataChanged } from '#lib/data.svelte.ts';

let cacheScope = '';
/**
 * Bumped on every scope or data change, so requests from a scope left and re-entered, or from
 * the old data, stay stale.
 */
let generation = 0;
const cache = new Map<EntityKey, EntityDetail>();
const pending = new Map<EntityKey, Promise<EntityDetail>>();

function forget() {
	generation++;
	cache.clear();
	pending.clear();
}

// Same scope, other build: the cached details are the old build's.
onDataChanged(() => {
	cacheScope = '';
	forget();
});

function scoped(scope: ScopeArgs) {
	const id = JSON.stringify(scope);
	if (id !== cacheScope) {
		cacheScope = id;
		forget();
	}
	return generation;
}

export function loadDetail(scope: ScopeArgs, key: EntityKey): Promise<EntityDetail> {
	const gen = scoped(scope);
	const existing = pending.get(key);
	if (existing) return existing;
	const request: Promise<EntityDetail> = api.getEntity(scope, key).then(
		(d) => {
			if (generation === gen) cache.set(key, d);
			if (pending.get(key) === request) pending.delete(key);
			return d;
		},
		(e) => {
			// Not cached: hovering again retries.
			if (pending.get(key) === request) pending.delete(key);
			throw e;
		}
	);
	pending.set(key, request);
	return request;
}

/** Already fetched detail, if any. */
export function cachedDetail(scope: ScopeArgs, key: EntityKey): EntityDetail | undefined {
	scoped(scope);
	return cache.get(key);
}
