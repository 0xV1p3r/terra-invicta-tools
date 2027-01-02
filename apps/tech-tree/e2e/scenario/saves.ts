// The invented game saves: what importing or previewing each one yields. No save file is read.
import type { Campaign, EntityKey, ResearchPreview, SaveCandidate, SaveLink } from '#lib/api.ts';
import {
	entityRef,
	FACTION,
	LASER,
	LOGISTICS,
	OTHER_FACTION,
	PLASMA,
	RING,
	SCENARIO,
	SURVEY,
	TORCH
} from './research.ts';

export const SAVE_DIR = '/synthetic/saves';

interface Save {
	path: string;
	faction: string;
	/** Unix seconds. */
	modified: number;
	done: EntityKey[];
	link: Pick<SaveLink, 'gameDate' | 'available' | 'progress'>;
}

/** The first save: Ring's prerequisites are met, but the game has not unlocked it. */
export const SAVE_A: Save = {
	path: `${SAVE_DIR}/First.gz`,
	faction: FACTION,
	modified: 1_900_000_000,
	done: [SURVEY, PLASMA, LOGISTICS],
	link: { gameDate: '2030-01-10', available: [TORCH], progress: [] }
};

/** Later in the same playthrough: Laser is done, Ring unlocked and begun. */
export const SAVE_B: Save = {
	path: `${SAVE_DIR}/Second.gz`,
	faction: FACTION,
	modified: 1_900_086_400,
	done: [SURVEY, PLASMA, LOGISTICS, LASER],
	link: {
		gameDate: '2030-06-01',
		available: [TORCH, RING],
		progress: [{ key: RING, points: 120, active: true }]
	}
};

/** Before the first one, without Logistics. */
export const SAVE_OLD: Save = {
	path: `${SAVE_DIR}/Older.gz`,
	faction: FACTION,
	modified: 1_899_900_000,
	done: [SURVEY, PLASMA],
	link: { gameDate: '2029-11-20', available: [TORCH], progress: [] }
};

/** Another faction's campaign. */
export const SAVE_OTHER: Save = {
	path: `${SAVE_DIR}/OtherFaction.gz`,
	faction: OTHER_FACTION,
	modified: 1_900_100_000,
	done: [SURVEY],
	link: { gameDate: '2030-07-01', available: [], progress: [] }
};

const SAVES = [SAVE_OTHER, SAVE_B, SAVE_A, SAVE_OLD];

function readSave(path: string): Save {
	const save = SAVES.find((s) => s.path === path);
	if (!save) throw `There is no save at ${path} (moved or deleted?).`;
	return save;
}

/** Why `save` can't update `campaign`, in the backend's words. */
function mismatch(campaign: Campaign, save: Save): string | null {
	return campaign.scenario === SCENARIO && campaign.faction === save.faction
		? null
		: `This save is a ${SCENARIO} campaign as ${save.faction}, not the campaign's ${campaign.scenario} as ${campaign.faction}.`;
}

const completions = (save: Save) => save.done.map((key) => ({ key, count: 1 }));

function linkTo(save: Save): SaveLink {
	return {
		path: save.path,
		saveVersion: '9.9.9',
		researchSpeed: 1,
		scenarioInferred: false,
		modded: false,
		imported: save.modified,
		completed: completions(save),
		campaignStarted: '2029-01-01 12:00:00',
		...save.link
	};
}

export function importSave(path: string): Campaign {
	const save = readSave(path);
	return {
		id: '',
		name: `Example ${save.link.gameDate}`,
		scenario: SCENARIO,
		faction: save.faction,
		completed: completions(save),
		goals: [],
		picks: [],
		save: linkTo(save),
		updated: 0
	};
}

export function recentSaves(campaign: Campaign): SaveCandidate[] {
	return SAVES.map((save) => ({
		path: save.path,
		fileName: save.path.slice(SAVE_DIR.length + 1),
		modified: save.modified,
		gameDate: save.link.gameDate,
		problem: mismatch(campaign, save)
	}));
}

/** What a preview reports as changed. */
type Changes = Omit<ResearchPreview, 'candidate' | 'kind'>;

const item = (key: EntityKey, lang: string) => ({ key, entity: entityRef(key, lang) });

const NO_CHANGES = {
	completions: [],
	manualKnown: true,
	newlyAvailable: [],
	noLongerAvailable: [],
	discovery: [],
	addsDiscovery: false,
	progress: [],
	older: false,
	otherPlaythrough: false
};

/** The scripted differences, by the game dates of the two states. */
const CHANGES: Record<string, (lang: string) => Changes> = {
	[`${SAVE_A.link.gameDate} → ${SAVE_B.link.gameDate}`]: (lang) => ({
		...NO_CHANGES,
		completions: [{ item: item(LASER, lang), from: 0, to: 1, manual: false }],
		newlyAvailable: [item(RING, lang)],
		progress: [{ item: item(RING, lang), from: null, to: { points: 120, active: true } }]
	}),
	[`${SAVE_B.link.gameDate} → ${SAVE_A.link.gameDate}`]: (lang) => ({
		...NO_CHANGES,
		completions: [{ item: item(LASER, lang), from: 1, to: 0, manual: false }],
		noLongerAvailable: [item(RING, lang)],
		progress: [{ item: item(RING, lang), from: { points: 120, active: true }, to: null }]
	}),
	[`${SAVE_A.link.gameDate} → ${SAVE_OLD.link.gameDate}`]: (lang) => ({
		...NO_CHANGES,
		completions: [{ item: item(LOGISTICS, lang), from: 1, to: 0, manual: false }],
		older: true
	})
};

function preview(
	campaign: Campaign,
	candidate: Campaign,
	kind: ResearchPreview['kind'],
	lang: string
): ResearchPreview {
	const step = `${campaign.save?.gameDate} → ${candidate.save?.gameDate}`;
	const changes = CHANGES[step];
	if (!changes) throw new Error(`no scripted preview for ${step}`);
	return { ...changes(lang), kind, candidate };
}

export function previewSave(path: string, campaign: Campaign, lang: string): ResearchPreview {
	const save = readSave(path);
	const problem = mismatch(campaign, save);
	if (problem) throw problem;
	const candidate = {
		...campaign,
		completed: completions(save),
		save: linkTo(save),
		previous: { completed: campaign.completed, save: campaign.save }
	};
	return preview(campaign, candidate, 'update', lang);
}

export function previewUndo(campaign: Campaign, lang: string): ResearchPreview {
	if (!campaign.previous) throw 'There is no save update to undo.';
	return preview(campaign, { ...campaign, ...campaign.previous, previous: null }, 'undo', lang);
}
