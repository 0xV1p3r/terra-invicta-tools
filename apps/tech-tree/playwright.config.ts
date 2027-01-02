import { defineConfig } from '@playwright/test';

const baseURL = 'http://localhost:1430';

/** The browser journeys (`pnpm test:e2e`): the real frontend on a synthetic backend. */
export default defineConfig({
	testDir: 'e2e',
	outputDir: 'test-results',
	globalSetup: './e2e/warm-up.ts',
	fullyParallel: true,
	forbidOnly: !!process.env.CI,
	workers: 2,
	reporter: [['list'], ['html', { open: 'never' }]],
	use: {
		baseURL,
		actionTimeout: 10_000,
		locale: 'en-US',
		timezoneId: 'UTC',
		contextOptions: { reducedMotion: 'reduce' },
		trace: 'retain-on-failure',
		screenshot: 'only-on-failure'
	},
	// The app window's smallest and default sizes (src-tauri/tauri.conf.json).
	projects: [
		{ name: 'compact', use: { viewport: { width: 1100, height: 720 } } },
		{ name: 'wide', use: { viewport: { width: 1720, height: 1000 } } }
	],
	webServer: {
		command: 'pnpm exec vite dev --config e2e/dev-server.ts',
		url: baseURL,
		reuseExistingServer: false
	}
});
