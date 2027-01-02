<script lang="ts">
	import { onMount, untrack } from 'svelte';
	import LoaderCircle from '@lucide/svelte/icons/loader-circle';
	import PanelLeftClose from '@lucide/svelte/icons/panel-left-close';
	import PanelLeftOpen from '@lucide/svelte/icons/panel-left-open';
	import PanelRightClose from '@lucide/svelte/icons/panel-right-close';
	import PanelRightOpen from '@lucide/svelte/icons/panel-right-open';
	import { api, mockMode, type ExtractArgs, type TreeGraph } from '#lib/api.ts';
	import { campaign } from '#lib/campaign.svelte.ts';
	import { dataRevision, onDataChanged } from '#lib/data.svelte.ts';
	import CampaignError from '#lib/components/plan/CampaignError.svelte';
	import GoalDialog from '#lib/components/plan/GoalDialog.svelte';
	import PlanEmpty from '#lib/components/plan/PlanEmpty.svelte';
	import PlanPanel from '#lib/components/plan/PlanPanel.svelte';
	import PlanToolbar from '#lib/components/plan/PlanToolbar.svelte';
	import { planUi } from '#lib/components/plan/plan-ui.svelte.ts';
	import EquipmentPage from '#lib/components/equipment/EquipmentPage.svelte';
	import EquipmentScope from '#lib/components/equipment/EquipmentScope.svelte';
	import DetailPanel from '#lib/components/detail/DetailPanel.svelte';
	import Onboarding from '#lib/components/onboarding/Onboarding.svelte';
	import UpdateNotice from '#lib/components/onboarding/UpdateNotice.svelte';
	import AppUpdateNotice from '#lib/components/update/AppUpdateNotice.svelte';
	import ScopeBar from '#lib/components/scope/ScopeBar.svelte';
	import WikiDialog from '#lib/components/wiki/WikiDialog.svelte';
	import SearchPalette from '#lib/components/search/SearchPalette.svelte';
	import SettingsDialog from '#lib/components/settings/SettingsDialog.svelte';
	import Pill, { pillIcon } from '#lib/components/toolbar/Pill.svelte';
	import PillDivider from '#lib/components/toolbar/PillDivider.svelte';
	import Tip from '#lib/components/toolbar/Tip.svelte';
	import TreeCanvas from '#lib/components/tree/TreeCanvas.svelte';
	import TreeFilters from '#lib/components/tree/TreeFilters.svelte';
	import ViewBar from '#lib/components/tree/ViewBar.svelte';
	import MapPane from '#lib/components/map/MapPane.svelte';
	import MapToolbar from '#lib/components/map/MapToolbar.svelte';
	import { mapState } from '#lib/components/map/map-state.svelte.ts';
	import SolarMap from '#lib/components/map/SolarMap.svelte';
	import { Badge } from '#lib/components/ui/badge/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Tooltip from '#lib/components/ui/tooltip/index.js';
	import { extraction } from '#lib/extraction.svelte.ts';
	import { app, isMapKey, switchData } from '#lib/state.svelte.ts';

	// The map mounts on first use and then stays (like the tree) so switching back is instant.
	let mapMounted = $state(false);
	$effect(() => {
		if (app.page === 'map') mapMounted = true;
	});

	/**
	 * The equipment page has no use for the details of research and bodies selected elsewhere,
	 * which would only take room from the table; the selection is still there on their pages.
	 */
	const detailed = $derived(
		app.selected !== null &&
			(app.page !== 'equipment' ||
				!(isMapKey(app.selected) || /^TI(Tech|Project)Template:/.test(app.selected)))
	);

	/** The tree on screen, for the view controls (null while a new view loads). */
	let treeGraph = $state.raw<TreeGraph | null>(null);

	// Scenario and faction names are localized: refetch on a language change (the old metadata
	// stays on screen meanwhile).
	$effect(() => {
		const lang = app.scope.lang;
		untrack(() => void app.loadMeta(lang).catch(() => {}));
	});

	// Campaigns are kept apart from the game data: load them once there is data to plan against.
	let campaignsRequested = false;
	$effect(() => {
		if (!app.meta || campaignsRequested) return;
		campaignsRequested = true;
		void campaign.load();
	});

	// The stores reset themselves on a data switch; the page forgets its own view of the old data.
	onMount(() =>
		onDataChanged(() => {
			treeGraph = null;
			mapMounted = false;
		})
	);

	async function chooseDataDir(current?: string) {
		const path = await api.pickFolder('Choose the extracted data folder', current);
		if (!path) return;
		await switchData(() => api.setDataDir(path));
	}

	function switchBuild(buildId: string | null) {
		return switchData(() => api.setBuild(buildId));
	}

	// After a window reload, follow an extraction that is still running; then show its build.
	onMount(() => {
		// A reload failure is shown by `app.error`.
		void switchData(() => extraction.resume()).catch(() => {});
	});

	/**
	 * Extract the game data; once the backend has loaded the new build, show it. A cancelled or
	 * failed extraction (null) leaves the data and the view as they were.
	 */
	function extract(args: ExtractArgs) {
		return switchData(async () => (await extraction.run(args)) !== null);
	}
</script>

