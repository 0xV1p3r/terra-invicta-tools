<script lang="ts">
	// The pinned items side by side: research first, then properties and every stat that says
	// something about one of them, in shared units with its basis.
	import ArrowLeft from '@lucide/svelte/icons/arrow-left';
	import BookOpen from '@lucide/svelte/icons/book-open';
	import X from '@lucide/svelte/icons/x';
	import EntityIcon from '#lib/components/detail/EntityIcon.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Label } from '#lib/components/ui/label/index.js';
	import { Skeleton } from '#lib/components/ui/skeleton/index.js';
	import { Switch } from '#lib/components/ui/switch/index.js';
	import { equipment } from '#lib/equipment-table.svelte.ts';
	import {
		bestCells,
		CATEGORY_LABELS,
		columnBasis,
		columnLabel,
		differs,
		facetText,
		formatCell,
		safeName,
		splitCost,
		tellsAnything,
		totalCost,
		unitSymbol,
		usableFacet
	} from '#lib/equipment-view.ts';
	import type { EquipmentRow } from '#lib/equipment.ts';
	import { formatCostFull } from '#lib/format.ts';
	import { settings } from '#lib/settings.svelte.ts';
	import { wiki } from '#lib/wiki.svelte.ts';
	import PlanButton from './PlanButton.svelte';
	import ResearchStatus from './ResearchStatus.svelte';
	import ThrusterSelect from './ThrusterSelect.svelte';

	const id = $props.id();
	const compared = $derived(equipment.compared);
	const page = $derived(equipment.pinned.page);
	const rows = $derived(compared.map((c) => c.row));
	const present = $derived(rows.filter((r) => r !== undefined));
	/** Columns share the room evenly, but stay wide enough to read. */
	const width = $derived(`${Math.floor(75 / compared.length)}%`);

	const properties = $derived(
		(page?.facets ?? [])
			.filter(
				(f) =>
					usableFacet(f.key, equipment.inCampaign) && f.key !== 'research' && f.key !== 'unlock'
			)
			.map((f) => ({
				key: f.key,
				label: f.label,
				values: rows.map((r) => r && (facetText(r, f.key) || '–'))
			}))
			.filter((p) => !equipment.onlyDifferences || differs(p.values.filter((v) => v !== undefined)))
	);
	const stats = $derived(
		(page?.columns ?? []).flatMap((column, i) => {
			const cells = present.map((r) => r.cells[i]);
			if (!tellsAnything(column, cells)) return [];
			if (equipment.onlyDifferences && !differs(cells)) return [];
			const best = bestCells(equipment.category, column, cells);
			return [
				{
					column,
					basis: page && columnBasis(page.category, column),
					same: !differs(cells),
					cells: rows.map((r) => {
						const at = r ? present.indexOf(r) : -1;
						return at < 0 ? null : { value: cells[at], best: best[at] };
					})
				}
			];
		})
	);

	const cell = 'border-b px-4 py-2 align-top';
	const rowHead = `${cell} sticky left-0 z-[5] w-1/4 min-w-48 border-r bg-background text-left font-normal`;
</script>

