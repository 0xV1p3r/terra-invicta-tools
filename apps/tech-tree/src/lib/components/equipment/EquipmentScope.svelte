<script lang="ts">
	// Toolbar group of the equipment page: which campaign research distances are shown for, or none,
	// and then the scope to browse.
	import Route from '@lucide/svelte/icons/route';
	import { campaign } from '#lib/campaign.svelte.ts';
	import ScopeBar from '#lib/components/scope/ScopeBar.svelte';
	import { scopeLabel } from '#lib/components/scope/names.ts';
	import Pill, { pillItem } from '#lib/components/toolbar/Pill.svelte';
	import Tip from '#lib/components/toolbar/Tip.svelte';
	import * as Select from '#lib/components/ui/select/index.js';
	import { equipment } from '#lib/equipment-table.svelte.ts';
	import { app } from '#lib/state.svelte.ts';

	const NONE = '__none__';
	const active = $derived(equipment.inCampaign ? campaign.active : null);
	const label = $derived(active?.name ?? 'Without a campaign');

	function choose(id: string) {
		app.equipmentInCampaign = id !== NONE;
		if (id !== NONE && id !== campaign.activeId) campaign.activate(id);
	}
</script>

<Pill aria-label="Campaign">
	<Select.Root type="single" bind:value={() => active?.id ?? NONE, choose}>
		<Tip
			text={active
				? `Research distances for ${active.name} (${scopeLabel(active.scenario, active.faction)})`
				: 'Choose a campaign to see how far away its research is'}
		>
			<Select.Trigger
				size="sm"
				class="{pillItem} w-64 justify-between gap-2 pr-2 data-[size=sm]:h-8 data-[size=sm]:rounded-md"
				aria-label="Research distances for: {label}"
			>
				<span class="flex min-w-0 items-center gap-1.5">
					<Route class="shrink-0" />
					<span class="truncate">
						{label}{#if active}<span class="font-normal text-muted-foreground">
								{` · ${scopeLabel(active.scenario, active.faction)}`}
							</span>{/if}
					</span>
				</span>
			</Select.Trigger>
		</Tip>
		<Select.Content>
			<Select.Item value={NONE} label="Without a campaign">Without a campaign</Select.Item>
			{#if campaign.list?.length}
				<Select.Separator />
				<Select.Group>
					<Select.GroupHeading>Campaigns</Select.GroupHeading>
					{#each campaign.list as c (c.id || 'new')}
						<Select.Item value={c.id} label={c.name} disabled={!c.id}>
							<span class="grid min-w-0">
								<span class="truncate">{c.name}</span>
								<span class="truncate text-xs text-muted-foreground">
									{scopeLabel(c.scenario, c.faction)}
								</span>
							</span>
						</Select.Item>
					{/each}
				</Select.Group>
			{/if}
		</Select.Content>
	</Select.Root>
</Pill>
{#if !active}<ScopeBar />{/if}
