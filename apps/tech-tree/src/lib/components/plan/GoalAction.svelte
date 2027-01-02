<script lang="ts">
	// Offers research as goals outside the planner (the wiki): names the campaign they would go to,
	// where the research stands in that campaign's own scenario and faction, and leads to the plan
	// and back. Without a campaign, or for another one, the destination is chosen first
	// (GoalDialog). Marking research completed stays in the planner.
	import Route from '@lucide/svelte/icons/route';
	import Target from '@lucide/svelte/icons/target';
	import { campaign } from '#lib/campaign.svelte.ts';
	import { sectionHeading } from '#lib/components/styles.ts';
	import { Button } from '#lib/components/ui/button/index.js';
	import { goalRequest } from '#lib/goal-request.svelte.ts';
	import { canAdd, checkGoals, describeStanding, type ResearchGoal } from '#lib/goals.ts';
	import GoalButton from './GoalButton.svelte';
	import { campaignScope, planUi, type PlanOrigin } from './plan-ui.svelte.ts';

	let {
		goals,
		origin,
		onviewplan
	}: {
		/** Research to offer, in the order it would be planned. */
		goals: ResearchGoal[];
		/** Where the plan page's "Back to …" leads. */
		origin: PlanOrigin;
		/** The plan page is about to show: close what covers it. */
		onviewplan?: () => void;
	} = $props();

	const keys = $derived(goals.map((g) => g.key));
	const active = $derived(campaign.active);
	const status = $derived(campaign.view.plan?.status);
	const check = $derived(active && status ? checkGoals(keys, status, active.goals) : null);
	const isGoal = $derived(keys.length === 1 && campaign.view.isGoal(keys[0]));
	/** Research the plan page can show: a goal, or a step towards one. */
	const inPlan = $derived(
		keys.find((k) => campaign.view.isGoal(k) || campaign.view.stepNumber(k) !== undefined)
	);
	let error = $state<string | null>(null);

	const standing = $derived(
		active && check ? describeStanding(campaign.view, check, goals, campaignScope(active)) : null
	);

	function viewPlan() {
		if (!inPlan) return;
		onviewplan?.();
		planUi.viewPlan(inPlan, origin);
	}
</script>

<section class="mt-4 grid gap-2 rounded-lg border p-3 text-sm" aria-label="Research plan">
	<h3 class={sectionHeading}>Research plan</h3>
	{#if active}
		<p class="min-w-0 break-words">
			<span class="font-medium">{active.name}</span>
			<span class="text-muted-foreground"> · {campaignScope(active)}</span>
		</p>
	{/if}
	<p class="text-muted-foreground" role="status">
		{#if !active}
			Add this to a campaign's goals to plan the research it needs.
		{:else if check}
			{standing}
		{:else if campaign.error && !campaign.loading}
			Could not load this campaign's plan.
		{:else}
			Loading plan…
		{/if}
	</p>
	{#if error}<p class="break-words text-destructive" role="alert">{error}</p>{/if}
	<div class="flex flex-wrap gap-2">
		{#if active && check && (isGoal || canAdd(check))}
			<GoalButton {keys} onerror={(e) => (error = e)} />
		{/if}
		{#if inPlan}
			<Button variant="outline" size="sm" onclick={viewPlan}><Route /> View plan</Button>
		{/if}
		<Button variant={active ? 'ghost' : 'outline'} size="sm" onclick={() => goalRequest.ask(goals)}>
			{#if active}Other campaign…{:else}<Target /> Add to a campaign…{/if}
		</Button>
	</div>
</section>
