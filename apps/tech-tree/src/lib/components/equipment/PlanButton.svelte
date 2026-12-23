<script lang="ts">
	// Opens the preview of planning an item's research, where there is something to plan.
	import Target from '@lucide/svelte/icons/target';
	import { Button } from '#lib/components/ui/button/index.js';
	import { equipmentGoal } from '#lib/equipment-goal.svelte.ts';
	import { equipment } from '#lib/equipment-table.svelte.ts';
	import { pinOf } from '#lib/equipment-view.ts';
	import { canPlan, type EquipmentRow } from '#lib/equipment.ts';

	let { row, compact = false }: { row: EquipmentRow; compact?: boolean } = $props();

	/** At the thruster count on show, which decides what power plant a drive needs. */
	const item = $derived({
		...pinOf(row),
		key: row.variants.find((v) => v.thrusters === equipment.view.thrusters)?.key ?? row.entity.key
	});
	const offered = $derived(
		canPlan(row.unlock) &&
			(!equipment.inCampaign || (!!row.research && row.research.state !== 'complete')) &&
			!(equipment.inCampaign && row.research?.goal)
	);
</script>

{#if offered}
	<Button
		variant={compact ? 'ghost' : 'outline'}
		size="sm"
		class={compact ? 'h-7 px-2 text-muted-foreground hover:text-foreground' : ''}
		aria-label="Plan research for {row.name}"
		data-cell="plan"
		onclick={() => equipmentGoal.ask(item)}
	>
		<Target /> Plan…
	</Button>
{/if}
