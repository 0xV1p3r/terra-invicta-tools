// Research planning state: saved campaigns, the active one and its plan (Svelte 5 runes).
// The backend computes statuses and plans (src-tauri/src/campaigns.rs); this keeps the
// campaign being edited, saves every change and refetches the plan.
import { api, type Campaign, type EntityKey, type PlanResult } from '#lib/api.ts';
import { CampaignEdits, type Edit } from '#lib/campaign-edits.ts';
import { dataRevision } from '#lib/data.svelte.ts';
import { canAdd, checkGoals, type GoalCheck } from '#lib/goals.ts';
import { planInputKey, PlanView, type PlanActions } from '#lib/plan-view.ts';
import { chosenScope } from '#lib/scope.svelte.ts';

const ACTIVE_KEY = 'ti-tech-tree:campaign';

function loadActive(): string | null {
	try {
		return typeof localStorage === 'undefined' ? null : localStorage.getItem(ACTIVE_KEY);
	} catch {
		return null;
	}
}

/** A campaign's scenario and faction, which the plan page shows the data in. */
export interface PlanScope {
	scenario: string;
	faction: string;
}

/** An un-mark awaiting confirmation: `lost` would be un-marked with `key` in campaign `id`. */
export interface PendingUnmark {
	id: string;
	key: EntityKey;
	lost: EntityKey[];
}

export const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

function gone(): never {
	throw new Error('This campaign no longer exists.');
}

class CampaignState {
	/** Saved campaigns, most recently saved first (null until loaded). */
	list = $state<Campaign[] | null>(null);
	/** Id of the campaign being planned; null = none (the tree shows no statuses). */
	activeId = $state<string | null>(loadActive());
	/** Plan of the active campaign; stays on screen while a newer one loads. */
	plan = $state.raw<PlanResult | null>(null);
	/** `planInput` the plan was computed for. */
	private planKey = $state<string | null>(null);
	loading = $state(false);
	/** Why the last action (an edit, import, …) failed; kept until the next one or a dismissal. */
	private actionError = $state<string | null>(null);
	/** Why the plan could not be loaded; gone once it loads. */
	private planError = $state<string | null>(null);

	/**
	 * What to tell the user went wrong. A failed write also refetches the plan (the campaign goes
	 * back to what it was), so loading a plan must not clear the error of an action.
	 */
	get error(): string | null {
		return this.actionError ?? this.planError;
	}
	set error(error: string | null) {
		this.actionError = error;
		this.planError = null;
	}

	/**
	 * The active campaign's plan as the views show it (statuses, steps, goals, labels); empty
	 * without a campaign. Rebuilt on every plan and campaign edit.
	 */
	view = $derived(new PlanView(this.plan, this.active));

	/**
	 * The plan matches the campaign as it is now: shown plans stay up while a newer one loads (or
	 * after loading it failed), so their statuses may predate the latest edit (e.g. a requirement
	 * just un-marked). Current only when computed for the present `planInput`.
	 */
	get planCurrent(): boolean {
		return this.plan !== null && this.planKey === this.planInput;
	}

	get active(): Campaign | null {
		return this.list?.find((c) => c.id === this.activeId) ?? null;
	}

	// Strings, so readers of `scope` only rerun when the scope changes, not on every edit.
	private scenario = $derived(this.active?.scenario ?? null);
	private faction = $derived(this.active?.faction ?? null);

	/** The active campaign's scenario and faction (null without one): the plan page's data scope. */
	get scope(): PlanScope | null {
		const { scenario, faction } = this;
		return scenario && faction ? { scenario, faction } : null;
	}

	/**
	 * Key of what the active campaign's plan depends on (see `planInputKey`), including the
	 * loaded data: the plan is refetched when it changes.
	 */
	get planInput(): string {
		return planInputKey(this.active, chosenScope.current.lang, dataRevision.current);
	}

	/** The planner actions on offer for a tech or project (see `PlanView.actions`). */
	actionsFor(key: EntityKey): PlanActions {
		return this.view.actions(key, this.planCurrent);
	}

	async load() {
		try {
			this.list = await api.listCampaigns();
			if (this.activeId && !this.active) this.activate(null);
		} catch (e) {
			this.list = [];
			this.actionError = message(e);
		}
	}

	/** Plan for `id` (null = stop planning). The plan page shows the campaign's scope. */
	activate(id: string | null) {
		this.activeId = id;
		this.plan = null;
		this.planKey = null;
		this.error = null;
		try {
			if (id) localStorage.setItem(ACTIVE_KEY, id);
			else localStorage.removeItem(ACTIVE_KEY);
		} catch {
			// Storage unavailable: the choice lasts for the session.
		}
	}

