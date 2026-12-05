// The app's data switches (see `#lib/data-changes.ts`) and their revision as a signal (Svelte 5
// runes): stores register their reset with `onDataChanged`, or read `dataRevision.current` to
// refetch (e.g. the campaign's plan) or remount (the page) after a switch.
import { DataChanges, type Reset } from '#lib/data-changes.ts';

class DataRevision {
	/** Bumped after every data switch, once each store has reset. */
	current = $state(0);
}

export const dataRevision = new DataRevision();

export const dataChanges = new DataChanges((revision) => (dataRevision.current = revision));

/** Run `reset` on every data switch (see `DataChanges.onChanged`). */
export const onDataChanged = (reset: Reset) => dataChanges.onChanged(reset);
