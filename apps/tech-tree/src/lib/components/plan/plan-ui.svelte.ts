// UI state of the research planner shared by the plan toolbar, the plan panel and the
// detail panel (Svelte 5 runes). Campaign data itself lives in `#lib/campaign.svelte.ts`.
import Ban from '@lucide/svelte/icons/ban';
import Circle from '@lucide/svelte/icons/circle';
import CircleCheck from '@lucide/svelte/icons/circle-check';
import Hourglass from '@lucide/svelte/icons/hourglass';
import Lock from '@lucide/svelte/icons/lock';
import type { Component } from 'svelte';
import type { Campaign, EntityKey, PlanStatus } from '#lib/api.ts';
import { app, type Page } from '#lib/state.svelte.ts';

/** Icon of each plan status (its words: `campaign.view.label`). `available` is drawn filled. */
export const STATUS_ICONS: Record<PlanStatus, Component> = {
	done: CircleCheck,
	available: Circle,
	notUnlocked: Hourglass,
	locked: Lock,
	unobtainable: Ban
};

const PANEL_KEY = 'ti-tech-tree:plan-panel';

function loadPanel(): boolean {
	try {
		return typeof localStorage === 'undefined' || localStorage.getItem(PANEL_KEY) !== '0';
	} catch {
		return true;
	}
}

/** "Scenario · Faction" of a campaign; an unknown name shows as is. */
export function campaignScope({ scenario, faction }: Campaign): string {
	const label = (items: { name: string; label: string }[] | undefined, name: string) =>
		items?.find((i) => i.name === name)?.label ?? name;
	return `${label(app.meta?.scenarios, scenario)} · ${label(app.meta?.factions, faction)}`;
}

/** What led to the plan page through "View plan", so that it can lead back there. */
export interface PlanOrigin {
	/** As in "Back to <label>". */
	label: string;
	/** Show it again, once the page it was opened on is back. */
	reopen: () => void;
}

class PlanUi {
	/** Set while the plan page can go back to where it was opened from. */
	origin = $state.raw<PlanOrigin | null>(null);
	private place: { page: Page; selected: EntityKey | null; panelOpen: boolean } | null = null;

	/** Show research `key` on the plan page. The caller closes `origin` (e.g. a dialog). */
	viewPlan(key: EntityKey, origin: PlanOrigin) {
		this.place = { page: app.page, selected: app.selected, panelOpen: app.panelOpen };
		this.origin = origin;
		app.page = 'plan';
		app.selected = key;
		app.focus = key;
		app.panelOpen = true;
	}

	/** Back to where `viewPlan` was called. */
	goBack() {
		const { origin, place } = this;
		if (!origin || !place) return;
		this.origin = null;
		Object.assign(app, place);
		origin.reopen();
	}

	/** Plan panel on the plan page (left; the detail panel stays on the right). Open by default. */
	panelOpen = $state(loadPanel());
	/** "New campaign" dialog (opened from the switcher and the plan panel's empty state). */
	creating = $state(false);

	togglePanel(open = !this.panelOpen) {
		this.panelOpen = open;
		try {
			localStorage.setItem(PANEL_KEY, open ? '1' : '0');
		} catch {
			// Storage unavailable: the choice lasts for the session.
		}
	}
}

export const planUi = new PlanUi();
