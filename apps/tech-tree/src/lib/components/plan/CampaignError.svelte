<script lang="ts">
	// What went wrong with the last campaign action or plan, until it is dismissed or an action is
	// tried again. In the plan panel, or under the toolbar while the panel is closed.
	import TriangleAlert from '@lucide/svelte/icons/triangle-alert';
	import X from '@lucide/svelte/icons/x';
	import { campaign } from '#lib/campaign.svelte.ts';
	import { panelPadding } from '#lib/components/styles.ts';
</script>

{#if campaign.error}
	<div
		class="flex shrink-0 items-start gap-2 border-b bg-card {panelPadding} py-1.5 text-xs text-destructive"
		role="alert"
	>
		<TriangleAlert class="mt-px size-3.5 shrink-0" />
		<span class="min-w-0 flex-1 break-words">{campaign.error}</span>
		<button
			type="button"
			class="shrink-0 rounded-sm opacity-70 hover:opacity-100 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
			aria-label="Dismiss error"
			onclick={() => (campaign.error = null)}
		>
			<X class="size-3.5" />
		</button>
	</div>
{/if}
