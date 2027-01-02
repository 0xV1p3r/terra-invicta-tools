// Vite config of the app's dev server for the browser journeys: its own port and dependency
// cache, so it can run next to `pnpm dev`. Not called `vite.config.ts`: svelte-check would take
// this folder for a project of its own.
import { fileURLToPath } from 'node:url';
import { defineConfig, loadConfigFromFile, mergeConfig } from 'vite';

const APP_CONFIG = fileURLToPath(new URL('../vite.config.ts', import.meta.url));

export default defineConfig(async (env) => {
	const app = await loadConfigFromFile(env, APP_CONFIG);
	if (!app) throw new Error(`${APP_CONFIG} not found`);
	return mergeConfig(app.config, {
		cacheDir: 'node_modules/.vite-e2e',
		server: { port: 1430, strictPort: true, hmr: false }
	});
});
