<script lang="ts">
	// Previews what planning an item's research changes in a campaign: the steps and points on top
	// of the plan, the routes to choose, what else is needed. Applies goals and choices as one edit
	// (state: `#lib/equipment-goal.svelte.ts`).
	import LoaderCircle from '@lucide/svelte/icons/loader-circle';
	import Plus from '@lucide/svelte/icons/plus';
	import Route from '@lucide/svelte/icons/route';
	import TriangleAlert from '@lucide/svelte/icons/triangle-alert';
	import { onDestroy } from 'svelte';
	import type { EntityRef, PlanStep } from '#lib/api.ts';
	import { campaign } from '#lib/campaign.svelte.ts';
	import EntityIcon from '#lib/components/detail/EntityIcon.svelte';
	import CampaignDialog from '#lib/components/plan/CampaignDialog.svelte';
	import { planUi } from '#lib/components/plan/plan-ui.svelte.ts';
	import { scopeLabel } from '#lib/components/scope/names.ts';
	import { sectionHeading, statLabel, statTile, statValue } from '#lib/components/styles.ts';
	import * as Alert from '#lib/components/ui/alert/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Checkbox } from '#lib/components/ui/checkbox/index.js';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import { Label } from '#lib/components/ui/label/index.js';
	import * as RadioGroup from '#lib/components/ui/radio-group/index.js';
	import { equipmentGoal as goal } from '#lib/equipment-goal.svelte.ts';
	import { equipment } from '#lib/equipment-table.svelte.ts';
	import { safeName, splitCost, totalCost, unlockText } from '#lib/equipment-view.ts';
	import type { EquipmentOption, RouteChoice } from '#lib/equipment.ts';
	import { formatChange, formatCost, formatCostFull } from '#lib/format.ts';
	import { settings } from '#lib/settings.svelte.ts';

	const id = $props.id();
	/** Power plants offered before "Show all". */
	const FEW = 4;

	let creating = $state(false);
	let allPlants = $state(false);

	const preview = $derived(goal.preview);
	const target = $derived(preview?.targets[0] ?? null);
	const name = (item: Pick<EntityRef, 'name' | 'spoiler'>) => safeName(item, settings.wikiSpoilers);
	const names = (items: readonly EntityRef[]) => items.map(name).join(', ');

	/** The first thing that keeps the goal from being added, or worth knowing before. */
	const verdict = $derived.by(() => {
		if (!preview) return null;
		const blocking = preview.targets.find(
			(t) => t.state === 'unavailable' || t.state === 'unknown'
		);
		if (blocking) {
			const why = blocking.unlock
				? unlockText(blocking.unlock).hint
				: 'It can’t be researched in this campaign.';
			return `${name(blocking.entity)} can’t be planned. ${why}`;
		}
		switch (target?.state) {
			case 'complete':
				return 'Its research is completed already.';
			case 'noResearch':
				return 'It needs no research.';
			case 'goal':
				return 'Its project is a goal already.';
			case 'planned':
				return 'Its project is already a step towards another goal. As a goal of its own it stays in the plan if that goal goes.';
			default:
				return null;
		}
	});

	const need = $derived(target?.powerPlant ?? null);
	const usable = (plant: EquipmentOption) =>
		plant.unlock.kind === 'starting' || plant.research?.state === 'complete';
	const ready = $derived(need?.plants?.filter(usable) ?? []);
	/** Plants to research, least additional research first. */
	const plants = $derived(
		(need?.plants ?? [])
			.filter((p) => !usable(p) && p.unlock.kind === 'route' && p.research)
			.sort((a, b) => totalCost(a.research!.cost) - totalCost(b.research!.cost))
	);
	const isExtra = (plant: EquipmentOption) => goal.extras.some((e) => e.key === plant.entity.key);
	const shownPlants = $derived(allPlants ? plants : plants.filter((p, i) => i < FEW || isExtra(p)));

	/** What picking an option instead of the chosen one does to the whole plan. */
	function optionCost({ choice }: RouteChoice, key: string) {
		const change = choice.options.find((o) => o.entity.key === key)?.change;
		if (key === choice.chosen) return 'in this preview';
		return change
			? `${formatChange(totalCost(change))} RP (${splitCost(change, formatChange)})`
			: 'does not fit the plan';
	}
	const optionName = ({ choice }: RouteChoice, key: string) => {
		const option = choice.options.find((o) => o.entity.key === key);
		return option ? name(option.entity) : '';
	};

	function viewPlan() {
		const key = goal.added?.[0]?.key ?? target?.goal?.key;
		if (!key) return;
		goal.close();
		planUi.viewPlan(key, {
			label: equipment.comparing ? 'comparison' : 'equipment',
			reopen: () => {}
		});
	}

	$effect(() => {
		if (goal.gone) goal.close();
	});
	$effect(() => {
		void goal.item;
		allPlants = false;
	});
	onDestroy(() => goal.close());
