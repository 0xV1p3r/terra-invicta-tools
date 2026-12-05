// The data scope chosen in the scope bar (scenario, faction) and the settings' language,
// remembered across sessions (Svelte 5 runes). Read it through `app.scope`, or `app.dataScope`
// for the scope the current page shows. Its own module so the campaign store can read the
// language without depending on `#lib/state.svelte.ts`, which depends on the campaign store.
import type { ScopeArgs } from '#lib/api.ts';

const STORAGE_KEY = 'ti-tech-tree:scope';

function loadScope(): ScopeArgs {
	const defaults: ScopeArgs = { scenario: null, faction: null, lang: 'en' };
	try {
		const raw = typeof localStorage === 'undefined' ? null : localStorage.getItem(STORAGE_KEY);
		const parsed: unknown = raw ? JSON.parse(raw) : null;
		if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return defaults;
		const scope = parsed as Record<string, unknown>;
		return {
			scenario: typeof scope.scenario === 'string' ? scope.scenario : null,
			faction: typeof scope.faction === 'string' ? scope.faction : null,
			lang: typeof scope.lang === 'string' ? scope.lang : 'en'
		};
	} catch {
		return defaults;
	}
}

class ChosenScope {
	current = $state<ScopeArgs>(loadScope());
}

export const chosenScope = new ChosenScope();

$effect.root(() => {
	$effect(() => {
		const json = JSON.stringify(chosenScope.current);
		try {
			localStorage.setItem(STORAGE_KEY, json);
		} catch {
			// Storage unavailable (private mode, quota): scope lasts for the session.
		}
	});
});
