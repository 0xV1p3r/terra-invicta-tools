// Updating the active campaign from a game save, or undoing the last update (Svelte 5 runes):
// choose a save, preview what it changes, apply. The backend works out the preview
// (src-tauri/src/save_update.rs); applying it goes through the campaign's edit queue.
import { api, type ResearchPreview, type SaveCandidate } from '#lib/api.ts';
import { campaign, message } from '#lib/campaign.svelte.ts';
import { dataRevision } from '#lib/data.svelte.ts';
import { chosenScope } from '#lib/scope.svelte.ts';

/** What a preview is made from: the save at `path`, or the state before the last update. */
type Source = { kind: 'save'; path: string } | { kind: 'undo' };

class SaveUpdate {
	/** Campaign being updated; null = the dialog is closed. */
	campaignId = $state<string | null>(null);
	/** Null while choosing a save. */
	source = $state.raw<Source | null>(null);
	/** Null while loading (or after `error`). */
	preview = $state.raw<ResearchPreview | null>(null);
	/** Recent saves to choose from (null until read). */
	saves = $state.raw<SaveCandidate[] | null>(null);
	/** Why the preview, the list of saves or applying failed. */
	error = $state<string | null>(null);
	/** The user agreed to lose progress (see `risky`). */
	confirmed = $state(false);
	applying = $state(false);

	/** Data revision the preview was made with. */
	private data = $state(0);
	/** Bumped by every step, so answers to an abandoned one are dropped. */
	private token = 0;

	/** The campaign was deleted or switched away from: there is nothing left to update. */
	get gone(): boolean {
		return this.campaignId !== null && campaign.active?.id !== this.campaignId;
	}

	/** The campaign was edited, or other data loaded, since the preview: it must be made again. */
	get stale(): boolean {
		return (
			this.preview !== null &&
			!this.applying &&
			(campaign.active?.updated !== this.preview.candidate.updated ||
				dataRevision.current !== this.data)
		);
	}

	/** The save looks older than, or from another playthrough than, the campaign: ask first. */
	get risky(): boolean {
		const p = this.preview;
		if (!p || p.kind === 'undo') return false;
		return p.older || p.otherPlaythrough || p.completions.some((c) => c.to < c.from);
	}

	get canApply(): boolean {
		return (
			this.preview !== null &&
			this.preview.kind !== 'unchanged' &&
			!this.stale &&
			!this.applying &&
			(!this.risky || this.confirmed)
		);
	}

	/** Preview the linked save as it is now. */
	refresh() {
		const path = campaign.active?.save?.path;
		return path ? this.previewSave(path) : Promise.resolve();
	}

	previewSave(path: string) {
		return this.load({ kind: 'save', path });
	}

	previewUndo() {
		return this.load({ kind: 'undo' });
	}

	/** Make the same preview again (after `error` or when `stale`). */
	retry() {
		return this.source ? this.load(this.source) : this.choose();
	}

	/** Choose a save: reads the recent ones where the linked save is, else in the game's folder. */
	async choose() {
		const active = campaign.active;
		if (!active) return;
		const token = this.start(active.id, null);
		this.saves = null;
		try {
			const dir = await api.saveDir(active.save?.path);
			const saves = dir ? await api.recentSaves(dir, $state.snapshot(active)) : [];
			if (token === this.token) this.saves = saves;
		} catch (e) {
			if (token !== this.token) return;
			this.saves = [];
			this.error = message(e);
		}
	}

	/** Choose any file; cancelling leaves the dialog as it is. */
	async browse() {
		const id = this.campaignId;
		try {
			const dir = await api.saveDir(campaign.active?.save?.path).catch(() => null);
			const path = await api.pickSaveFile('Choose a Terra Invicta save', dir ?? undefined);
			if (path && id && this.campaignId === id) await this.previewSave(path);
		} catch (e) {
			if (this.campaignId === id) this.error = message(e);
		}
	}

	/** Save the previewed campaign. Closes once saved; stays open with `error` or `stale`. */
	async apply() {
		if (!this.preview || !this.canApply) return;
		this.applying = true;
		this.error = null;
		try {
			if (await campaign.applyPreview(this.preview.candidate, this.data)) this.reset();
		} catch (e) {
			this.error = message(e);
		} finally {
			this.applying = false;
		}
	}

	/** Close without changing the campaign (not while the update is being saved). */
	close() {
		if (!this.applying) this.reset();
	}

	private reset() {
		this.start(null, null);
		this.saves = null;
	}

	/** Enter a step with nothing loaded yet; returns its token. */
	private start(id: string | null, source: Source | null): number {
		this.campaignId = id;
		this.source = source;
		this.preview = null;
		this.error = null;
		this.confirmed = false;
		return ++this.token;
	}

	private async load(source: Source) {
		const id = campaign.active?.id;
		if (!id || this.applying) return;
		const token = this.start(id, source);
		const data = dataRevision.current;
		const lang = chosenScope.current.lang;
		try {
			const base = await campaign.settled(id);
			if (!base || token !== this.token) return;
			const preview = await (source.kind === 'undo'
				? api.previewUndo(lang, base)
				: api.previewSave(lang, source.path, base));
			if (token !== this.token) return;
			this.data = data;
			this.preview = preview;
		} catch (e) {
			if (token === this.token) this.error = message(e);
		}
	}
}

export const saveUpdate = new SaveUpdate();
