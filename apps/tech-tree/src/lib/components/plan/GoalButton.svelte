<script lang="ts">
	// Adds research to the active campaign's goals, or takes a goal out again. Shared by the
	// planner's controls and the pages that offer research as a goal (GoalAction).
	import Target from '@lucide/svelte/icons/target';
	import X from '@lucide/svelte/icons/x';
	import type { EntityKey } from '#lib/api.ts';
	import { campaign, message } from '#lib/campaign.svelte.ts';
	import { Button } from '#lib/components/ui/button/index.js';
	import { canAdd } from '#lib/goals.ts';

	let {
		keys,
		disabled = false,
		class: className,
		onerror
	}: {
		keys: EntityKey[];
		disabled?: boolean;
		class?: string;
		/** The goals could not be changed, and why (null: a new attempt starts). */
		onerror: (error: string | null) => void;
	} = $props();

	/** Only a single goal can be taken out: several may have been goals for other reasons too. */
	const goal = $derived(keys.length === 1 && campaign.view.isGoal(keys[0]) ? keys[0] : null);
	let busy = $state(false);

	async function change() {
		const id = campaign.active?.id;
		if (!id || busy) return;
		busy = true;
		onerror(null);
		try {
			if (goal) {
				if (!(await campaign.removeGoal(goal))) onerror(campaign.error);
			} else if (!canAdd(await campaign.addGoals(id, keys))) {
				onerror('Nothing was added: the campaign changed meanwhile.');
			}
		} catch (e) {
			onerror(message(e));
		} finally {
			busy = false;
		}
	}
</script>

<Button variant="outline" size="sm" class={className} disabled={disabled || busy} onclick={change}>
	{#if goal}
		<X /> Remove goal
	{:else}
		<Target /> {keys.length > 1 ? 'Add goals' : 'Add goal'}
	{/if}
</Button>
