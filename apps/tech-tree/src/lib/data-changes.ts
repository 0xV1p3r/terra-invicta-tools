// What happens when the backend switches to other game data (another build or data folder, or
// a fresh extraction): each store registers how it forgets the old data (`onChanged`), and
// `switchData` runs a switch, reloads the metadata and then has every store reset. Plain
// TypeScript; `#lib/data.svelte.ts` holds the app's instance and its reactive revision.

/** Forgets what a store cached of the old data. */
export type Reset = () => void;

export class DataChanges {
	private resets = new Set<Reset>();
	private count = 0;

	/** `changed` is told the new revision after every store has reset. */
	constructor(private readonly changed: (revision: number) => void = () => {}) {}

	/** Number of data switches so far. */
	get revision(): number {
		return this.count;
	}

	/** Run `reset` on every data switch, until the returned function is called. */
	onChanged(reset: Reset): () => void {
		const entry: Reset = () => reset();
		this.resets.add(entry);
		return () => this.resets.delete(entry);
	}

	/** The data changed: every store resets, then the revision moves on. */
	notify() {
		for (const reset of [...this.resets]) reset();
		this.count += 1;
		this.changed(this.count);
	}

	/**
	 * Switch the data with `change` (false = nothing changed, e.g. a dialog was cancelled; a
	 * rejection means the backend kept its data), then `reload` what describes it. The stores
	 * reset even if the reload fails, whose error is passed on.
	 */
	async switchData(change: () => Promise<unknown>, reload: () => Promise<unknown>) {
		if ((await change()) === false) return;
		try {
			await reload();
		} finally {
			this.notify();
		}
	}
}
