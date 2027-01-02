<script lang="ts">
	import { app } from '#lib/state.svelte.ts';
	import Pill from '#lib/components/toolbar/Pill.svelte';
	import ScopeSelect from './ScopeSelect.svelte';
</script>

<Pill aria-label="Data scope">
	{#each ['scenario', 'faction'] as const as kind (kind)}
		<ScopeSelect
			{kind}
			bind:value={() => app.scope[kind], (value) => (app.scope = { ...app.scope, [kind]: value })}
		/>
	{/each}
</Pill>
