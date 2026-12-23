// `test` with the synthetic scenario behind the page, and `shot` for screenshots to look at.
import { join } from 'node:path';
import { test as base, expect, type Page } from '@playwright/test';
import { Scenario } from '../scenario/scenario.ts';

export const test = base.extend<{ scenario: Scenario; shot: (name: string) => Promise<void> }>({
	scenario: async ({ page, baseURL }, use) => {
		const problems: string[] = [];
		page.on('pageerror', (e) => problems.push(`Uncaught: ${e.message}`));
		page.on('console', (m) => {
			if (m.type() === 'error') problems.push(`Console: ${m.text()}`);
		});
		// The app is offline software: nothing may leave the dev server.
		await page.route(
			(url) => url.protocol.startsWith('http') && url.origin !== new URL(baseURL!).origin,
			(route) => {
				problems.push(`Request to ${route.request().url()}`);
				return route.abort();
			}
		);
		const scenario = new Scenario();
		await scenario.backend.install(page);
		await use(scenario);
		expect(scenario.backend.unhandled, 'commands without a scripted answer').toEqual([]);
		expect(problems, 'errors in the page').toEqual([]);
	},
	shot: async ({ page }, use, testInfo) => {
		await use(async (name) => {
			const { outputDir, name: size } = testInfo.project;
			const path = join(outputDir, 'journeys', size, `${name}.png`);
			await page.screenshot({ path, animations: 'disabled' });
			await testInfo.attach(name, { path, contentType: 'image/png' });
		});
	}
});

/** Nothing in `selector` sticks out of the window or is cut off sideways. */
export async function expectFits(page: Page, selector: string) {
	const overflow = await page.locator(selector).evaluateAll((elements) =>
		elements.flatMap((el) => {
			const box = el.getBoundingClientRect();
			const inside =
				box.left >= 0 && box.top >= 0 && box.right <= innerWidth && box.bottom <= innerHeight;
			return inside && el.scrollWidth <= el.clientWidth + 1
				? []
				: [`${el.getAttribute('aria-label') ?? el.tagName}: ${JSON.stringify(box)}`];
		})
	);
	expect(overflow).toEqual([]);
}

export { expect };
