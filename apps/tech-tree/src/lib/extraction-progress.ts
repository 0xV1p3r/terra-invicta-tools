import type { ExtractStage } from './generated/ExtractStage';

const phases = {
	templates: { label: 'Templates', weight: 4 },
	locale: { label: 'Localization', weight: 4 },
	schema: { label: 'Schema', weight: 2 },
	images: { label: 'Images', weight: 88 },
	finish: { label: 'Finish', weight: 2 }
} satisfies Record<ExtractStage, { label: string; weight: number }>;

export const STAGES = (Object.keys(phases) as ExtractStage[]).map((id) => ({ id, ...phases[id] }));

export interface RunProgress {
	stage: ExtractStage | null;
	done: number;
	total: number;
	fraction: number;
	percent: number;
	imagesSkipped: boolean;
}

export function initialProgress(): RunProgress {
	return { stage: null, done: 0, total: 0, fraction: 0, percent: 0, imagesSkipped: false };
}

/** Shared by channel events and status polling. Only a new run resets this state. */
export function advanceProgress(
	previous: RunProgress,
	stage: ExtractStage | null,
	done = 0,
	total = 0
): RunProgress {
	if (!stage) return previous;
	const index = STAGES.findIndex((s) => s.id === stage);
	if (previous.stage && index < STAGES.findIndex((s) => s.id === previous.stage)) return previous;
	const sameStage = stage === previous.stage;
	const imagesSkipped =
		previous.imagesSkipped || (stage === 'finish' && previous.stage === 'schema');
	const fraction = Math.max(
		sameStage ? previous.fraction : 0,
		total > 0 ? Math.max(0, Math.min(1, done / total)) : 0
	);
	// Keep the displayed pair together: a second series or out-of-order worker report
	// must not replace a larger count with a smaller one.
	const keepCount = sameStage && (done < previous.done || total < previous.total);
	const denominator = imagesSkipped ? 100 - phases.images.weight : 100;
	const finished = STAGES.slice(0, index).reduce(
		(sum, s) => sum + (imagesSkipped && s.id === 'images' ? 0 : s.weight),
		0
	);
	return {
		stage,
		done: keepCount ? previous.done : Math.max(0, done),
		total: keepCount ? previous.total : Math.max(0, total),
		fraction,
		percent: Math.min(
			100,
			Math.max(previous.percent, (100 * (finished + phases[stage].weight * fraction)) / denominator)
		),
		imagesSkipped
	};
}
