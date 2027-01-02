// Equipment tables and the research they need: wrappers of the commands in
// src-tauri/src/equipment.rs, whose DTOs are generated from src-tauri/src/equipment/dto.rs.
//
// Nothing here changes a campaign. Save a preview's `candidate` with `campaign.applyPreview`,
// which refuses it if the campaign or the data changed since: goals and picks are one edit.
import { invoke } from '@tauri-apps/api/core';

import { mockMode, type Campaign, type EntityKey } from '#lib/api.ts';

import type { EquipmentCategory } from './generated/EquipmentCategory';
import type { EquipmentCell } from './generated/EquipmentCell';
import type { EquipmentContext } from './generated/EquipmentContext';
import type { EquipmentPage } from './generated/EquipmentPage';
import type { EquipmentQuery } from './generated/EquipmentQuery';
import type { EquipmentUnlock } from './generated/EquipmentUnlock';
import type { GoalPreview } from './generated/GoalPreview';
import type { GoalRequest } from './generated/GoalRequest';

export type { EquipmentBetter } from './generated/EquipmentBetter';
export type { EquipmentColumn } from './generated/EquipmentColumn';
export type { EquipmentFacet } from './generated/EquipmentFacet';
export type { EquipmentFacetOption } from './generated/EquipmentFacetOption';
export type { EquipmentFacetValue } from './generated/EquipmentFacetValue';
export type { EquipmentGap } from './generated/EquipmentGap';
export type { EquipmentOption } from './generated/EquipmentOption';
export type { EquipmentResearch } from './generated/EquipmentResearch';
export type { EquipmentResearchState } from './generated/EquipmentResearchState';
export type { EquipmentRow } from './generated/EquipmentRow';
export type { EquipmentUnit } from './generated/EquipmentUnit';
export type { EquipmentVariant } from './generated/EquipmentVariant';
export type { GoalBlock } from './generated/GoalBlock';
export type { GoalTarget } from './generated/GoalTarget';
export type { GoalTargetState } from './generated/GoalTargetState';
export type { PowerPlantNeed } from './generated/PowerPlantNeed';
export type { RouteChoice } from './generated/RouteChoice';
export type { UnavailableReason } from './generated/UnavailableReason';
export type { UnknownUnlockReason } from './generated/UnknownUnlockReason';
export type {
	EquipmentCategory,
	EquipmentCell,
	EquipmentContext,
	EquipmentPage,
	EquipmentQuery,
	EquipmentUnlock,
	GoalPreview,
	GoalRequest
};

/** Every category, in display order. */
export const EQUIPMENT_CATEGORIES = [
	'drive',
	'powerPlant',
	'radiator',
	'battery',
	'armor',
	'laser',
	'magneticGun',
	'gun',
	'missile',
	'particleWeapon',
	'plasmaWeapon',
	'habModule'
] as const satisfies readonly EquipmentCategory[];

/** The number in a cell; null if it is missing or does not apply (0 is a known zero). */
export const cellValue = (cell: EquipmentCell): number | null =>
	typeof cell === 'number' ? cell : null;

/** Whether research for an item can be planned: only for a verified unlock. */
export const canPlan = (unlock: EquipmentUnlock): boolean => unlock.kind === 'route';

/** The context to look at equipment in: a campaign's own scope, or `scope` without claims. */
export const equipmentContext = (
	campaign: Campaign | null,
	scope: { scenario: string | null; faction: string | null }
): EquipmentContext =>
	campaign
		? { kind: 'campaign', campaign }
		: { kind: 'sandbox', scenario: scope.scenario, faction: scope.faction };

type Invoke = <T>(command: string, args: Record<string, unknown>) => Promise<T>;

/** The API over `call`, which tests and the browser harness replace. */
export function createEquipmentApi(call: Invoke) {
	return {
		/**
		 * One category's table. Hidden items never count. Options left out: everything, in the
		 * game's order, without spoilers.
		 */
		getEquipment: (
			lang: string,
			context: EquipmentContext,
			category: EquipmentCategory,
			options: Partial<Omit<EquipmentQuery, 'category'>> = {}
		) => {
			const query: EquipmentQuery = {
				spoilers: false,
				keys: [],
				text: '',
				facets: {},
				thrusters: null,
				sort: null,
				descending: false,
				offset: 0,
				limit: null,
				...options,
				category
			};
			return call<EquipmentPage>('get_equipment', { lang, context, query });
		},
		/**
		 * What adding `targets` (research, or equipment standing for its project) to `campaign`
		 * changes. `candidate` is null while `blocked`; for `choice`, ask again with `picks` or
		 * `acceptAuto`. Rejects for unknown or hidden targets and for picks that are no option.
		 */
		previewGoals: (
			lang: string,
			campaign: Campaign,
			targets: EntityKey[],
			options: Partial<Omit<GoalRequest, 'targets'>> = {}
		) => {
			const request: GoalRequest = {
				picks: [],
				acceptAuto: false,
				spoilers: false,
				...options,
				targets
			};
			return call<GoalPreview>('preview_goals', { lang, campaign, request });
		}
	};
}

export type EquipmentApi = ReturnType<typeof createEquipmentApi>;

// Browser mode has invented equipment. `DEV` is spelled out so that builds drop it.
const mockCall: Invoke = async (command, args) =>
	(await import('./mock/equipment.ts')).equipmentCall(command, args);

export const equipmentApi: EquipmentApi = createEquipmentApi(
	import.meta.env.DEV && mockMode ? mockCall : invoke
);
