// The synthetic scenario behind a journey: campaigns kept as the backend's files would be, and
// the scripted research, saves and plans.
import type { Campaign, EntityKey, PlanResult } from '#lib/api.ts';
import { getEquipment, previewGoals } from '#lib/mock/equipment.ts';
import { Backend } from '../harness/backend.ts';
import { stepsOf, planOf } from './plans.ts';
import { FACTION, graphOf, meta, SCENARIO, treeOf } from './research.ts';
import { importSave, previewSave, previewUndo, recentSaves, SAVE_DIR } from './saves.ts';
import { detailOf, searchFor, wikiEntries, wikiIndex } from './wiki.ts';

export class Scenario {
	/** Campaigns "on disk", in the order they were created. */
	readonly campaigns = new Map<string, Campaign>();
	/** What the native file picker returns next; null = dismissed. */
	pickedFile: string | null = null;
	/** Research that is a spoiler in plans, previews, details and search. */
	readonly spoilers = new Set<EntityKey>();
	/** What the campaign's save says of projects that are not unlocked. */
	discovery: PlanResult['discovery'] = {};
	/** Ticks on every save, so `updated` never depends on the real time. */
	private clock = 1_900_000_000;

	readonly backend = new Backend({
		get_meta: () => meta,
		list_builds: () => [
			{
				dir: meta.buildId,
				buildId: meta.buildId,
				lastUpdated: null,
				gameVersion: meta.gameVersion,
				loaded: true,
				latest: true
			}
		],
		detect_game: () => null,
		extraction_status: () => null,
		get_tree: ({ scope, filter }) => treeOf(filter, scope.lang),
		get_properties: () => [],
		get_entity: ({ scope, key }) => this.markSpoilers(detailOf(key, scope.lang)),
		search: ({ scope, query, all, kinds, limit }) =>
			searchFor(query, scope.lang, all)
				.filter((hit) => !kinds.length || kinds.includes(hit.entity.kind))
				.slice(0, limit)
				.map((hit) => this.markSpoilers(hit)),
		get_wiki_index: ({ scope, spoilers }) => wikiIndex(scope.lang, spoilers),
		get_wiki_entries: ({ scope, ...query }) => wikiEntries(scope.lang, query),
		get_equipment: getEquipment,
		preview_goals: previewGoals,
		list_campaigns: () => [...this.campaigns.values()].sort((a, b) => b.updated - a.updated),
		save_campaign: ({ campaign }) => this.save(campaign),
		delete_campaign: ({ id }) => void this.campaigns.delete(id),
		get_plan: ({ campaign, lang }) =>
			this.markSpoilers({
				...planOf(campaign, lang),
				discovery: this.discovery,
				spoilers: [...this.spoilers]
			}),
		get_plan_graph: ({ campaign, lang }) => {
			const { techCost, projectCost } = planOf(campaign, lang);
			return { ...graphOf(stepsOf(campaign), lang), totalCost: techCost + projectCost };
		},
		plan_mark: ({ campaign, key }) => ({
			...campaign,
			completed: [...campaign.completed, { key, count: 1 }]
		}),
		save_dir: () => SAVE_DIR,
		import_save: ({ path }) => importSave(path),
		preview_save: ({ path, campaign, lang }) =>
			this.markSpoilers(previewSave(path, campaign, lang)),
		preview_undo: ({ campaign, lang }) => this.markSpoilers(previewUndo(campaign, lang)),
		recent_saves: ({ campaign }) => recentSaves(campaign),
		'plugin:dialog|open': () => this.pickedFile,
		'plugin:updater|check': () => null
	});

	/** `result` with every reference to one of `spoilers` marked as such. */
	private markSpoilers<T>(result: T): T {
		return JSON.parse(
			JSON.stringify(result, (_, value) =>
				value && 'spoiler' in Object(value) && this.spoilers.has(value.key)
					? { ...value, spoiler: true }
					: value
			)
		) as T;
	}

	/** Store `campaign` as the backend does; also seeds one before the page opens. */
	save(campaign: Campaign): Campaign {
		const saved = {
			...campaign,
			id: campaign.id || `campaign-${this.campaigns.size + 1}`,
			updated: ++this.clock
		};
		this.campaigns.set(saved.id, saved);
		return saved;
	}

	/** A campaign marked by hand, with nothing researched. */
	seedManual(name: string, goals: EntityKey[]): Campaign {
		return this.save({
			id: '',
			name,
			scenario: SCENARIO,
			faction: FACTION,
			completed: [],
			goals,
			picks: [],
			save: null,
			updated: 0
		});
	}

	/** A campaign imported from the save at `path`. */
	seedImported(path: string, goals: EntityKey[]): Campaign {
		return this.save({ ...importSave(path), goals });
	}

	/** The stored campaign called `name`. */
	stored(name: string): Campaign {
		const found = [...this.campaigns.values()].find((c) => c.name === name);
		if (!found) throw new Error(`no stored campaign ${name}`);
		return found;
	}
}
