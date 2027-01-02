<script lang="ts">
	import { assetUrl, type FactionInfo, type ScenarioInfo } from '#lib/api.ts';
	import { app } from '#lib/state.svelte.ts';
	import { pillItem } from '#lib/components/toolbar/Pill.svelte';
	import Tip from '#lib/components/toolbar/Tip.svelte';
	import { Badge } from '#lib/components/ui/badge/index.js';
	import * as Select from '#lib/components/ui/select/index.js';

	// Browsing allows all scenarios or factions. A campaign needs one of each.
	let {
		kind,
		value = $bindable(null),
		labelledby
	}: {
		kind: 'scenario' | 'faction';
		value: string | null;
		labelledby?: string;
	} = $props();

	const ALL = '__all__';
	const toolbar = $derived(!labelledby);
	const title = $derived(kind === 'scenario' ? 'Scenario' : 'Faction');
	const allLabel = $derived(`All ${kind}s`);
	const choices = $derived(
		kind === 'scenario' ? (app.meta?.scenarios ?? []) : (app.meta?.factions ?? [])
	);
	const selected = $derived(choices.find((item) => item.name === value));
	const label = $derived(selected?.label ?? (toolbar ? allLabel : `Choose a ${kind}`));
	const other = $derived(choices.filter((item) => 'listed' in item && !item.listed));
</script>

{#snippet icon(item?: ScenarioInfo | FactionInfo)}
	{#if item && 'icon' in item && item.icon}
		<img src={assetUrl(item.icon) ?? undefined} alt="" class="size-4 shrink-0 object-contain" />
	{/if}
{/snippet}

{#snippet trigger()}
	<Select.Trigger
		size={toolbar ? 'sm' : 'default'}
		class={toolbar
			? `${pillItem} w-44 justify-between gap-2 pr-2 data-[size=sm]:h-8 data-[size=sm]:rounded-md`
			: 'w-full'}
		aria-labelledby={labelledby}
		aria-label={toolbar ? `${title}: ${label}` : undefined}
	>
		<span class="flex min-w-0 items-center gap-1.5">
			{@render icon(selected)}<span class="truncate">{label}</span>
		</span>
	</Select.Trigger>
{/snippet}

{#snippet options(items: (ScenarioInfo | FactionInfo)[])}
	{#each items as item (item.name)}
		<Select.Item value={item.name} label={item.label}>
			{@render icon(item)}{item.label}
			{#if 'dlc' in item && item.dlc}<Badge variant="secondary" class="px-1 py-0 text-[10px]">
					DLC
				</Badge>{/if}
		</Select.Item>
	{/each}
{/snippet}

<Select.Root
	type="single"
	disabled={!app.meta}
	bind:value={() => value ?? (toolbar ? ALL : ''), (v) => (value = v === ALL ? null : v)}
>
	{#if toolbar}<Tip text="{title}: {label}">{@render trigger()}</Tip>{:else}{@render trigger()}{/if}
	<Select.Content>
		<Select.Group>
			{#if toolbar}<Select.Item value={ALL} label={allLabel}>{allLabel}</Select.Item>{/if}
			{@render options(choices.filter((item) => !('listed' in item) || item.listed))}
		</Select.Group>
		{#if other.length}
			<Select.Separator />
			<Select.Group>
				<Select.GroupHeading>Other</Select.GroupHeading>
				{@render options(other)}
			</Select.Group>
		{/if}
	</Select.Content>
</Select.Root>