{#snippet group(label: string)}
	<tr>
		<th
			scope="colgroup"
			colspan={compared.length + 1}
			class="border-b bg-card px-4 py-1.5 text-left text-xs font-medium text-muted-foreground"
		>
			{label}
		</th>
	</tr>
{/snippet}

{#snippet cost(row: EquipmentRow)}
	{#if row.research}
		{formatCostFull(totalCost(row.research.cost))} RP
		{#if row.research.steps}
			<span class="block text-xs text-muted-foreground">
				{splitCost(row.research.cost, formatCostFull)}
			</span>
			<span class="block text-xs text-muted-foreground">
				{row.research.steps}
				{row.research.steps === 1 ? 'step' : 'steps'}{row.research.choices
					? `, ${row.research.choices} with a choice of routes`
					: ''}
			</span>
		{/if}
	{:else if row.unlock.kind === 'starting'}
		0 RP
	{:else}
		<span class="text-muted-foreground">
			{row.unlock.kind === 'unknown' || row.unlock.kind === 'concealed' ? 'Unknown' : '–'}
		</span>
	{/if}
{/snippet}

<div class="flex shrink-0 flex-wrap items-center gap-3 border-b bg-card px-4 py-2">
	<Button variant="outline" size="sm" onclick={() => (equipment.comparing = false)}>
		<ArrowLeft /> All {CATEGORY_LABELS[equipment.category].toLowerCase()}
	</Button>
	<h2 class="text-base font-semibold" tabindex="-1">
		Compare {CATEGORY_LABELS[equipment.category].toLowerCase()}
	</h2>
	<div class="ml-auto flex flex-wrap items-center gap-3">
		{#if equipment.category === 'drive'}<ThrusterSelect />{/if}
		<div class="flex items-center gap-2 text-sm">
			<Switch id="{id}-differences" size="sm" bind:checked={equipment.onlyDifferences} />
			<Label for="{id}-differences">Only differences</Label>
		</div>
	</div>
</div>
<div class="min-h-0 flex-1 overflow-auto bg-background">
	{#if equipment.pinned.error}
		<div class="grid justify-items-start gap-3 p-6 text-sm" role="alert">
			<p>Could not load the comparison.</p>
			<p class="break-words text-muted-foreground">{equipment.pinned.error}</p>
			<Button variant="outline" size="sm" onclick={() => equipment.retry()}>Retry</Button>
		</div>
	{:else if !page}
		<div class="grid gap-2 p-4" role="status" aria-label="Loading the comparison">
			{#each { length: 8 }, i (i)}<Skeleton class="h-9 w-full" />{/each}
		</div>
	{:else}
		<table
			class="w-full border-separate border-spacing-0 text-sm"
			aria-label="Comparison"
			aria-busy={equipment.pinned.loading}
		>
			<thead>
				<tr>
					<td class="sticky top-0 left-0 z-20 border-r border-b bg-card"></td>
					{#each compared as { pin, row, gone } (pin.key)}
						{@const name = safeName(row ? { ...pin, name: row.name } : pin, settings.wikiSpoilers)}
						<th
							scope="col"
							class="sticky top-0 z-10 min-w-44 border-b bg-card px-4 py-2 text-left align-top"
							style:width
						>
							<div class="flex items-start justify-between gap-1">
								<span class="flex min-w-0 items-center gap-2 pt-1">
									{#if row}<EntityIcon entity={row.entity} size={22} />{/if}
									<span
										class="min-w-0 font-semibold break-words {gone ? 'text-muted-foreground' : ''}"
									>
										{name}
									</span>
								</span>
								<Button
									variant="ghost"
									size="icon"
									class="size-7 shrink-0"
									aria-label="Unpin {name}"
									onclick={() => equipment.unpin(pin.key)}
								>
									<X class="size-3.5" />
								</Button>
							</div>
							{#if row}
								<div class="mt-1.5 flex flex-wrap gap-1.5 font-normal">
									<Button
										variant="outline"
										size="sm"
										aria-label="Open {name} in the wiki"
										onclick={() => wiki.openEntity(row.entity.key, row.entity.spoiler)}
									>
										<BookOpen /> Wiki
									</Button>
									<PlanButton {row} />
								</div>
							{:else if gone}
								<p class="mt-1.5 text-xs font-normal text-muted-foreground">
									Not available in this scope, or hidden by the spoiler setting. It stays pinned for
									when it is back.
								</p>
							{/if}
						</th>
					{/each}
				</tr>
			</thead>
			<tbody>
				{@render group('Research')}
				<tr>
					<th scope="row" class={rowHead}>{equipment.inCampaign ? 'Status' : 'Unlocked by'}</th>
					{#each compared as { pin, row } (pin.key)}
						<td class={cell}>
							{#if row}<ResearchStatus {row} />{/if}
						</td>
					{/each}
				</tr>
				{#if equipment.inCampaign}
					<tr>
						<th scope="row" class={rowHead}>
							Additional research
							<span class="block text-xs text-muted-foreground">
								What each alone adds to the current plan
							</span>
						</th>
						{#each compared as { pin, row } (pin.key)}
							<td class="{cell} tabular-nums">
								{#if row}{@render cost(row)}{/if}
							</td>
						{/each}
					</tr>
				{/if}
				{#if present.some((r) => r.upgradesFrom)}
					<tr>
						<th scope="row" class={rowHead}>Upgrade of</th>
						{#each compared as { pin, row } (pin.key)}
							<td class={cell}>
								{#if row}{row.upgradesFrom
										? safeName(row.upgradesFrom, settings.wikiSpoilers)
										: '–'}{/if}
							</td>
						{/each}
					</tr>
				{/if}
				{#if properties.length}
					{@render group('Properties')}
					{#each properties as property (property.key)}
						<tr>
							<th scope="row" class={rowHead}>{property.label}</th>
							{#each compared as { pin }, i (pin.key)}
								<td class="{cell} break-words">{property.values[i] ?? ''}</td>
							{/each}
						</tr>
					{/each}
				{/if}
				{#if stats.length}
					{@render group('Stats')}
					{#each stats as stat (stat.column.key)}
						{@const head = `${id}-${stat.column.key}`}
						<tr>
							<!-- Named by its label only: the basis would be read out again with every cell. -->
							<th
								scope="row"
								class={rowHead}
								aria-labelledby={head}
								aria-describedby={stat.basis ? `${head}-basis` : undefined}
							>
								<span id={head}>
									{columnLabel(equipment.category, stat.column)}
									{#if unitSymbol(stat.column)}
										<span class="text-muted-foreground">({unitSymbol(stat.column)})</span>
									{/if}
								</span>
								{#if stat.basis}
									<span id="{head}-basis" class="block text-xs text-pretty text-muted-foreground">
										{stat.basis}
									</span>
								{/if}
							</th>
							{#each stat.cells as value, i (compared[i].pin.key)}
								<td
									class="{cell} tabular-nums {stat.same || typeof value?.value !== 'number'
										? 'text-muted-foreground'
										: ''}"
								>
									{#if value}
										<span class={value.best ? 'font-semibold text-success' : ''}>
											{formatCell(value.value, stat.column.unit)}
										</span>
										{#if value.best}
											<span class="ml-1 text-xs text-muted-foreground">
												{stat.column.better === 'higher' ? 'highest' : 'lowest'}
											</span>
										{/if}
									{/if}
								</td>
							{/each}
						</tr>
					{/each}
				{:else if equipment.onlyDifferences}
					<tr>
						<td class="px-4 py-6 text-muted-foreground" colspan={compared.length + 1}>
							Their stats don't differ.
						</td>
					</tr>
				{/if}
			</tbody>
		</table>
	{/if}
</div>
<p class="shrink-0 border-t bg-card px-4 py-1.5 text-xs text-muted-foreground">
	Green marks the better value of one stat, all else equal. It doesn't say which item suits a ship
	or hab.
</p>
