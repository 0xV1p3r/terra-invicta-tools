<script lang="ts">
	// The thruster count drives are listed and compared at.
	import { pillItem } from '#lib/components/toolbar/Pill.svelte';
	import * as Select from '#lib/components/ui/select/index.js';
	import { equipment } from '#lib/equipment-table.svelte.ts';

	/** A ship takes one to six thrusters of a drive. */
	const COUNTS = [1, 2, 3, 4, 5, 6];
	const FEWEST = 'fewest';

	const view = $derived(equipment.view);
	const text = (n: number | null) =>
		n === null ? 'Fewest thrusters' : `${n} thruster${n === 1 ? '' : 's'}`;
</script>

<Select.Root
	type="single"
	bind:value={
		() => view.thrusters?.toString() ?? FEWEST,
		(value) => (view.thrusters = value === FEWEST ? null : Number(value))
	}
>
	<Select.Trigger
		size="sm"
		class="{pillItem} gap-1.5 pr-2 font-normal data-[size=sm]:h-8 data-[size=sm]:rounded-md"
		aria-label="Stats at: {text(view.thrusters)}"
	>
		{text(view.thrusters)}
	</Select.Trigger>
	<Select.Content>
		<Select.Item value={FEWEST} label={text(null)}>{text(null)}</Select.Item>
		{#each COUNTS as n (n)}
			<Select.Item value={String(n)} label={text(n)}>{text(n)}</Select.Item>
		{/each}
	</Select.Content>
</Select.Root>