	async create(name: string, scenario: string, faction: string) {
		const saved = await this.write({
			id: '',
			name,
			scenario,
			faction,
			completed: [],
			goals: [],
			picks: [],
			save: null,
			updated: 0
		});
		if (saved) this.activate(saved.id);
		return saved;
	}

	/** Pick a save file (starting in the game's save folder) and import it into a new campaign. */
	async importSaveFile() {
		const dir = await api.saveDir().catch(() => null);
		const path = await this.call(() =>
			api.pickSaveFile('Import a Terra Invicta save', dir ?? undefined)
		);
		return path ? this.importSave(path) : null;
	}

	/** A new campaign from the game save at `path` (activated). */
	async importSave(path: string) {
		const imported = await this.call(() => api.importSave(chosenScope.current.lang, path));
		const saved = imported && (await this.write(imported));
		if (saved) this.activate(saved.id);
		return saved;
	}

	/** Campaign `id` once its queued edits are saved (null: deleted). */
	async settled(id: string): Promise<Campaign | null> {
		let settled: Campaign | null = null;
		await this.edits.edit(id, (c) => {
			settled = c;
			return null;
		});
		return settled;
	}

	/**
	 * Save a previewed campaign (see `ResearchPreview`), made with data revision `data`. Resolves
	 * with false, changing nothing, if anything the preview was made from is no longer current:
	 * the campaign was edited, deleted or switched away from, or other data loaded. The candidate
	 * still has the `updated` of the campaign it was made from. Rejects if saving fails.
	 */
	async applyPreview(candidate: Campaign, data: number): Promise<boolean> {
		this.actionError = null;
		const saved = await this.edits.edit(candidate.id, (c) =>
			c.updated === candidate.updated &&
			this.activeId === candidate.id &&
			dataRevision.current === data
				? candidate
				: null
		);
		return saved !== null;
	}

	rename(id: string, name: string) {
		return this.edit(id, (c) => ({ ...c, name }));
	}

	async remove(id: string) {
		await this.call(() => this.edits.remove(id));
	}

	// ---- edits of the active campaign (each one is saved) ----

	/**
	 * Mark `key` completed; `withPrereqs` also marks everything it still needs. The backend
	 * refuses research with an unmarked requirement otherwise.
	 */
	markDone(key: EntityKey, withPrereqs = false) {
		const lang = chosenScope.current.lang;
		return this.edit(this.activeId, (c) => api.planMark(lang, c, key, withPrereqs));
	}

	/**
	 * Un-mark `key` in the active campaign if no other completed research needs it. Otherwise
	 * nothing changes yet: resolves with what would be un-marked with it, to confirm
	 * (`confirmUnmark`); null once un-marked (or on an error, see `error`).
	 */
	unmark(key: EntityKey): Promise<PendingUnmark | null> {
		return this.activeId ? this.unmarkIn(this.activeId, key, []) : Promise.resolve(null);
	}

	/**
	 * Un-mark `p.key` and the research confirmed with it, in the campaign it was asked for. The
	 * backend works the cascade out again on the campaign as it is by then: if that differs from
	 * the confirmed one, nothing changes and this resolves with the new one to confirm.
	 */
	confirmUnmark(p: PendingUnmark): Promise<PendingUnmark | null> {
		return this.unmarkIn(p.id, p.key, p.lost);
	}

	private async unmarkIn(id: string, key: EntityKey, confirmed: EntityKey[]) {
		const lang = chosenScope.current.lang;
		let pending: PendingUnmark | null = null;
		await this.edit(id, async (c) => {
			const result = await api.planUnmark(lang, c, key, confirmed);
			if (result.kind === 'done') return result.campaign;
			pending = { id, key, lost: result.lost };
			return null;
		});
		return pending;
	}

	/**
	 * Times a repeatable project or end-game tech was completed (at least 1; `unmark` un-marks).
	 * The backend refuses research with an unmarked requirement, as for `markDone`.
	 */
	setCompletions(key: EntityKey, count: number) {
		const lang = chosenScope.current.lang;
		const n = Math.max(1, Math.floor(count));
		return this.edit(this.activeId, (c) => api.planSetCount(lang, c, key, n));
	}

	/** Add a goal to the active campaign (see `addGoals`); errors go to `error`. */
	async addGoal(key: EntityKey) {
		const id = this.activeId;
		if (id) await this.call(() => this.addGoals(id, [key]));
	}

	/**
	 * Add research to the end of campaign `id`'s goals, in the order given, as one edit: all of it
	 * or, if any can't be researched there, none. What is planned or researched already is left
	 * out. Resolves with the check the edit was made on (it was saved if `canAdd(check)`).
	 * Rejects when the campaign is gone or saving fails.
	 */
	async addGoals(id: string, keys: readonly EntityKey[]): Promise<GoalCheck> {
		this.actionError = null;
		let check: GoalCheck | null = null;
		await this.edits.edit(id, async (c) => {
			check = await this.check(c, keys);
			if (!canAdd(check)) return null;
			c.goals.push(...check.add);
			return c;
		});
		return check ?? gone();
	}

