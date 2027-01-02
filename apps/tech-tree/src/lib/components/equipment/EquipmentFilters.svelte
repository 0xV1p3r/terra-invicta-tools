<script lang="ts">
	// Name search, the category's facets, the thruster count of drives and the columns on show.
	import ChevronDown from '@lucide/svelte/icons/chevron-down';
	import Columns3 from '@lucide/svelte/icons/columns-3';
	import X from '@lucide/svelte/icons/x';
	import { pillItem } from '#lib/components/toolbar/Pill.svelte';
	import { Badge } from '#lib/components/ui/badge/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as DropdownMenu from '#lib/components/ui/dropdown-menu/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { equipment } from '#lib/equipment-table.svelte.ts';
	import {
		CATEGORY_LABELS,
		columnLabel,
		isFiltered,
		usableFacet,
		usefulColumns,
		type FacetChoice
	} from '#lib/equipment-view.ts';
	import ThrusterSelect from './ThrusterSelect.svelte';

	const view = $derived(equipment.view);
	const page = $derived(equipment.table.page);
	const facets = $derived(
		(page?.facets ?? []).filter((f) => usableFacet(f.key, equipment.inCampaign))
	);
	const shown = $derived(view.columns ?? (page ? usefulColumns(page, view.sort) : []));

	/** The options of a facet, and what is chosen but has no item left. */
	function choices(facet: (typeof facets)[number]): (FacetChoice & { count: number })[] {
		const lost = (view.facets[facet.key] ?? []).filter(
			(c) => !facet.options.some((o) => o.value === c.value)
		);
		return [...facet.options, ...lost.map((c) => ({ ...c, count: 0 }))];
	}

	function toggleColumn(key: string) {
		view.columns = shown.includes(key) ? shown.filter((k) => k !== key) : [...shown, key];
	}
</script>

<div class="flex flex-wrap items-center gap-1.5" role="group" aria-label="Filters">
	<Input
		type="search"
		class="h-8 w-52"
		placeholder="Filter by name…"
		aria-label="Filter {CATEGORY_LABELS[equipment.category].toLowerCase()} by name"
		bind:value={view.text}
	/>
	{#each facets as facet (facet.key)}
		{@const chosen = view.facets[facet.key] ?? []}
		<DropdownMenu.Root>
			<DropdownMenu.Trigger>
				{#snippet child({ props })}
					<Button
						{...props}
						variant="ghost"
						size="sm"
						class="{pillItem} gap-1.5 font-normal"
						aria-label="{facet.label}: {chosen.length
							? chosen.map((c) => c.label).join(', ')
							: 'any'}"
					>
						{facet.label}
						{#if chosen.length}
							<Badge variant="secondary" class="max-w-32 px-1.5 py-0">
								<span class="truncate">
									{chosen.length === 1 ? chosen[0].label : chosen.length}
								</span>
							</Badge>
						{/if}
						<ChevronDown class="opacity-50" />
					</Button>
				{/snippet}
			</DropdownMenu.Trigger>
			<DropdownMenu.Content class="max-h-[60vh] w-64 overflow-y-auto" align="start">
				{#each choices(facet) as option (option.value)}
					<DropdownMenu.CheckboxItem
						bind:checked={
							() => chosen.some((c) => c.value === option.value),
							() => equipment.toggleFacet(facet.key, option)
						}
					>
						<span class="min-w-0 flex-1 break-words">{option.label}</span>
						<span class="text-xs text-muted-foreground tabular-nums">{option.count}</span>
					</DropdownMenu.CheckboxItem>
				{/each}
			</DropdownMenu.Content>
		</DropdownMenu.Root>
	{/each}
	{#if equipment.category === 'drive'}<ThrusterSelect />{/if}
	{#if page}
		<DropdownMenu.Root>
			<DropdownMenu.Trigger>
				{#snippet child({ props })}
					<Button {...props} variant="ghost" size="sm" class="{pillItem} gap-1.5 font-normal">
						<Columns3 /> Columns
						{#if shown.length < page.columns.length}
							<span class="text-xs text-muted-foreground tabular-nums">
								{shown.length} of {page.columns.length}
							</span>
						{/if}
					</Button>
				{/snippet}
			</DropdownMenu.Trigger>
			<DropdownMenu.Content class="max-h-[60vh] w-64 overflow-y-auto" align="start">
				<DropdownMenu.Item disabled={!view.columns} onSelect={() => (view.columns = null)}>
					Choose automatically
				</DropdownMenu.Item>
				<DropdownMenu.Item onSelect={() => (view.columns = page.columns.map((c) => c.key))}>
					Show all
				</DropdownMenu.Item>
				<DropdownMenu.Separator />
				{#each page.columns as column (column.key)}
					<DropdownMenu.CheckboxItem
						bind:checked={() => shown.includes(column.key), () => toggleColumn(column.key)}
					>
						{columnLabel(page.category, column)}
					</DropdownMenu.CheckboxItem>
				{/each}
			</DropdownMenu.Content>
		</DropdownMenu.Root>
	{/if}
	{#if isFiltered(view, equipment.inCampaign)}
		<Button
			variant="ghost"
			size="sm"
			class="text-muted-foreground"
			onclick={() => equipment.resetFilters()}
		>
			<X /> Reset filters
		</Button>
	{/if}
</div>
