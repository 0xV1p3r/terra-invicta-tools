// UI state of the research planner shared by the plan toolbar, the plan panel and the
// detail panel (Svelte 5 runes). Campaign data itself lives in `#lib/campaign.svelte.ts`.
import Ban from '@lucide/svelte/icons/ban';
import Circle from '@lucide/svelte/icons/circle';
import CircleCheck from '@lucide/svelte/icons/circle-check';
import Hourglass from '@lucide/svelte/icons/hourglass';
import Lock from '@lucide/svelte/icons/lock';
import type { Component } from 'svelte';
import type { PlanStatus } from '#lib/api.ts';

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

class PlanUi {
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
