<script lang="ts">
	// The category's table: sortable columns, a pin and a wiki link per row, and in a campaign how
	// far its research is.
	import ArrowDown from '@lucide/svelte/icons/arrow-down';
	import ArrowUp from '@lucide/svelte/icons/arrow-up';
	import { untrack } from 'svelte';
	import EntityIcon from '#lib/components/detail/EntityIcon.svelte';
	import Tip from '#lib/components/toolbar/Tip.svelte';
	import { Checkbox } from '#lib/components/ui/checkbox/index.js';
	import { equipment } from '#lib/equipment-table.svelte.ts';
	import {
		CATEGORY_LABELS,
		columnBasis,
		columnLabel,
		formatCell,
		MAX_PINS,
		nextSort,
		splitCost,
		totalCost,
		unitSymbol,
		usableSort,
		usefulColumns
	} from '#lib/equipment-view.ts';
	import type { EquipmentPage } from '#lib/equipment.ts';
	import { formatCost, formatCostFull } from '#lib/format.ts';
	import { wiki } from '#lib/wiki.svelte.ts';
	import PlanButton from './PlanButton.svelte';
	import ResearchStatus from './ResearchStatus.svelte';

	let { page }: { page: EquipmentPage } = $props();

	const view = $derived(equipment.view);
	const sort = $derived(usableSort(view.sort, equipment.inCampaign));
	const columns = $derived.by(() => {
		const keys = view.columns ?? usefulColumns(page, sort);
		return page.columns.flatMap((column, i) => (keys.includes(column.key) ? [{ column, i }] : []));
	});
	const notes = $derived(
		columns.flatMap(({ column }) => {
			const basis = columnBasis(page.category, column);
			return basis ? [{ column, basis }] : [];
		})
	);

	let viewport = $state<HTMLElement | null>(null);
	// Back from another page, category or the comparison: where the table was left.
	$effect(() => {
		const el = viewport;
		const { category } = page;
		if (!el) return;
		const { top, left } = untrack(() => equipment.scroll.get(category)) ?? { top: 0, left: 0 };
		el.scrollTo(left, top);
	});

	/** Up and down move between rows, on the same control; Tab still visits every one. */
	function moveRow(event: KeyboardEvent) {
		const control = (event.target as HTMLElement).closest<HTMLElement>('[data-cell]');
		const step = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0;
		if (!control || !step) return;
		const same = [
			...(viewport?.querySelectorAll<HTMLElement>(`[data-cell="${control.dataset.cell}"]`) ?? [])
		];
		const next = same[same.indexOf(control) + step];
		event.preventDefault();
		next?.focus();
	}

	const head =
		'sticky top-0 z-10 h-px border-b bg-card p-0 text-xs font-medium text-muted-foreground';
	const cell = 'border-b px-3 py-1.5';
</script>

