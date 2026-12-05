// Edits of saved campaigns, one at a time per campaign. An edit reads the campaign as the edits
// before it left it, works out the edited campaign (the backend's planner may do that), shows and
// saves it, and only then does the next edit of that campaign start: two quick edits never start
// from the same campaign, so neither undoes the other. Deleting waits its turn too, and edits
// queued behind it find no campaign and do nothing. Plain TypeScript; the campaign store
// (`#lib/campaign.svelte.ts`) wires it to its list and the backend.
import type { Campaign } from '#lib/api.ts';

/** Where the edited campaigns live. */
export interface EditTarget {
	/** A copy of campaign `id` as it is now (null: deleted, or not loaded). */
	get(id: string): Campaign | null;
	/** Show `c` (the edit before it is saved, then the saved campaign). */
	show(c: Campaign): void;
	/** Save `c`; resolves with the saved campaign. */
	save(c: Campaign): Promise<Campaign>;
	/** Delete campaign `id` (and stop showing it). */
	remove(id: string): Promise<void>;
}

/** Works out the edited campaign from `c` (null: nothing to change). */
export type Edit = (c: Campaign) => Campaign | null | Promise<Campaign | null>;

export class CampaignEdits {
	/** Per campaign id: settles when its last queued task has. */
	private tails = new Map<string, Promise<void>>();

	constructor(private readonly target: EditTarget) {}

	/**
	 * Edit campaign `id` once every earlier edit or delete of it is done. Resolves with the saved
	 * campaign, or null when nothing changed or the campaign is gone; rejects with an error of
	 * `edit` or of the save (the campaign is shown as it was before then).
	 */
	edit(id: string, edit: Edit): Promise<Campaign | null> {
		return this.enqueue(id, async () => {
			const current = this.target.get(id);
			if (!current) return null;
			// The edit gets its own copy: one that changes it in place and then fails must not
			// change the campaign shown again on failure.
			const edited = await edit(structuredClone(current));
			if (!edited) return null;
			this.target.show(edited);
			try {
				const saved = await this.target.save(edited);
				this.target.show(saved);
				return saved;
			} catch (e) {
				this.target.show(current);
				throw e;
			}
		});
	}

	/** Delete campaign `id` once every earlier edit of it is done. */
	remove(id: string): Promise<void> {
		return this.enqueue(id, () => this.target.remove(id));
	}

	private enqueue<T>(id: string, task: () => Promise<T>): Promise<T> {
		const run = (this.tails.get(id) ?? Promise.resolve()).then(task);
		const tail = run.then(
			() => {},
			() => {}
		);
		this.tails.set(id, tail);
		void tail.then(() => {
			if (this.tails.get(id) === tail) this.tails.delete(id);
		});
		return run;
	}
}
