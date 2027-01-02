// The backend commands the browser journeys answer: arguments as `tauriApi` sends them, results
// as its wrappers in `#lib/api.ts` declare them. A changed DTO or wrapper therefore fails
// `pnpm check` here. Add a command when a journey first needs it.
import type {
	api,
	Campaign,
	EntityKey,
	EntityKind,
	FullLayout,
	ScopeArgs,
	TreeFilter
} from '#lib/api.ts';
import type { EquipmentApi } from '#lib/equipment.ts';
import type { GetEquipment, PreviewGoals } from '#lib/mock/equipment.ts';

type Api = typeof api;
type Command<Method extends keyof Api, Args = Record<string, never>> = {
	args: Args;
	result: Awaited<ReturnType<Api[Method]>>;
};

export interface Commands {
	get_meta: Command<'getMeta', { lang: string }>;
	list_builds: Command<'listBuilds'>;
	detect_game: Command<'detectGame', { saved: string | null }>;
	extraction_status: Command<'extractionStatus'>;
	get_tree: Command<
		'getTree',
		{ scope: ScopeArgs; filter: TreeFilter; layout: FullLayout; mergeEdges: boolean }
	>;
	get_properties: Command<'getProperties', { scope: ScopeArgs; filter: TreeFilter }>;
	get_entity: Command<'getEntity', { scope: ScopeArgs; key: EntityKey }>;
	search: Command<
		'search',
		{ scope: ScopeArgs; query: string; limit: number; all: boolean; kinds: EntityKind[] }
	>;
	get_wiki_index: Command<'getWikiIndex', { scope: ScopeArgs; spoilers: boolean }>;
	get_wiki_entries: Command<
		'getWikiEntries',
		{
			scope: ScopeArgs;
			template: string;
			spoiler: boolean;
			filter: string;
			offset: number;
			limit: number | null;
		}
	>;
	get_equipment: {
		args: GetEquipment;
		result: Awaited<ReturnType<EquipmentApi['getEquipment']>>;
	};
	preview_goals: {
		args: PreviewGoals;
		result: Awaited<ReturnType<EquipmentApi['previewGoals']>>;
	};
	list_campaigns: Command<'listCampaigns'>;
	save_campaign: Command<'saveCampaign', { campaign: Campaign }>;
	delete_campaign: Command<'deleteCampaign', { id: string }>;
	get_plan: Command<'getPlan', { lang: string; campaign: Campaign }>;
	get_plan_graph: Command<
		'getPlanGraph',
		{ lang: string; campaign: Campaign; mergeEdges: boolean }
	>;
	plan_mark: Command<
		'planMark',
		{ lang: string; campaign: Campaign; key: EntityKey; withPrereqs: boolean }
	>;
	save_dir: Command<'saveDir', { linked: string | null }>;
	import_save: Command<'importSave', { lang: string; path: string }>;
	preview_save: Command<'previewSave', { lang: string; path: string; campaign: Campaign }>;
	preview_undo: Command<'previewUndo', { lang: string; campaign: Campaign }>;
	recent_saves: Command<'recentSaves', { dir: string; campaign: Campaign }>;
	/** The native file picker; null = dismissed. */
	'plugin:dialog|open': { args: { options: { title?: string } }; result: string | null };
	/** No update of the app. */
	'plugin:updater|check': { args: { timeout?: number }; result: null };
}

export type CommandName = keyof Commands;
export type Handlers = {
	[C in CommandName]?: (args: Commands[C]['args']) => Commands[C]['result'];
};
