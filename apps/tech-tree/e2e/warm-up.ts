// Loads the app once before the journeys: Vite's first page load bundles dependencies and may
// reload the page, which must not happen in the middle of a test.
import { chromium, type FullConfig } from '@playwright/test';
import { PlanPage } from './plan-page.ts';
import { Scenario } from './scenario/scenario.ts';

export default async function warmUp(config: FullConfig) {
	const browser = await chromium.launch();
	try {
		const page = await browser.newPage({ baseURL: config.projects[0].use.baseURL });
		await new Scenario().backend.install(page);
		await new PlanPage(page).open();
		await page.waitForLoadState('networkidle');
	} finally {
		await browser.close();
	}
}
