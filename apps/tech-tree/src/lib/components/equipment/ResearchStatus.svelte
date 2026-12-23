<script lang="ts">
	// How an item is unlocked and, in a campaign, where that research stands. Shared by the table
	// and the comparison.
	import Check from '@lucide/svelte/icons/check';
	import CircleQuestionMark from '@lucide/svelte/icons/circle-question-mark';
	import Lock from '@lucide/svelte/icons/lock';
	import Route from '@lucide/svelte/icons/route';
	import Target from '@lucide/svelte/icons/target';
	import { campaign } from '#lib/campaign.svelte.ts';
	import Tip from '#lib/components/toolbar/Tip.svelte';
	import { equipment } from '#lib/equipment-table.svelte.ts';
	import { unlockText } from '#lib/equipment-view.ts';
	import type { EquipmentRow } from '#lib/equipment.ts';

	let { row }: { row: EquipmentRow } = $props();

	const unlock = $derived(unlockText(row.unlock));
	const project = $derived('project' in row.unlock ? row.unlock.project : null);

	const standing = $derived.by(() => {
		const { research } = row;
		if (!equipment.inCampaign || !research) return null;
		if (research.state === 'complete') return { label: 'Researched', icon: Check };
		if (research.goal) return { label: 'Goal', icon: Target };
		if (research.state === 'planned') return { label: 'In the plan', icon: Route };
		// The campaign's own words, which also tell why a project is not unlocked yet.
		const label = project && campaign.view.label(project.key);
		return label ? { label, icon: null } : null;
	});
	const Icon = $derived(
		standing
			? standing.icon
			: row.unlock.kind === 'starting'
				? Check
				: row.unlock.kind === 'unknown'
					? CircleQuestionMark
					: row.unlock.kind === 'route'
						? null
						: Lock
	);
	const done = $derived(
		row.research?.state === 'complete' ? equipment.inCampaign : row.unlock.kind === 'starting'
	);
</script>

{#if row.unlock.kind === 'route' || standing}
	<span class="grid min-w-0">
		{#if standing}
			<span class="flex items-center gap-1 {done ? 'text-success' : ''}">
				{#if Icon}<Icon class="size-3.5 shrink-0" />{/if}{standing.label}
			</span>
		{/if}
		{#if project}
			<span
				class={standing ? 'truncate text-xs text-muted-foreground' : 'truncate'}
				title={project.name}
			>
				{project.name}
			</span>
		{/if}
	</span>
{:else}
	<Tip text={unlock.hint}>
		<!-- Focusable, so that the explanation is there for the keyboard too. -->
		<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
		<span
			tabindex="0"
			class="flex items-center gap-1 rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-ring {done
				? 'text-success'
				: 'text-muted-foreground'}"
		>
			{#if Icon}<Icon class="size-3.5 shrink-0" />{/if}{unlock.label}
		</span>
	</Tip>
{/if}