<Tooltip.Provider delayDuration={300}>
	{#if app.error}
		<Onboarding {extract} chooseDataDir={() => chooseDataDir()} loadError={app.error} />
	{:else if !app.meta}
		<main class="grid h-screen place-items-center text-muted-foreground" role="status">
			<span class="flex items-center gap-2">
				<LoaderCircle class="size-5 animate-spin" /> Loading game data…
			</span>
		</main>
	{:else}
		<!-- Remounts everything below on a data switch, so no component keeps data of the old build. -->
		{#key dataRevision.current}
			<div class="flex h-screen flex-col overflow-hidden">
				<h1 class="sr-only">Terra Invicta Tools</h1>
				<!-- The left column wraps whole groups. Utilities stay in the top right. -->
				<div
					class="@container relative z-10 grid shrink-0 grid-cols-[minmax(0,1fr)_auto] items-start gap-3 border-b bg-card px-3 py-1.5 shadow-sm max-sm:grid-cols-1"
					role="region"
					aria-label={app.page === 'map'
						? 'Map toolbar'
						: app.page === 'plan'
							? 'Plan toolbar'
							: app.page === 'equipment'
								? 'Equipment toolbar'
								: 'Tree toolbar'}
				>
					<div class="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1.5">
						{#if app.planning || app.page === 'map'}
							{@const label = app.planning ? 'Plan panel' : 'Bodies pane'}
							{@const open = app.planning ? planUi.panelOpen : mapState.paneOpen}
							<Pill aria-label={label}>
								<Tip text={`${open ? 'Hide' : 'Show'} ${label.toLowerCase()}`}>
									<Button
										variant="ghost"
										size="icon"
										class={pillIcon}
										aria-label={label}
										aria-pressed={open}
										onclick={() => {
											if (app.planning) planUi.togglePanel();
											else mapState.paneOpen = !open;
										}}
									>
										{#if open}<PanelLeftClose />{:else}<PanelLeftOpen />{/if}
									</Button>
								</Tip>
							</Pill>
						{/if}
						<ViewBar graph={treeGraph} />
						{#if app.page === 'plan'}
							<PlanToolbar />
						{:else if app.page === 'equipment'}
							<EquipmentScope />
						{:else}
							<ScopeBar />
						{/if}
						{#if app.page === 'tree'}
							<div class="flex max-w-full flex-wrap items-center gap-x-3 gap-y-1.5">
								<TreeFilters />
							</div>
						{:else if app.page === 'map'}
							<MapToolbar />
						{/if}
					</div>
					<Pill class="gap-0.5 justify-self-end" aria-label="Search and settings">
						<SearchPalette />
						<WikiDialog />
						<PillDivider />
						<SettingsDialog {chooseDataDir} {switchBuild} {extract} />
						<Tip
							text={detailed
								? app.panelOpen
									? 'Hide details panel'
									: 'Show details panel'
								: app.page === 'map'
									? 'Select a body to see its details'
									: app.page === 'plan' && !app.planning
										? 'Open a campaign to plan its research'
										: app.page === 'equipment'
											? 'Search for an entity to see its details'
											: 'Select a tech or project to see its details'}
						>
							<!-- aria-disabled rather than disabled, so keyboard users can reach the explanation. -->
							<Button
								variant="ghost"
								size="icon"
								class="{pillIcon} aria-disabled:cursor-default aria-disabled:opacity-40 aria-disabled:hover:bg-transparent"
								aria-label="Details panel"
								aria-pressed={app.panelOpen}
								aria-disabled={!detailed}
								onclick={() => {
									if (detailed) app.panelOpen = !app.panelOpen;
								}}
							>
								{#if app.panelOpen}<PanelRightClose />{:else}<PanelRightOpen />{/if}
							</Button>
						</Tip>
					</Pill>
				</div>
				<GoalDialog />
				<AppUpdateNotice />
				<UpdateNotice {extract} />
				<!-- Research can be planned from the tree and the details panel without the plan panel. -->
				{#if app.planning && !planUi.panelOpen}<CampaignError />{/if}
				<div class="flex min-h-0 flex-1">
					{#if app.planning && planUi.panelOpen}
						<div class="w-80 shrink-0">
							<PlanPanel />
						</div>
					{/if}
					{#if app.page === 'map' && mapState.paneOpen}
						<div class="w-80 shrink-0">
							<MapPane />
						</div>
					{/if}
					<!-- One canvas for the tree page and the plan page: it shows what the page asks for. -->
					<main class="min-w-0 flex-1" class:hidden={app.page !== 'tree' && !app.planning}>
						<TreeCanvas bind:graph={treeGraph} />
					</main>
					{#if app.page === 'plan' && !app.planning}
						<main class="min-w-0 flex-1">
							<PlanEmpty />
						</main>
					{/if}
					{#if app.page === 'equipment'}
						<main class="min-w-0 flex-1">
							<EquipmentPage />
						</main>
					{/if}
					{#if mapMounted}
						<main class="min-w-0 flex-1" class:hidden={app.page !== 'map'}>
							<SolarMap />
						</main>
					{/if}
					{#if app.panelOpen && detailed}
						<div class="w-[420px] shrink-0">
							<DetailPanel />
						</div>
					{/if}
				</div>
				{#if mockMode}
					<!-- Dev-only marker; kept out of the toolbar flow so it can't push the pills around. -->
					<Badge
						variant="outline"
						class="pointer-events-none fixed left-1/2 z-20 -translate-x-1/2 bg-card/90 text-amber-400 {app.page ===
						'map'
							? 'bottom-28'
							: 'bottom-3'}"
					>
						mock data
					</Badge>
				{/if}
			</div>
		{/key}
	{/if}
</Tooltip.Provider>
