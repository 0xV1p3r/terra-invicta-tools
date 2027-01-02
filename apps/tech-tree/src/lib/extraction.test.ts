import { expect, it, vi } from 'vitest';
import { api } from './api';
import { extraction } from './extraction.svelte';

vi.mock('#lib/settings.svelte.ts', () => ({ settings: { gameDir: '' } }));

it('keeps a manually selected installation when an earlier lookup finishes late', async () => {
	const picked = { root: '/selected', version: '2', buildId: '2' };
	const lookup = vi.spyOn(api, 'detectGame').mockResolvedValue(null);
	const pending = extraction.detect();
	extraction.choose(picked);
	await pending;
	expect(extraction.game).toEqual(picked);
	expect(await extraction.detect()).toEqual(picked);
	expect(lookup).toHaveBeenCalledTimes(1);
});
