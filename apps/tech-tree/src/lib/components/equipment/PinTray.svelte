<script lang="ts">
	// The pinned items below the table, and the way to their comparison.
	import GitCompareArrows from '@lucide/svelte/icons/git-compare-arrows';
	import X from '@lucide/svelte/icons/x';
	import { Button } from '#lib/components/ui/button/index.js';
	import { equipment } from '#lib/equipment-table.svelte.ts';
	import { MAX_PINS, MIN_COMPARED, safeName } from '#lib/equipment-view.ts';
	import { settings } from '#lib/settings.svelte.ts';

	const pins = $derived(equipment.view.pins);
	const missing = $derived(equipment.compared.filter((c) => c.gone).length);
</script>

<section
	class="flex shrink-0 flex-wrap items-center gap-2 border-t bg-card px-4 py-2 text-sm"
	aria-label="Pinned to compare"
>
	{#if pins.length}
		<ul class="flex min-w-0 flex-wrap gap-1.5">
			{#each equipment.compared as { pin, gone } (pin.key)}
				{@const name = safeName(pin, settings.wikiSpoilers)}
				<li
					class="flex h-8 max-w-60 items-center gap-1 rounded-md border pl-2.5 {gone
						? 'border-dashed text-muted-foreground'
						: ''}"
				>
					<span class="truncate" title={name}>{name}</span>
					<Button
						variant="ghost"
						size="icon"
						class="size-7 shrink-0"
						aria-label="Unpin {name}"
						onclick={() => equipment.unpin(pin.key)}
					>
						<X class="size-3.5" />
					</Button>
				</li>
			{/each}
		</ul>
	{/if}
	<p class="text-muted-foreground" role="status">
		{#if !pins.length}
			Pin {MIN_COMPARED} to {MAX_PINS} to compare them side by side.
		{:else if missing}
			{missing} not available in this scope, or hidden by the spoiler setting.
		{:else if pins.length < MIN_COMPARED}
			Pin one more to compare.
		{:else if equipment.full}
			That is as many as can be compared.
		{/if}
	</p>
	{#if pins.length}
		<div class="ml-auto flex gap-2">
			<Button variant="ghost" size="sm" onclick={() => equipment.clearPins()}>Unpin all</Button>
			<Button
				size="sm"
				disabled={pins.length < MIN_COMPARED}
				onclick={() => (equipment.comparing = true)}
			>
				<GitCompareArrows /> Compare{pins.length < MIN_COMPARED ? '' : ` ${pins.length}`}
			</Button>
		</div>
	{/if}
</section>
