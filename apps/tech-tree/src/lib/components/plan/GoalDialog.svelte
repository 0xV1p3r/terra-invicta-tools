<script lang="ts">
	// Chooses the campaign research is added to as goals (see `goalRequest`): lists the campaigns,
	// creates one if needed, and says where the research stands in the chosen one before adding it.
	import Plus from '@lucide/svelte/icons/plus';
	import { campaign } from '#lib/campaign.svelte.ts';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import { Label } from '#lib/components/ui/label/index.js';
	import * as RadioGroup from '#lib/components/ui/radio-group/index.js';
	import { goalRequest as request } from '#lib/goal-request.svelte.ts';
	import { describeCheck } from '#lib/goals.ts';
	import CampaignDialog from './CampaignDialog.svelte';
	import { campaignScope } from './plan-ui.svelte.ts';

	const id = $props.id();
	let creating = $state(false);
	const chosen = $derived(request.destination);
	const plural = $derived(request.goals.length > 1);
	const said = $derived(
		chosen && request.check
			? describeCheck(request.check, request.goals, campaignScope(chosen))
			: null
	);
</script>

<Dialog.Root
	bind:open={
		() => request.open,
		(open) => {
			if (!open) request.close();
		}
	}
>
	<Dialog.Content class="sm:max-w-md">
		<Dialog.Header>
			<Dialog.Title>{plural ? 'Add goals' : 'Add goal'}</Dialog.Title>
			<Dialog.Description>
				Choose the campaign to plan {request.goals.map((g) => g.name).join(', ')} for.
			</Dialog.Description>
		</Dialog.Header>
		{#if campaign.list?.length}
			<RadioGroup.Root
				class="-mx-1 max-h-[40vh] gap-1 overflow-y-auto p-1"
				aria-label="Campaign"
				disabled={request.adding}
				bind:value={() => request.campaignId ?? '', (value) => void request.choose(value)}
			>
				{#each campaign.list as c (c.id)}
					<Label
						for="{id}-{c.id}"
						class="flex cursor-pointer items-center gap-3 rounded-md border px-3 py-2 font-normal hover:bg-accent/50 has-data-[state=checked]:border-ring"
					>
						<RadioGroup.Item id="{id}-{c.id}" value={c.id} />
						<span class="grid min-w-0 gap-0.5">
							<span class="truncate leading-5 font-medium">{c.name}</span>
							<span class="truncate text-xs text-muted-foreground">{campaignScope(c)}</span>
						</span>
					</Label>
				{/each}
			</RadioGroup.Root>
		{:else}
			<p class="text-sm text-muted-foreground">
				{campaign.list ? 'There are no campaigns yet.' : 'Loading campaigns…'}
			</p>
		{/if}
		<Button
			variant="outline"
			size="sm"
			class="justify-self-start"
			disabled={request.adding}
			onclick={() => (creating = true)}
		>
			<Plus /> New campaign…
		</Button>
		<div class="grid min-h-5 gap-1 text-sm" role="status">
			{#if request.error}
				<p class="break-words text-destructive">{request.error}</p>
			{:else if chosen && !request.check}
				<p class="text-muted-foreground">Checking {chosen.name}…</p>
			{:else if chosen}
				{#if said}<p>{said}</p>{/if}
				{#if request.canAdd && chosen.id !== campaign.activeId}
					<p class="text-muted-foreground">{chosen.name} becomes the active campaign.</p>
				{/if}
			{/if}
		</div>
		<Dialog.Footer>
			<Button variant="outline" disabled={request.adding} onclick={() => request.close()}>
				Cancel
			</Button>
			{#if request.error && !request.check}
				<Button onclick={() => request.retry()}>Retry</Button>
			{:else}
				<Button disabled={!request.canAdd} onclick={() => request.add()}>
					<span class="max-w-56 truncate">{chosen ? `Add to ${chosen.name}` : 'Add'}</span>
				</Button>
			{/if}
		</Dialog.Footer>
	</Dialog.Content>
</Dialog.Root>
<CampaignDialog bind:open={creating} oncreate={(c) => void request.choose(c.id)} />
