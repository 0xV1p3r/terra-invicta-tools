<script lang="ts">
	// Updates the active campaign from a save, or undoes the last update: choose a save, see what
	// it changes, apply (state: `#lib/save-update.svelte.ts`).
	import ArrowRight from '@lucide/svelte/icons/arrow-right';
	import FolderOpen from '@lucide/svelte/icons/folder-open';
	import LoaderCircle from '@lucide/svelte/icons/loader-circle';
	import TriangleAlert from '@lucide/svelte/icons/triangle-alert';
	import { onDestroy, type Snippet } from 'svelte';
	import type { CompletionChange, Invested, ResearchItem, SaveLink } from '#lib/api.ts';
	import { campaign } from '#lib/campaign.svelte.ts';
	import EntityIcon from '#lib/components/detail/EntityIcon.svelte';
	import SpoilerChip from '#lib/components/detail/SpoilerChip.svelte';
	import * as Alert from '#lib/components/ui/alert/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Checkbox } from '#lib/components/ui/checkbox/index.js';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import { Label } from '#lib/components/ui/label/index.js';
	import { formatCostFull, readableKey } from '#lib/format.ts';
	import { EVIDENCE_LABELS } from '#lib/plan-view.ts';
	import { saveNotes } from '#lib/save-notes.ts';
	import { saveUpdate } from '#lib/save-update.svelte.ts';
	import { settings } from '#lib/settings.svelte.ts';
	import { app } from '#lib/state.svelte.ts';

	const id = $props.id();
	/** Longer lists start collapsed. */
	const OPEN_ROWS = 8;

	const current = $derived(campaign.active);
	const preview = $derived(saveUpdate.preview);
	const undo = $derived(saveUpdate.source?.kind === 'undo');
	const next = $derived(preview?.candidate.save ?? null);

	const gained = $derived(preview?.completions.filter((c) => c.to > c.from) ?? []);
	const lost = $derived(preview?.completions.filter((c) => c.to < c.from) ?? []);
	const manual = $derived(preview?.completions.filter((c) => c.manual).length ?? 0);
	const speed = $derived({
		from: current?.save?.researchSpeed ?? 1,
		to: next?.researchSpeed ?? 1
	});

	const title = $derived(
		undo
			? 'Undo the last save update'
			: saveUpdate.source
				? 'Update from save'
				: current?.save
					? 'Choose another save'
					: 'Link a save'
	);
	const applyLabel = $derived(
		preview?.kind === 'undo'
			? 'Undo update'
			: preview?.kind === 'relink'
				? 'Link this file'
				: saveUpdate.risky
					? 'Replace progress'
					: 'Update campaign'
	);

	const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
	const fileName = (path: string) => path.split(/[\\/]/).pop() ?? path;
	const points = (i: Invested | null) =>
		i ? `${formatCostFull(i.points)}${i.active ? '' : ' (paused)'}` : '0';
	const written = (seconds: number) =>
		new Date(seconds * 1000).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });

	// The campaign was deleted or switched, or the plan page left: nothing to update any more.
	$effect(() => {
		if (saveUpdate.gone) saveUpdate.close();
	});
	onDestroy(() => saveUpdate.close());
</script>

