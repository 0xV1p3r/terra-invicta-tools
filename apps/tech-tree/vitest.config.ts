import { svelte } from '@sveltejs/vite-plugin-svelte';
import { defineConfig } from 'vitest/config';

export default defineConfig({
	// Compiles runes in `.svelte.ts` modules, so stores can be tested directly.
	plugins: [svelte({ configFile: false })],
	test: { environment: 'node', include: ['src/**/*.test.ts'] }
});
