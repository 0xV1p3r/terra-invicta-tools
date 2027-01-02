// Adding research to a campaign the user chooses first (Svelte 5 runes): `ask` opens the dialog
// (GoalDialog), which picks or creates the destination, checks the research there and adds it.
// Nothing changes, the active campaign included, until the goals are saved.
import { campaign, message } from '#lib/campaign.svelte.ts';
import { onDataChanged } from '#lib/data.svelte.ts';
import { canAdd, type GoalCheck, type ResearchGoal } from '#lib/goals.ts';

class GoalRequest {
	/** Research to add; empty = the dialog is closed. */
	goals = $state.raw<readonly ResearchGoal[]>([]);
	/** The chosen destination. */
	campaignId = $state<string | null>(null);
	/** Where the research stands in the destination (null while loading, or after `error`). */
	check = $state.raw<GoalCheck | null>(null);
	error = $state<string | null>(null);
	adding = $state(false);

	/** Bumped by every step, so answers to an abandoned one are dropped. */
	private token = 0;

	get open(): boolean {
		return this.goals.length > 0;
	}

	get destination() {
		return campaign.list?.find((c) => c.id === this.campaignId) ?? null;
	}

	get canAdd(): boolean {
		return !this.adding && this.destination !== null && this.check !== null && canAdd(this.check);
	}

	/** Ask which campaign to add `goals` to, starting with the active one. */
	ask(goals: readonly ResearchGoal[]) {
		if (this.adding) return;
		this.reset();
		this.goals = goals;
		if (campaign.active) void this.choose(campaign.active.id);
	}

	/** Make campaign `id` the destination, and look the research up in its scope. */
	async choose(id: string) {
		if (this.adding || !this.open) return;
		const token = ++this.token;
		this.campaignId = id;
		this.check = null;
		this.error = null;
		try {
			const check = await campaign.checkGoals(id, this.keys);
			if (token === this.token) this.check = check;
		} catch (e) {
			if (token === this.token) this.error = message(e);
		}
	}

	retry() {
		if (this.campaignId) void this.choose(this.campaignId);
	}

	/** Add the goals and make their campaign the active one. Stays open if that fails. */
	async add() {
		const id = this.campaignId;
		if (!id || !this.canAdd) return;
		const token = this.token;
		this.adding = true;
		this.error = null;
		try {
			const check = await campaign.addGoals(id, this.keys);
			if (token !== this.token) return;
			// The campaign was edited since it was checked.
			if (!canAdd(check)) {
				this.check = check;
				return;
			}
			if (campaign.activeId !== id) campaign.activate(id);
			this.reset();
		} catch (e) {
			if (token === this.token) this.error = message(e);
		} finally {
			this.adding = false;
		}
	}

	/** Close without adding anything (not while the goals are being saved). */
	close() {
		if (!this.adding) this.reset();
	}

	reset() {
		this.token++;
		this.goals = [];
		this.campaignId = null;
		this.check = null;
		this.error = null;
	}

	private get keys() {
		return this.goals.map((g) => g.key);
	}
}

export const goalRequest = new GoalRequest();

onDataChanged(() => goalRequest.reset());
