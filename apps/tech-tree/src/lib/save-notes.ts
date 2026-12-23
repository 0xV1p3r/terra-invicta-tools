// What to know about an imported save before trusting the costs and requirements shown with it.
import type { SaveLink } from '#lib/api.ts';

/** Notes on `save` with game data of version `gameVersion` loaded; none for a typical save. */
export function saveNotes(save: SaveLink, gameVersion: string | null | undefined): string[] {
	const notes: string[] = [];
	if (save.modded)
		notes.push(
			'Mods were used in this campaign: costs and prerequisites may differ from the game data.'
		);
	if (save.saveVersion && gameVersion && save.saveVersion !== gameVersion)
		notes.push(
			`The save is from game version ${save.saveVersion}, the loaded data from ${gameVersion}: costs and prerequisites may differ.`
		);
	if (save.scenarioInferred)
		notes.push(
			'The save is from an old game version without a scenario; the default scenario is assumed.'
		);
	return notes;
}
