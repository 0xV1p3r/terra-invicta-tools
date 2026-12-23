// Which pages may name spoilers. The tree page and the map show the game as it is; what plans a
// campaign follows the spoiler setting, as the wiki does (which checks the setting itself).
import { settings } from '#lib/settings.svelte.ts';
import { app } from '#lib/state.svelte.ts';

/** Spoilers may be named on the page that is open. */
export function spoilersShown(): boolean {
	return !app.planning || settings.wikiSpoilers;
}
