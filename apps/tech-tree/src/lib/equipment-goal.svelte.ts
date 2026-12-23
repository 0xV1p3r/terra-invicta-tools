// Planning the research for an item of equipment (Svelte 5 runes): choose a campaign if none is
// shown, preview what the goal changes, decide its "any of" requirements, apply. The backend
// works the preview out; goals and picks are saved as one edit, or not at all.
import type { Campaign, EntityKey, EntityRef, PlanChoice, PlanPick } from '#lib/api.ts';
import { campaign, message } from '#lib/campaign.svelte.ts';
import { dataRevision, onDataChanged } from '#lib/data.svelte.ts';
import { equipmentApi, type GoalPreview, type RouteChoice } from '#lib/equipment.ts';
import type { Pin } from '#lib/equipment-view.ts';
import { chosenScope } from '#lib/scope.svelte.ts';
import { settings } from '#lib/settings.svelte.ts';
import { app } from '#lib/state.svelte.ts';

/** An "any of" requirement: group `group` of `node`. */
const choiceId = (node: EntityKey, group: number) => `${node}|${group}`;
const idOf = (choice: PlanChoice) => choiceId(choice.node.key, choice.group);
const pickId = (pick: PlanPick) => choiceId(pick.node, pick.group);

/** What a preview was made from. */
interface Basis {
	campaign: Campaign;
	data: number;
	lang: string;
	spoilers: boolean;
}

class EquipmentGoal {
	/** The item to plan research for; null = the dialog is closed. */
	item = $state.raw<Pin | null>(null);
	/** More equipment to plan for with it (a drive's power plant). */
	extras = $state.raw<readonly EntityRef[]>([]);
	/** The campaign it is planned in; null while choosing one. */
	campaignId = $state<string | null>(null);
	/** Stays up while a newer one loads. */
	preview = $state.raw<GoalPreview | null>(null);
	/** Why the preview or saving failed. */
	error = $state<string | null>(null);
	loading = $state(false);
	applying = $state(false);
	/** Set once saved: the goals that were added. */
	added = $state.raw<EntityRef[] | null>(null);

	/** The player's decisions here: an option, or Auto's choice whatever it is. */
	private picks = $state.raw<readonly PlanPick[]>([]);
	private auto = $state.raw<readonly string[]>([]);
	private basis = $state.raw<Basis | null>(null);
	/** Bumped by every step, so answers to an abandoned one are dropped. */
	private token = 0;

	get open(): boolean {
		return this.item !== null;
	}

	get campaign(): Campaign | null {
		return campaign.list?.find((c) => c.id === this.campaignId) ?? null;
	}

	/** The campaign was deleted or switched away from: there is nothing left to plan. */
	get gone(): boolean {
		return this.campaignId !== null && campaign.activeId !== this.campaignId;
	}

	/** What the preview was made from changed since: it must be made again. */
	get stale(): boolean {
		const { basis } = this;
		return (
			basis !== null &&
			!this.applying &&
			!this.added &&
			(campaign.active?.updated !== basis.campaign.updated ||
				dataRevision.current !== basis.data ||
				chosenScope.current.lang !== basis.lang ||
				settings.wikiSpoilers !== basis.spoilers)
		);
	}

	/** Requirements the player still has to decide. */
	get undecided(): RouteChoice[] {
		return (this.preview?.choices ?? []).filter(
			(c) => c.undecided && !this.auto.includes(idOf(c.choice))
		);
	}

	get canApply(): boolean {
		return (
			!!this.preview?.candidate &&
			!this.undecided.length &&
			!this.stale &&
			!this.gone &&
			!this.loading &&
			!this.applying &&
			!this.added
		);
	}

	/** Preview planning for `item`, in the campaign on the page or one to choose first. */
	ask(item: Pin) {
		if (this.applying) return;
		this.reset();
		this.item = item;
		if (app.equipmentInCampaign && campaign.active) {
			this.campaignId = campaign.active.id;
			void this.load();
		}
	}

	/** Plan in campaign `id`, which the equipment page then shows distances for. */
	choose(id: string) {
		if (!this.item || this.applying) return;
		if (campaign.activeId !== id) campaign.activate(id);
		app.equipmentInCampaign = true;
		this.campaignId = id;
		void this.load();
	}