	/** Where research stands in campaign `id`, once its queued edits are saved. Changes nothing. */
	async checkGoals(id: string, keys: readonly EntityKey[]): Promise<GoalCheck> {
		return this.check((await this.settled(id)) ?? gone(), keys);
	}

	private async check(c: Campaign, keys: readonly EntityKey[]): Promise<GoalCheck> {
		const plan = await api.getPlan(chosenScope.current.lang, c);
		return checkGoals(keys, plan.status, c.goals);
	}

	removeGoal(key: EntityKey) {
		return this.edit(this.activeId, (c) => {
			c.goals = c.goals.filter((g) => g !== key);
			return c;
		});
	}

	/**
	 * Move a goal `by` places (negative: earlier; goals are planned in order). Relative to where
	 * the goal is when the edit runs, so quick clicks queued behind other edits each count.
	 */
	moveGoal(key: EntityKey, by: number) {
		return this.edit(this.activeId, (c) => {
			const from = c.goals.indexOf(key);
			const to = Math.max(0, Math.min(from + by, c.goals.length - 1));
			if (from < 0 || to === from) return null;
			c.goals.splice(from, 1);
			c.goals.splice(to, 0, key);
			return c;
		});
	}

	/** Research `option` for "any of" group `group` of `node` (null = let the plan choose). */
	pick(node: EntityKey, group: number, option: EntityKey | null) {
		return this.edit(this.activeId, (c) => {
			c.picks = c.picks.filter((p) => !(p.node === node && p.group === group));
			if (option) c.picks.push({ node, group, option });
			return c;
		});
	}

	// ---- plumbing ----

	/** Show `c` in the list, first (most recently saved). */
	private show(c: Campaign) {
		this.list = [c, ...(this.list ?? []).filter((x) => x.id !== c.id)];
	}

	/**
	 * Edits run one at a time per campaign, each on the campaign as the one before left it (see
	 * `CampaignEdits`), so quick edits never undo each other and none outlives a delete.
	 */
	private edits = new CampaignEdits({
		get: (id) => {
			const c = this.list?.find((x) => x.id === id);
			return c ? $state.snapshot(c) : null;
		},
		show: (c) => this.show(c),
		save: (c) => api.saveCampaign(c),
		remove: async (id) => {
			await api.deleteCampaign(id);
			this.list = (this.list ?? []).filter((c) => c.id !== id);
			if (this.activeId === id) this.activate(null);
		}
	});

	/** Edit and save campaign `id` (none: nothing happens); errors go to `error`. */
	private async edit(id: string | null, f: Edit): Promise<Campaign | null> {
		return id ? this.call(() => this.edits.edit(id, f)) : null;
	}

	/** Save a new campaign. */
	private async write(c: Campaign): Promise<Campaign | null> {
		const saved = await this.call(() => api.saveCampaign(c));
		if (saved) this.show(saved);
		return saved;
	}

	/**
	 * Run an action; its error goes to `error`. Clears the error of an earlier one as it starts, not
	 * as it succeeds: an edit queued behind a failing one must not hide that failure.
	 */
	private async call<T>(f: () => Promise<T>): Promise<T | null> {
		this.actionError = null;
		try {
			return await f();
		} catch (e) {
			this.actionError = message(e);
			return null;
		}
	}

	private planToken = 0;

	/**
	 * Refetch the plan of the active campaign (called by the effect below, on `planInput` changes,
	 * with the `key` it changed to).
	 */
	async refresh(c: Campaign | null, lang: string, key: string) {
		const token = ++this.planToken;
		if (!c || !c.id) {
			if (!c) this.plan = this.planKey = null;
			return;
		}
		this.loading = true;
		try {
			const plan = await api.getPlan(lang, c);
			if (token === this.planToken) {
				this.plan = plan;
				this.planKey = key;
				this.planError = null;
			}
		} catch (e) {
			if (token === this.planToken) this.planError = message(e);
		} finally {
			if (token === this.planToken) this.loading = false;
		}
	}
}

export const campaign = new CampaignState();

// Refetch the plan whenever what it depends on changes (see `planInput`): an edit, the
// language, or a data switch (same campaign, new build: statuses and steps may differ).
let planInput = '';
$effect.root(() => {
	$effect(() => {
		const input = campaign.planInput;
		if (input === planInput) return;
		planInput = input;
		const c = campaign.active;
		void campaign.refresh(c && $state.snapshot(c), chosenScope.current.lang, input);
	});
});