{#snippet header(key: string, label: string, unit: string, descendingFirst: boolean, left = false)}
	{@const on = sort === key}
	<button
		type="button"
		class="flex h-full min-h-11 w-full items-center gap-1 px-3 py-1.5 outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset {left
			? 'text-left'
			: 'justify-end text-right'} {on ? 'text-foreground' : ''}"
		onclick={() => Object.assign(view, nextSort({ ...view, sort }, key, descendingFirst))}
	>
		<span class="grid">
			<span>{label}</span>
			{#if unit}<span class="font-normal text-muted-foreground">{unit}</span>{/if}
		</span>
		{#if on}
			{#if view.descending}<ArrowDown class="size-3.5 shrink-0" />{:else}<ArrowUp
					class="size-3.5 shrink-0"
				/>{/if}
		{/if}
	</button>
{/snippet}

{#snippet sortable(
	key: string,
	label: string,
	unit: string,
	descendingFirst: boolean,
	note: string | null,
	left = false
)}
	<th
		scope="col"
		class="{head} {left
			? 'text-left'
			: `text-right ${key === 'researchCost' ? 'min-w-32' : 'min-w-24'}`}"
		aria-sort={sort === key ? (view.descending ? 'descending' : 'ascending') : undefined}
	>
		{#if note}
			<Tip text={note}>{@render header(key, label, unit, descendingFirst, left)}</Tip>
		{:else}
			{@render header(key, label, unit, descendingFirst, left)}
		{/if}
	</th>
{/snippet}

<div
	bind:this={viewport}
	class="relative min-h-0 flex-1 overflow-auto bg-background"
	onscroll={(e) =>
		equipment.scroll.set(page.category, {
			top: e.currentTarget.scrollTop,
			left: e.currentTarget.scrollLeft
		})}
>
	<table
		class="w-full border-separate border-spacing-0 text-sm"
		aria-label={CATEGORY_LABELS[page.category]}
		aria-busy={equipment.table.loading}
	>
		<thead>
			<tr>
				<th
					scope="col"
					class="{head} left-0 z-20 border-r"
					aria-sort={sort === 'name' ? (view.descending ? 'descending' : 'ascending') : undefined}
				>
					<div class="flex h-full items-center pl-9">
						{@render header('name', 'Name', '', false, true)}
					</div>
				</th>
				<th scope="col" class="{head} px-3 py-1.5 text-left">
					{equipment.inCampaign ? 'Research' : 'Unlocked by'}
				</th>
				{#if equipment.inCampaign}
					{@render sortable(
						'researchCost',
						'Additional RP',
						'techs · projects',
						false,
						'Research points the current plan would grow by, if this were its last goal. Steps the plan has already are not counted again.'
					)}
					{@render sortable(
						'researchSteps',
						'Steps',
						'',
						false,
						'Techs and projects the current plan lacks'
					)}
				{/if}
				{#each columns as { column } (column.key)}
					{@render sortable(
						column.key,
						columnLabel(page.category, column),
						unitSymbol(column),
						column.better !== 'lower',
						columnBasis(page.category, column)
					)}
				{/each}
			</tr>
		</thead>
		<!-- Only a shortcut between the rows' own controls. -->
		<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
		<tbody onkeydown={moveRow}>
			{#each page.rows as row (row.entity.key)}
				{@const pinned = equipment.isPinned(row.entity.key)}
				{@const blocked = !pinned && equipment.full}
				<tr class="group {pinned ? 'bg-accent/60' : 'hover:bg-white/[0.03]'}">
					<!-- Opaque: the other columns scroll underneath. -->
					<th
						scope="row"
						class="{cell} sticky left-0 z-[5] max-w-72 min-w-56 border-r text-left font-normal {pinned
							? 'bg-accent'
							: 'bg-background group-hover:bg-card'}"
					>
						<div class="flex items-center gap-2.5">
							<Checkbox
								aria-disabled={blocked}
								class="aria-disabled:cursor-not-allowed aria-disabled:opacity-40"
								aria-label="Pin {row.name} to compare"
								title={blocked ? `Up to ${MAX_PINS} can be compared. Unpin one first.` : undefined}
								data-cell="pin"
								bind:checked={
									() => pinned,
									(on) => {
										if (on) equipment.pin(row);
										else equipment.unpin(row.entity.key);
									}
								}
							/>
							<button
								type="button"
								class="flex min-w-0 items-center gap-2 rounded-sm text-left font-medium underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
								title="Open in the wiki"
								data-cell="wiki"
								onclick={() => wiki.openEntity(row.entity.key, row.entity.spoiler)}
							>
								<EntityIcon entity={row.entity} size={22} />
								<span class="line-clamp-2 break-words">{row.name}</span>
							</button>
						</div>
					</th>
					<td class="{cell} max-w-64 min-w-52">
						<div class="flex items-center justify-between gap-2">
							<ResearchStatus {row} /><PlanButton {row} compact />
						</div>
					</td>
					{#if equipment.inCampaign}
						<td class="{cell} text-right tabular-nums">
							{#if row.research}
								<span title="{formatCostFull(totalCost(row.research.cost))} RP">
									{formatCost(totalCost(row.research.cost))}
								</span>
								{#if row.research.steps}
									<span
										class="block text-xs whitespace-nowrap text-muted-foreground"
										title={splitCost(row.research.cost, formatCostFull)}
									>
										{formatCost(row.research.cost.tech)} · {formatCost(row.research.cost.project)}
									</span>
								{/if}
							{:else if row.unlock.kind === 'starting'}
								0
							{:else}
								<span class="text-muted-foreground">
									{row.unlock.kind === 'unknown' || row.unlock.kind === 'concealed'
										? 'Unknown'
										: '–'}
								</span>
							{/if}
						</td>
						<td class="{cell} text-right tabular-nums">
							{row.research?.steps ?? (row.unlock.kind === 'starting' ? 0 : '–')}
						</td>
					{/if}
					{#each columns as { column, i } (column.key)}
						<td
							class="{cell} text-right whitespace-nowrap tabular-nums {typeof row.cells[i] ===
							'number'
								? ''
								: 'text-muted-foreground'}"
						>
							{formatCell(row.cells[i], column.unit)}
						</td>
					{/each}
				</tr>
			{/each}
		</tbody>
	</table>
</div>
{#if notes.length}
	<details class="shrink-0 border-t bg-card px-4 text-xs text-muted-foreground">
		<summary
			class="cursor-pointer rounded-sm py-1.5 font-medium outline-none select-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
		>
			What the numbers are based on
		</summary>
		<dl class="grid max-h-48 gap-1.5 overflow-y-auto pb-2.5">
			{#each notes as { column, basis } (column.key)}
				<div>
					<dt class="inline font-medium text-foreground">{columnLabel(page.category, column)}:</dt>
					<dd class="inline">{basis}</dd>
				</div>
			{/each}
		</dl>
	</details>
{/if}
