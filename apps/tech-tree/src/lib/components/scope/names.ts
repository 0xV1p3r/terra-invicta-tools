// Display names of game scenarios and factions, shared by the scope selects and campaign lists.
import { app } from '#lib/state.svelte.ts';

export const scenarioOf = (name: string | null) => app.meta?.scenarios.find((s) => s.name === name);
export const factionOf = (name: string | null) => app.meta?.factions.find((f) => f.name === name);

/** "Scenario · Faction" of a campaign; an unknown name shows as is. */
export const scopeLabel = (scenario: string, faction: string) =>
	`${scenarioOf(scenario)?.label ?? scenario} · ${factionOf(faction)?.label ?? faction}`;