{#snippet name(item: ResearchItem)}
	{#if item.entity?.spoiler && !settings.wikiSpoilers}
		<SpoilerChip />
	{:else}
		<span class="flex min-w-0 items-center gap-1.5">
			{#if item.entity}<EntityIcon entity={item.entity} size={16} />{/if}
			<span class="wrap-anywhere">{item.entity?.name ?? readableKey(item.key)}</span>
		</span>
	{/if}
{/snippet}

{#snippet section(title: string, count: number, rows: Snippet, open = false)}
	{#if count}
		<details open={open || count <= OPEN_ROWS}>
			<summary
				class="cursor-pointer py-1 font-medium select-none hover:underline focus-visible:outline-ring"
			>
				{title} <span class="font-normal text-muted-foreground">({count})</span>
			</summary>
			<ul class="grid gap-1 py-1 pl-4">{@render rows()}</ul>
		</details>
	{/if}
{/snippet}

{#snippet completionRows(changes: CompletionChange[])}
	{#each changes as c (c.item.key)}
		<li class="flex min-w-0 items-center justify-between gap-3">
			{@render name(c.item)}
			<span class="shrink-0 text-xs text-muted-foreground tabular-nums">
				{#if c.from > 1 || c.to > 1}{c.from}× → {c.to}×{/if}
				{#if c.manual}<span>edited by hand</span>{/if}
			</span>
		</li>
	{/each}
{/snippet}
{#snippet gainedRows()}{@render completionRows(gained)}{/snippet}
{#snippet lostRows()}{@render completionRows(lost)}{/snippet}

{#snippet itemRows(items: ResearchItem[])}
	{#each items as item (item.key)}<li class="flex min-w-0">{@render name(item)}</li>{/each}
{/snippet}
{#snippet availableRows()}{@render itemRows(preview?.newlyAvailable ?? [])}{/snippet}
{#snippet unavailableRows()}{@render itemRows(preview?.noLongerAvailable ?? [])}{/snippet}

{#snippet discoveryRows()}
	{#each preview?.discovery ?? [] as c (c.item.key)}
		<li class="flex min-w-0 items-center justify-between gap-3">
			{@render name(c.item)}
			<span class="shrink-0 text-xs text-muted-foreground">
				{c.from === 'unknown' ? '' : `${EVIDENCE_LABELS[c.from]} → `}{EVIDENCE_LABELS[c.to]}
			</span>
		</li>
	{/each}
{/snippet}

{#snippet progressRows()}
	{#each preview?.progress ?? [] as c (c.item.key)}
		<li class="flex min-w-0 items-center justify-between gap-3">
			{@render name(c.item)}
			<span class="shrink-0 text-xs text-muted-foreground tabular-nums">
				{points(c.from)} → {points(c.to)} RP
			</span>
		</li>
	{/each}
{/snippet}

{#snippet state(label: string, save: SaveLink | null)}
	<div class="min-w-0 rounded-md border px-2.5 py-1.5">
		<p class="text-xs text-muted-foreground">{label}</p>
		{#if save}
			<p class="font-medium tabular-nums">{save.gameDate}</p>
			<p class="truncate text-xs text-muted-foreground" title={save.path}>{fileName(save.path)}</p>
		{:else}
			<p class="font-medium">Marked by hand</p>
			<p class="text-xs text-muted-foreground">No save linked</p>
		{/if}
	</div>
{/snippet}

{#snippet warning(title: string, lines: string[])}
	<Alert.Root class="border-warning-border/60 bg-warning-subtle text-warning">
		<TriangleAlert />
		<Alert.Title>{title}</Alert.Title>
		<Alert.Description class="text-warning/90">
			{#each lines as line (line)}<p>{line}</p>{/each}
		</Alert.Description>
	</Alert.Root>
{/snippet}

<Dialog.Root
	open={saveUpdate.campaignId !== null}
	onOpenChange={(open) => {
		if (!open) saveUpdate.close();
	}}
>
	<Dialog.Content class="sm:max-w-lg">
		<Dialog.Header>
			<Dialog.Title>{title}</Dialog.Title>
			<Dialog.Description>
				{#if undo}
					Brings back the research and save link from before the last update. Goals, choices and the
					name stay.
				{:else if saveUpdate.source}
					Replaces the completed research of “{current?.name}”. Goals, choices and the name stay.
					The game's save is only read.
				{:else}
					The save must be of the campaign's scenario and faction. You see what changes before
					anything is updated.
				{/if}
			</Dialog.Description>
		</Dialog.Header>

		<div class="-mx-4 grid max-h-[55vh] gap-3 overflow-y-auto px-4">
			{#if saveUpdate.error}
				<Alert.Root variant="destructive">
					<TriangleAlert />
					<Alert.Title>
						{preview
							? 'Not saved'
							: saveUpdate.source
								? 'No preview'
								: 'Could not list the recent saves'}
					</Alert.Title>
					<Alert.Description class="wrap-anywhere">
						<p>{saveUpdate.error}</p>
						<p>The campaign is unchanged.</p>
					</Alert.Description>
				</Alert.Root>
			{/if}

			{#if !saveUpdate.source}
				{#if saveUpdate.saves === null}
					<p class="flex items-center gap-2 py-4 text-muted-foreground" role="status">
						<LoaderCircle class="size-4 animate-spin" /> Reading recent saves…
					</p>
				{:else if saveUpdate.saves.length}
					<ul class="grid overflow-hidden rounded-lg border" aria-label="Recent saves">
						{#each saveUpdate.saves as save (save.path)}
							<li class="border-b last:border-b-0">
								<button
									type="button"
									class="grid w-full min-w-0 px-3 py-2 text-left hover:bg-accent focus-visible:bg-accent focus-visible:outline-none disabled:opacity-60 disabled:hover:bg-transparent"
									disabled={save.problem !== null}
									onclick={() => saveUpdate.previewSave(save.path)}
								>
									<span class="flex min-w-0 justify-between gap-3">
										<span class="truncate font-medium">{save.fileName}</span>
										{#if save.path === current?.save?.path}
											<span class="shrink-0 text-xs text-muted-foreground">Linked</span>
										{/if}
									</span>
									<span class="text-xs text-muted-foreground tabular-nums">
										{[
											save.gameDate && `In-game date ${save.gameDate}`,
											save.modified && `File written ${written(save.modified)}`
										]
											.filter(Boolean)
											.join(' · ')}
									</span>
									{#if save.problem}
										<span class="text-xs wrap-anywhere text-muted-foreground">{save.problem}</span>
									{/if}
								</button>
							</li>
						{/each}
					</ul>
				{:else if !saveUpdate.error}
					<p class="text-muted-foreground">No saves found. Browse for a file instead.</p>
				{/if}
			{:else if preview}
				{#if saveUpdate.stale}
					{@render warning('This preview is out of date', [
						'The campaign or the game data changed since. Preview it again before applying.'
					])}
				{:else}
					<div class="grid grid-cols-[1fr_auto_1fr] items-center gap-2">
						{@render state('Now', current?.save ?? null)}
						<ArrowRight class="size-4 text-muted-foreground" aria-hidden="true" />
						{@render state(undo ? 'Restored' : 'New', next)}
					</div>

					{#if saveUpdate.risky}
						{@render warning(
							'This may not be a later save of this campaign',
							[
								preview.older && 'Its in-game date is before the current save.',
								preview.otherPlaythrough &&
									'It was started at another time than the current save, so it is probably another playthrough.',
								lost.length > 0 &&
									`${plural(lost.length, 'completion')} in the campaign ${lost.length === 1 ? 'is' : 'are'} missing from it.`
							].filter((l) => typeof l === 'string')
						)}
					{/if}
					{#if manual}
						{@render warning(`Discards ${plural(manual, 'manual change')}`, [
							'Research you marked or un-marked by hand is replaced. It is labeled below.'
						])}
					{:else if !preview.manualKnown && preview.completions.length}
						{@render warning('Manual changes are not known', [
							'This campaign was imported before the app recorded what a save contained, so the changes below may include research you marked by hand.'
						])}
					{/if}
					{@const notes = next && !undo ? saveNotes(next, app.meta?.gameVersion) : []}
					{#if notes.length}{@render warning('About this save', notes)}{/if}

					{#if preview.kind === 'unchanged'}
						<p class="text-muted-foreground">
							The campaign already matches this save. Save in the game first, or choose another
							file.
						</p>
					{:else if preview.kind === 'relink'}
						<p class="text-muted-foreground">
							The research is identical. Applying only links the campaign to this file.
						</p>
					{/if}
					<div class="grid gap-1">
						{@render section('No longer completed', lost.length, lostRows, true)}
						{@render section('Newly completed', gained.length, gainedRows)}
						{@render section(
							'Newly available projects',
							preview.newlyAvailable.length,
							availableRows
						)}
						{@render section(
							'Projects no longer available',
							preview.noLongerAvailable.length,
							unavailableRows
						)}
						{@render section('Projects not unlocked yet', preview.discovery.length, discoveryRows)}
						{@render section('Research points put in', preview.progress.length, progressRows)}
						{#if !current?.save && next}
							<p class="py-1">
								{plural(next.available.length, 'project')} available in the save.
							</p>
						{/if}
						{#if preview.addsDiscovery && next?.showsDiscovery}
							<p class="py-1">
								The plan can now tell which projects await discovery or missed their roll.
							</p>
						{/if}
						{#if speed.from !== speed.to}
							<p class="py-1">Research speed {speed.from}× → {speed.to}×</p>
						{/if}
						{#if preview.kind === 'update' && !preview.completions.length && !preview.progress.length && !preview.newlyAvailable.length && !preview.noLongerAvailable.length && !preview.discovery.length}
							<p class="py-1 text-muted-foreground">No research was completed or started since.</p>
						{/if}
					</div>
				{/if}
			{:else if !saveUpdate.error}
				<p class="flex items-center gap-2 py-4 text-muted-foreground" role="status">
					<LoaderCircle class="size-4 animate-spin" />
					{undo ? 'Comparing…' : 'Reading the save…'}
				</p>
			{/if}
		</div>

		{#if preview && !saveUpdate.stale && saveUpdate.risky}
			<div class="flex items-start gap-2">
				<Checkbox
					id="{id}-confirm"
					class="mt-0.5"
					bind:checked={saveUpdate.confirmed}
					disabled={saveUpdate.applying}
				/>
				<Label for="{id}-confirm" class="leading-snug">
					Replace this campaign's progress with this save anyway
				</Label>
			</div>
		{/if}

		<Dialog.Footer>
			{#if !undo}
				<Button
					variant="ghost"
					class="sm:mr-auto"
					disabled={saveUpdate.applying}
					onclick={() => (saveUpdate.source ? saveUpdate.choose() : saveUpdate.browse())}
				>
					<FolderOpen />
					{saveUpdate.source ? 'Choose another save…' : 'Browse…'}
				</Button>
			{/if}
			<Button variant="outline" disabled={saveUpdate.applying} onclick={() => saveUpdate.close()}>
				{preview?.kind === 'unchanged' ? 'Close' : 'Cancel'}
			</Button>
			{#if saveUpdate.stale || (saveUpdate.source && saveUpdate.error && !preview)}
				<Button onclick={() => saveUpdate.retry()}>Preview again</Button>
			{:else if preview && preview.kind !== 'unchanged'}
				<Button
					variant={saveUpdate.risky ? 'destructive' : 'default'}
					disabled={!saveUpdate.canApply}
					onclick={() => saveUpdate.apply()}
				>
					{#if saveUpdate.applying}<LoaderCircle class="animate-spin" />{/if}
					{applyLabel}
				</Button>
			{/if}
		</Dialog.Footer>
	</Dialog.Content>
</Dialog.Root>
