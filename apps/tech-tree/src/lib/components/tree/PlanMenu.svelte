<script lang="ts" module>
	import type { EntityKey } from '#lib/api.ts';

	export interface MenuTarget {
		key: EntityKey;
		name: string;
		/** Where the menu opens (client coordinates). */
		x: number;
		y: number;
	}
</script>

<script lang="ts">
	// Context menu of a tree card (right-click, Shift+F10 or the menu key on the selection):
	// mark research completed in the active campaign, or make it a goal. Un-marking research
	// other completed research depends on asks first, as those lose a requirement too.
	import Check from '@lucide/svelte/icons/check';
	import CheckCheck from '@lucide/svelte/icons/check-check';
	import LoaderCircle from '@lucide/svelte/icons/loader-circle';
	import Target from '@lucide/svelte/icons/target';
	import Undo2 from '@lucide/svelte/icons/undo-2';
	import X from '@lucide/svelte/icons/x';
	import { campaign, type PendingUnmark } from '#lib/campaign.svelte.ts';
	import * as AlertDialog from '#lib/components/ui/alert-dialog/index.js';
	import * as DropdownMenu from '#lib/components/ui/dropdown-menu/index.js';

	let {
		target = $bindable(null),
		nameOf,
		onclose
	}: {
		target?: MenuTarget | null;
		/** Display name of research (for the un-mark confirmation). */
		nameOf: (key: EntityKey) => string;
		/** The menu or confirmation closed: give the tree its focus back. */
		onclose?: () => void;
	} = $props();

	const MAX_NAMES = 12;

	// Kept while the menu fades out, so its content doesn't vanish first.
	let shown = $state.raw<MenuTarget | null>(null);
	$effect(() => {
		if (target) shown = target;
	});
	const anchor = $derived.by(() => {
		const { x, y } = shown ?? { x: 0, y: 0 };
		return { getBoundingClientRect: () => new DOMRect(x, y, 0, 0) };
	});
	const actions = $derived(shown ? campaign.actionsFor(shown.key) : null);
	const status = $derived(actions?.status);

	/** Un-marking awaiting confirmation, in the campaign it was asked for. */
	let pending = $state.raw<(PendingUnmark & { name: string }) | null>(null);

	async function unmark(key: EntityKey, name: string) {
		const ask = await campaign.unmark(key);
		if (ask) pending = { ...ask, name };
	}

	/** Un-mark what was confirmed; if that has changed meanwhile, ask again. */
	async function confirmUnmark() {
		const c = pending;
		pending = null;
		const ask = c && (await campaign.confirmUnmark(c));
		if (ask) pending = { ...ask, name: c.name };
	}

	const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;
</script>

<DropdownMenu.Root
	bind:open={
		() => target !== null,
		(open) => {
			if (!open) target = null;
		}
	}
>
	<DropdownMenu.Content
		class="w-64"
		customAnchor={anchor}
		side="bottom"
		align="start"
		sideOffset={2}
		onCloseAutoFocus={(e) => {
			e.preventDefault();
			onclose?.();
		}}
	>
		{#if shown}
			{@const key = shown.key}
			{@const name = shown.name}
			<DropdownMenu.Label class="truncate">{name}</DropdownMenu.Label>
			<DropdownMenu.Separator />
			{#if !campaign.active}
				<DropdownMenu.Item disabled>Choose or create a campaign to plan</DropdownMenu.Item>
			{:else}
				{#if status === undefined}
					<!-- Unknown status: offer nothing that could mark research its requirements lack. -->
					{#if actions?.planPending}
						<DropdownMenu.Item disabled>
							{#if campaign.loading}<LoaderCircle class="animate-spin" /> Loading plan…{:else}Plan
								unavailable{/if}
						</DropdownMenu.Item>
					{:else}
						<DropdownMenu.Item disabled>Not part of this campaign's research</DropdownMenu.Item>
					{/if}
				{:else if actions?.canUnmark}
					<DropdownMenu.Item onSelect={() => unmark(key, name)}>
						<Undo2 /> Un-mark
					</DropdownMenu.Item>
				{:else if status === 'unobtainable'}
					<DropdownMenu.Item disabled>{campaign.view.label(status)}</DropdownMenu.Item>
				{:else}
					<!-- Like the detail panel: research with unmarked requirements is marked with them. -->
					<DropdownMenu.Item disabled={!actions?.canMark} onSelect={() => campaign.markDone(key)}>
						<Check /> Mark researched
					</DropdownMenu.Item>
					{#if actions?.canMarkWithPrereqs}
						<DropdownMenu.Item onSelect={() => campaign.markDone(key, true)}>
							<CheckCheck /> Mark researched with prerequisites
						</DropdownMenu.Item>
					{/if}
				{/if}
				{#if actions?.goal}
					<DropdownMenu.Separator />
					<DropdownMenu.Item onSelect={() => campaign.removeGoal(key)}>
						<X /> Remove goal
					</DropdownMenu.Item>
				{:else if actions?.canAddGoal}
					<DropdownMenu.Separator />
					<DropdownMenu.Item onSelect={() => campaign.addGoal(key)}>
						<Target /> Add as goal
					</DropdownMenu.Item>
				{/if}
			{/if}
		{/if}
	</DropdownMenu.Content>
</DropdownMenu.Root>

<AlertDialog.Root
	bind:open={
		() => pending !== null,
		(open) => {
			if (!open) pending = null;
		}
	}
>
	<AlertDialog.Content
		onCloseAutoFocus={(e) => {
			e.preventDefault();
			onclose?.();
		}}
	>
		{#if pending}
			<AlertDialog.Header>
				<AlertDialog.Title>Un-mark {pending.name}?</AlertDialog.Title>
				<AlertDialog.Description>
					{plural(pending.lost.length, 'other completed item')}
					{pending.lost.length === 1 ? 'needs' : 'need'} it and will be un-marked too:
				</AlertDialog.Description>
			</AlertDialog.Header>
			<ul class="max-h-60 list-disc overflow-y-auto pl-5 text-sm">
				{#each pending.lost.slice(0, MAX_NAMES) as key (key)}
					<li>{nameOf(key)}</li>
				{/each}
				{#if pending.lost.length > MAX_NAMES}
					<li class="text-muted-foreground">+{pending.lost.length - MAX_NAMES} more</li>
				{/if}
			</ul>
			<AlertDialog.Footer>
				<AlertDialog.Cancel>Cancel</AlertDialog.Cancel>
				<AlertDialog.Action onclick={confirmUnmark}>
					Un-mark {plural(pending.lost.length + 1, 'item')}
				</AlertDialog.Action>
			</AlertDialog.Footer>
		{/if}
	</AlertDialog.Content>
</AlertDialog.Root>