	/** What a requirement is set to: an option, `auto`, or null while it is undecided. */
	decision({ choice, undecided }: RouteChoice): EntityKey | 'auto' | null {
		if (choice.picked) return choice.chosen;
		return undecided && !this.auto.includes(idOf(choice)) ? null : 'auto';
	}

	/**
	 * What the campaign has picked for it already. A preview can replace that pick but not take it
	 * back, so Auto is not on offer then. A pick that can't be followed counts for nothing.
	 */
	savedPick({ choice }: RouteChoice): EntityKey | null {
		const pick = this.basis?.campaign.picks.find((p) => pickId(p) === idOf(choice));
		return choice.options.some((o) => o.entity.key === pick?.option) ? pick!.option : null;
	}

	decide({ choice }: RouteChoice, option: EntityKey | 'auto') {
		if (this.applying) return;
		const id = idOf(choice);
		this.picks = this.picks.filter((p) => pickId(p) !== id);
		this.auto = this.auto.filter((a) => a !== id);
		if (option === 'auto') this.auto = [...this.auto, id];
		else this.picks = [...this.picks, { node: choice.node.key, group: choice.group, option }];
		void this.load();
	}

	/** Plan for `entity` too, or no longer. */
	toggleExtra(entity: EntityRef) {
		if (this.applying) return;
		const without = this.extras.filter((e) => e.key !== entity.key);
		this.extras = without.length < this.extras.length ? without : [...this.extras, entity];
		void this.load();
	}

	/** Make the preview again (after `error` or when `stale`). */
	retry() {
		void this.load();
	}

	/** Save the previewed goals and picks as one edit. */
	async apply() {
		const { preview, basis } = this;
		if (!preview?.candidate || !basis || !this.canApply) return;
		const token = this.token;
		this.applying = true;
		this.error = null;
		try {
			const saved = await campaign.applyPreview(preview.candidate, basis.data);
			if (token !== this.token) return;
			if (!saved) this.error = 'The campaign changed meanwhile. Preview it again.';
			else {
				const before = basis.campaign.goals;
				const goals = preview.targets.flatMap((t) => (t.goal ? [t.goal] : []));
				this.added = goals.filter(
					(g, i) => !before.includes(g.key) && goals.findIndex((o) => o.key === g.key) === i
				);
			}
		} catch (e) {
			if (token === this.token) this.error = message(e);
		} finally {
			this.applying = false;
		}
	}

	/** Close; nothing was changed unless it was applied (not while that is being saved). */
	close() {
		if (!this.applying) this.reset();
	}

	reset() {
		this.token++;
		this.item = this.campaignId = this.preview = this.basis = this.error = this.added = null;
		this.extras = this.picks = this.auto = [];
		this.loading = false;
	}

	private async load() {
		const { item, campaignId } = this;
		if (!item || !campaignId || this.applying) return;
		const token = ++this.token;
		this.loading = true;
		this.error = null;
		try {
			const base = await campaign.settled(campaignId);
			if (token !== this.token) return;
			if (!base) throw new Error('This campaign no longer exists.');
			const basis: Basis = {
				campaign: base,
				data: dataRevision.current,
				lang: chosenScope.current.lang,
				spoilers: settings.wikiSpoilers
			};
			const targets = [item.key, ...this.extras.map((e) => e.key)];
			const ask = () =>
				equipmentApi.previewGoals(basis.lang, base, targets, {
					picks: [...this.picks],
					// `undecided` holds back what the player has not left to Auto.
					acceptAuto: this.auto.length > 0,
					spoilers: basis.spoilers
				});
			let preview = await ask();
			if (token !== this.token) return;
			// A decision can make an earlier one pointless: don't save picks for steps that are gone.
			const asked = new Set(preview.choices.map((c) => idOf(c.choice)));
			const picks = this.picks.filter((p) => asked.has(pickId(p)));
			if (picks.length < this.picks.length) {
				this.picks = picks;
				preview = await ask();
				if (token !== this.token) return;
			}
			this.basis = basis;
			this.preview = preview;
		} catch (e) {
			if (token !== this.token) return;
			this.preview = this.basis = null;
			this.error = message(e);
		} finally {
			if (token === this.token) this.loading = false;
		}
	}
}

export const equipmentGoal = new EquipmentGoal();

onDataChanged(() => equipmentGoal.reset());
