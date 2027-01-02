<script lang="ts">
	// Creates a campaign (name, scenario, faction) or renames one. A campaign's scenario and faction
	// are fixed once created: they define what can be researched.
	import { untrack } from 'svelte';
	import type { Campaign } from '#lib/api.ts';
	import { campaign } from '#lib/campaign.svelte.ts';
	import { factionOf, scenarioOf } from '#lib/components/scope/names.ts';
	import ScopeSelect from '#lib/components/scope/ScopeSelect.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { Label } from '#lib/components/ui/label/index.js';
	import { app } from '#lib/state.svelte.ts';

	let {
		open = $bindable(false),
		renaming = null,
		oncreate
	}: {
		open?: boolean;
		/** Campaign to rename; null = create a new one. */
		renaming?: Campaign | null;
		/** A campaign was created (and made the active one). */
		oncreate?: (created: Campaign) => void;
	} = $props();

	const id = $props.id();
	let name = $state('');
	let scenario = $state<string | null>(null);
	let faction = $state<string | null>(null);
	let saving = $state(false);
	let error = $state<string | null>(null);

	const valid = $derived(
		!!name.trim() && (!!renaming || (!!scenarioOf(scenario) && !!factionOf(faction)))
	);

	// Fresh fields on every open, defaulting to the current scope (only opening resets them).
	$effect(() => {
		if (open) untrack(reset);
	});
	function reset() {
		error = null;
		saving = false;
		if (renaming) {
			name = renaming.name;
			return;
		}
		name = '';
		scenario = app.scope.scenario ?? app.meta?.scenarios.find((s) => s.listed)?.name ?? null;
		faction = app.scope.faction;
	}

	async function submit(e: SubmitEvent) {
		e.preventDefault();
		if (!valid || saving) return;
		saving = true;
		error = null;
		// Stays open on failure, with the error, so the name can be retried.
		const saved = renaming
			? await campaign.rename(renaming.id, name.trim())
			: await campaign.create(name.trim(), scenario!, faction!);
		if (saved) {
			open = false;
			if (!renaming) oncreate?.(saved);
		} else error = campaign.error ?? `Could not ${renaming ? 'rename' : 'create'} the campaign.`;
		saving = false;
	}
</script>

<Dialog.Root bind:open>
	<Dialog.Content class="sm:max-w-md">
		<form class="grid gap-4" onsubmit={submit}>
			<Dialog.Header>
				<Dialog.Title>{renaming ? 'Rename campaign' : 'New campaign'}</Dialog.Title>
				<Dialog.Description>
					{#if renaming}
						Scenario and faction stay as they are.
					{:else}
						Plan research for one playthrough. Mark what you have researched and pick goals; the
						scenario and faction decide what can be researched.
					{/if}
				</Dialog.Description>
			</Dialog.Header>
			<div class="grid gap-2">
				<Label for="{id}-name">Name</Label>
				<Input
					id="{id}-name"
					bind:value={name}
					placeholder="e.g. Resistance, 2026 start"
					required
				/>
			</div>
			{#if !renaming}
				<div class="grid gap-2">
					<Label id="{id}-scenario">Scenario</Label>
					<ScopeSelect kind="scenario" labelledby="{id}-scenario" bind:value={scenario} />
				</div>
				<div class="grid gap-2">
					<Label id="{id}-faction">Faction</Label>
					<ScopeSelect kind="faction" labelledby="{id}-faction" bind:value={faction} />
				</div>
			{/if}
			{#if error}<p class="text-sm text-destructive" role="alert">{error}</p>{/if}
			<Dialog.Footer>
				<Dialog.Close>
					{#snippet child({ props })}
						<Button {...props} type="button" variant="outline">Cancel</Button>
					{/snippet}
				</Dialog.Close>
				<Button type="submit" disabled={!valid || saving}>{renaming ? 'Rename' : 'Create'}</Button>
			</Dialog.Footer>
		</form>
	</Dialog.Content>
</Dialog.Root>