</script>

{#snippet steps(list: PlanStep[])}
	<ol class="grid gap-1">
		{#each list as step (step.entity.key)}
			<li class="flex min-w-0 items-center justify-between gap-3">
				<span class="flex min-w-0 items-center gap-1.5">
					<EntityIcon entity={step.entity} size={16} />
					<span class="wrap-anywhere">{name(step.entity)}</span>
				</span>
				<span class="shrink-0 text-xs text-muted-foreground tabular-nums">
					{step.entity.kind === 'tech' ? 'Tech' : 'Project'} · {formatCostFull(step.cost)} RP
				</span>
			</li>
		{/each}
	</ol>
{/snippet}

{#snippet folded(title: string, items: EntityRef[])}
	{#if items.length}
		<details>
			<summary
				class="cursor-pointer rounded-sm py-0.5 text-muted-foreground select-none hover:text-foreground focus-visible:outline-ring"
			>
				{title} ({items.length})
			</summary>
			<p class="py-1 pl-4">{names(items)}</p>
		</details>
	{/if}
{/snippet}

{#snippet option(group: string, value: string, label: string, detail: string)}
	<Label
		for="{group}-{value}"
		class="flex cursor-pointer items-start gap-3 rounded-md border px-3 py-2 font-normal hover:bg-accent/50 has-data-[state=checked]:border-ring"
	>
		<RadioGroup.Item id="{group}-{value}" {value} class="mt-0.5" />
		<span class="grid min-w-0 gap-0.5">
			<span class="font-medium break-words">{label}</span>
			<span class="text-xs text-muted-foreground tabular-nums">{detail}</span>
		</span>
	</Label>
{/snippet}

<Dialog.Root
	bind:open={
		() => goal.open,
		(open) => {
			if (!open) goal.close();
		}
	}
>
	<Dialog.Content class="sm:max-w-xl">
		<Dialog.Header>
			<Dialog.Title class="pr-8">
				{goal.added ? 'Added to the plan' : `Plan research for ${goal.item ? name(goal.item) : ''}`}
			</Dialog.Title>
			<Dialog.Description>
				{#if goal.added && goal.campaign}
					{goal.added.length ? names(goal.added) : 'Your choice of route'} · {goal.campaign.name}
				{:else if goal.campaign}
					For {goal.campaign.name} · {scopeLabel(goal.campaign.scenario, goal.campaign.faction)}.
					Nothing changes until you add it.
				{:else}
					Choose the campaign to plan it for. It becomes the active campaign at once, even if you
					then cancel.
				{/if}
			</Dialog.Description>
		</Dialog.Header>

		<div
			class="-mx-4 grid gap-4 overflow-y-auto px-4 py-0.5 {goal.error
				? 'max-h-[40vh]'
				: 'max-h-[60vh]'}"
		>
			{#if goal.added}
				<p role="status">
					The goals and choices were saved together. The distances on the page now count from the
					new plan.
				</p>
			{:else if !goal.campaignId}
				{#if campaign.list?.length}
					<ul class="grid overflow-hidden rounded-lg border" aria-label="Campaigns">
						{#each campaign.list as c (c.id || 'new')}
							<li class="border-b last:border-b-0">
								<button
									type="button"
									class="grid w-full min-w-0 px-3 py-2 text-left hover:bg-accent focus-visible:bg-accent focus-visible:outline-none"
									disabled={!c.id}
									onclick={() => goal.choose(c.id)}
								>
									<span class="truncate font-medium">{c.name}</span>
									<span class="truncate text-xs text-muted-foreground">
										{scopeLabel(c.scenario, c.faction)}
									</span>
								</button>
							</li>
						{/each}
					</ul>
				{:else}
					<p class="text-muted-foreground">
						{campaign.list ? 'There are no campaigns yet.' : 'Loading campaigns…'}
					</p>
				{/if}
				<Button
					variant="outline"
					size="sm"
					class="justify-self-start"
					onclick={() => (creating = true)}
				>
					<Plus /> New campaign…
				</Button>
			{:else if goal.stale}
				<Alert.Root class="border-warning-border/60 bg-warning-subtle text-warning">
					<TriangleAlert />
					<Alert.Title>This preview is out of date</Alert.Title>
					<Alert.Description class="text-warning/90">
						The campaign or the settings changed since. Preview it again before adding it.
					</Alert.Description>
				</Alert.Root>
			{:else if preview}
				<div class="grid gap-4 {goal.loading ? 'opacity-60' : ''}" aria-busy={goal.loading}>
					{#if verdict}<p>{verdict}</p>{/if}

					{#each preview.choices as route (`${route.choice.node.key}|${route.choice.group}`)}
						{@const { choice } = route}
						{@const group = `${id}-${choice.node.key}-${choice.group}`}
						{@const decision = goal.decision(route)}
						{@const saved = goal.savedPick(route)}
						<section class="grid gap-1.5">
							<h3 class="font-medium" id={group}>
								{name(choice.node)} needs any one of these
								{#if decision === null}<span class="font-normal text-warning">
										· choose one
									</span>{/if}
							</h3>
							<RadioGroup.Root
								class="gap-1.5"
								aria-labelledby={group}
								disabled={goal.applying}
								bind:value={() => decision ?? '', (value) => goal.decide(route, value)}
							>
								{#if !saved}
									{@render option(
										group,
										'auto',
										`Auto: ${optionName(route, choice.auto)}`,
										'The least research as far as can be told now. It can change with the plan.'
									)}
								{/if}
								{#each choice.options as o (o.entity.key)}
									{@render option(
										group,
										o.entity.key,
										name(o.entity),
										optionCost(route, o.entity.key)
									)}
								{/each}
							</RadioGroup.Root>
							{#if saved}
								<p class="text-xs text-muted-foreground">
									{decision === saved
										? 'This campaign’s own choice. It stays unless you pick another.'
										: `This replaces the campaign’s own choice, ${optionName(route, saved)}.`}
									To leave it to Auto instead, use Choices on the Plan page.
								</p>
							{/if}
						</section>
					{/each}

					{#if preview.blocked !== 'target' && preview.blocked !== 'nothing'}
						<section class="grid gap-1.5" aria-label="What it adds to the plan">
							<h3 class={sectionHeading}>
								On top of the current plan{goal.undecided.length
									? ', with Auto where you have not chosen'
									: ''}
							</h3>
							<dl class="grid grid-cols-3 gap-2">
								<div class={statTile}>
									<dt class={statLabel}>Global techs</dt>
									<dd class={statValue} title="{formatCostFull(preview.change.tech)} RP">
										{formatChange(preview.change.tech)} RP
									</dd>
								</div>
								<div class={statTile}>
									<dt class={statLabel}>Faction projects</dt>
									<dd class={statValue} title="{formatCostFull(preview.change.project)} RP">
										{formatChange(preview.change.project)} RP
									</dd>
								</div>
								<div class={statTile}>
									<dt class={statLabel}>Steps</dt>
									<dd class={statValue}>
										{formatChange(
											preview.added.length + preview.concealed - preview.removed.length
										)}
									</dd>
								</div>
							</dl>
							<p class="text-xs text-muted-foreground">
								The whole plan then takes {formatCost(preview.techCost)} RP in techs, which all factions
								research together, and {formatCost(preview.projectCost)} RP in projects.
							</p>
						</section>
						{#if preview.added.length || preview.concealed}
							<section class="grid gap-1.5">
								<h3 class={sectionHeading}>New steps, in research order</h3>
								{@render steps(preview.added)}
								{#if preview.concealed}
									<p class="text-xs text-muted-foreground">
										{preview.concealed} more {preview.concealed === 1 ? 'is' : 'are'} hidden by the spoiler
										setting. The points above include {preview.concealed === 1 ? 'it' : 'them'}.
									</p>
								{/if}
							</section>
						{/if}
						{#if preview.removed.length}
							<section class="grid gap-1.5">
								<h3 class={sectionHeading}>No longer needed</h3>
								{@render steps(preview.removed)}
							</section>
						{/if}
						{#if preview.planned.length || preview.complete.length}
							<div>
								{@render folded('Already in the plan', preview.planned)}
								{@render folded('Already researched', preview.complete)}
							</div>
						{/if}
					{/if}

					{#if need}
						<section class="grid gap-1.5">
							<h3 class={sectionHeading}>It also needs a power plant</h3>
							<p>
								{need.label}{#if need.plants === null}. How much power it draws is not known, so
									fitting plants can't be listed.{:else if ready.length}. No research is left for {names(
										ready.map((p) => p.entity)
									)}.{:else if !plants.length}. None that fits can be researched here.{:else}, with
									enough output for {target && name(target.entity)}. Plan one with it:{/if}
							</p>
							{#if !ready.length && plants.length}
								<ul class="grid gap-1.5">
									{#each shownPlants as plant (plant.entity.key)}
										<li class="flex items-center gap-2.5">
											<Checkbox
												id="{id}-{plant.entity.key}"
												disabled={goal.applying}
												bind:checked={() => isExtra(plant), () => goal.toggleExtra(plant.entity)}
											/>
											<Label
												for="{id}-{plant.entity.key}"
												class="flex min-w-0 flex-1 justify-between gap-3 font-normal"
											>
												<span class="break-words">{name(plant.entity)}</span>
												<span class="shrink-0 text-xs text-muted-foreground tabular-nums">
													{plant.research!.state === 'planned'
														? 'In this plan'
														: `${formatChange(totalCost(plant.research!.cost))} RP more`}
												</span>
											</Label>
										</li>
									{/each}
								</ul>
								{#if shownPlants.length < plants.length}
									<Button
										variant="ghost"
										size="sm"
										class="justify-self-start"
										onclick={() => (allPlants = true)}
									>
										Show all {plants.length}
									</Button>
								{/if}
							{/if}
						</section>
					{/if}
					<p class="text-xs text-pretty text-muted-foreground">
						Research is only part of it. The game decides when a project is offered, and building
						also takes resources, a place to build and whatever else the design needs.
						{#if !settings.wikiSpoilers}
							Auto decides any requirement with an option hidden by the spoiler setting.
						{/if}
					</p>
				</div>
			{:else if !goal.error}
				<p class="flex items-center gap-2 py-4 text-muted-foreground" role="status">
					<LoaderCircle class="size-4 animate-spin" /> Working out the research…
				</p>
			{/if}
		</div>

		<!-- Outside the scrolling part, so that it shows wherever that is scrolled to. -->
		{#if goal.error}
			<Alert.Root variant="destructive">
				<TriangleAlert />
				<Alert.Title>{preview ? 'Not saved' : 'No preview'}</Alert.Title>
				<Alert.Description class="wrap-anywhere">
					<p>{goal.error}</p>
					<p>The campaign is unchanged.</p>
				</Alert.Description>
			</Alert.Root>
		{/if}

		<Dialog.Footer>
			{#if goal.added}
				<Button variant="outline" onclick={() => goal.close()}>
					{equipment.comparing ? 'Back to the comparison' : 'Back to the table'}
				</Button>
				<Button onclick={viewPlan}><Route /> View plan</Button>
			{:else}
				<Button variant="outline" disabled={goal.applying} onclick={() => goal.close()}>
					Cancel
				</Button>
				{#if goal.stale || (goal.error && !preview)}
					<Button onclick={() => goal.retry()}>Preview again</Button>
				{:else if preview?.blocked === 'nothing' && target?.goal && target.state === 'goal'}
					<Button onclick={viewPlan}><Route /> View plan</Button>
				{:else if goal.campaign}
					<Button disabled={!goal.canApply} onclick={() => goal.apply()}>
						{#if goal.applying}<LoaderCircle class="animate-spin" />{/if}
						<span class="max-w-56 truncate">Add to {goal.campaign.name}</span>
					</Button>
				{/if}
			{/if}
		</Dialog.Footer>
	</Dialog.Content>
</Dialog.Root>
<CampaignDialog bind:open={creating} oncreate={(c) => goal.choose(c.id)} />
