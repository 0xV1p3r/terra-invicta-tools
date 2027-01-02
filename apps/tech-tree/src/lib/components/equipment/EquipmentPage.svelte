<script lang="ts">
	// The equipment page: a table per category of ship parts and hab modules, or the pinned ones
	// side by side, and planning their research (EquipmentGoalDialog). State that outlives the page
	// is in `#lib/equipment-table.svelte.ts`.
	import SearchX from '@lucide/svelte/icons/search-x';
	import { tick, untrack } from 'svelte';
	import { campaign } from '#lib/campaign.svelte.ts';
	import { scopeLabel } from '#lib/components/scope/names.ts';
	import { sectionHeading } from '#lib/components/styles.ts';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Select from '#lib/components/ui/select/index.js';
	import { Skeleton } from '#lib/components/ui/skeleton/index.js';
	import { equipment } from '#lib/equipment-table.svelte.ts';
	import { CATEGORY_GROUPS, CATEGORY_LABELS } from '#lib/equipment-view.ts';
	import type { EquipmentCategory } from '#lib/equipment.ts';
	import EquipmentCompare from './EquipmentCompare.svelte';
	import EquipmentFilters from './EquipmentFilters.svelte';
	import EquipmentGoalDialog from './EquipmentGoalDialog.svelte';
	import EquipmentTable from './EquipmentTable.svelte';
	import PinTray from './PinTray.svelte';

	const { table } = equipment;
	const page = $derived(table.page?.category === equipment.category ? table.page : null);
	const label = $derived(CATEGORY_LABELS[equipment.category]);

	// Typing waits for a pause. Every other change loads before the next paint, so that rows of
	// another campaign or scope are never seen under the new one's name.
	let typed = { category: equipment.category, text: equipment.view.text };
	$effect(() => {
		const { request, category } = equipment;
		const { text } = equipment.view;
		const typing = category === typed.category && text !== typed.text;
		typed = { category, text };
		const load = () => untrack(() => void equipment.loadTable(request));
		if (!typing) return load();
		const timer = setTimeout(load, 150);
		return () => clearTimeout(timer);
	});
	$effect(() => {
		const request = equipment.pinnedRequest;
		untrack(() => void equipment.loadPinned(request));
	});

	// Swapping the table and the comparison removes the control that did it: keep the keyboard here.
	let content = $state<HTMLElement | null>(null);
	let comparing = equipment.comparing;
	$effect(() => {
		if (equipment.comparing === comparing) return;
		comparing = equipment.comparing;
		void tick().then(() => content?.querySelector<HTMLElement>('h2')?.focus());
	});
</script>

<div class="flex h-full min-w-0">
	<nav
		class="hidden w-44 shrink-0 overflow-y-auto border-r bg-card p-2 lg:block"
		aria-label="Equipment categories"
	>
		{#each CATEGORY_GROUPS as group (group.label)}
			<h3 class="px-2 pt-3 pb-1 {sectionHeading}">{group.label}</h3>
			{#each group.categories as category (category)}
				{@const pins = equipment.pinCount(category)}
				<Button
					variant={equipment.category === category ? 'secondary' : 'ghost'}
					size="sm"
					class="w-full justify-between px-2 font-normal"
					aria-current={equipment.category === category ? 'page' : undefined}
					onclick={() => (equipment.category = category)}
				>
					{CATEGORY_LABELS[category]}
					{#if pins}
						<span class="text-xs text-muted-foreground tabular-nums" title="{pins} pinned">
							{pins}<span class="sr-only"> pinned</span>
						</span>
					{/if}
				</Button>
			{/each}
		{/each}
	</nav>
	<div bind:this={content} class="flex min-w-0 flex-1 flex-col">
		{#if equipment.comparing}
			<EquipmentCompare />
		{:else}
			<div class="grid shrink-0 gap-2 border-b bg-card px-4 py-2.5">
				<div class="flex flex-wrap items-baseline gap-x-3 gap-y-1">
					<h2 class="text-base font-semibold outline-none max-lg:sr-only" tabindex="-1">{label}</h2>
					<Select.Root
						type="single"
						bind:value={
							() => equipment.category, (c) => (equipment.category = c as EquipmentCategory)
						}
					>
						<Select.Trigger class="lg:hidden" aria-label="Category: {label}">
							{label}
						</Select.Trigger>
						<Select.Content>
							{#each CATEGORY_GROUPS as group (group.label)}
								<Select.Group>
									<Select.GroupHeading>{group.label}</Select.GroupHeading>
									{#each group.categories as category (category)}
										<Select.Item value={category} label={CATEGORY_LABELS[category]}>
											{CATEGORY_LABELS[category]}
										</Select.Item>
									{/each}
								</Select.Group>
							{/each}
						</Select.Content>
					</Select.Root>
					<p class="text-sm text-muted-foreground tabular-nums" role="status">
						{#if page}
							{page.total === page.visible ? page.total : `${page.total} of ${page.visible}`}
							{table.loading ? ' · Updating…' : ''}
						{:else if table.loading}
							Loading…
						{/if}
					</p>
					<p class="ml-auto min-w-0 truncate text-xs text-muted-foreground">
						{#if equipment.inCampaign && campaign.active}
							Research left in <span class="text-foreground">{campaign.active.name}</span>
							· {scopeLabel(campaign.active.scenario, campaign.active.faction)}
						{:else}
							Choose a campaign above to see how much research each needs.
						{/if}
					</p>
				</div>
				<EquipmentFilters />
			</div>
			{#if table.error}
				<div class="grid flex-1 content-start justify-items-start gap-3 p-6 text-sm" role="alert">
					<p>Could not load {label.toLowerCase()}.</p>
					<p class="break-words text-muted-foreground">{table.error}</p>
					<Button variant="outline" size="sm" onclick={() => equipment.retry()}>Retry</Button>
				</div>
			{:else if !page}
				<div class="grid flex-1 content-start gap-2 overflow-hidden p-4" aria-hidden="true">
					{#each { length: 12 }, i (i)}<Skeleton class="h-9 w-full" />{/each}
				</div>
			{:else if !page.rows.length}
				<div
					class="grid flex-1 content-center justify-items-center gap-3 p-6 text-center text-sm text-muted-foreground"
				>
					<SearchX class="size-8 opacity-50" aria-hidden="true" />
					{#if page.visible}
						<p>No {label.toLowerCase()} match the filters.</p>
						<Button variant="outline" size="sm" onclick={() => equipment.resetFilters()}>
							Reset filters
						</Button>
					{:else}
						<p>There are no {label.toLowerCase()} to show for this scenario and faction.</p>
					{/if}
				</div>
			{:else}
				{#key page.category}<EquipmentTable {page} />{/key}
			{/if}
			<PinTray />
		{/if}
	</div>
</div>
<EquipmentGoalDialog />
