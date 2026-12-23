// The research plan page as a player uses it.
import { expect, type Locator, type Page } from '@playwright/test';

export class PlanPage {
	readonly panel: Locator;
	readonly dialog: Locator;

	constructor(readonly page: Page) {
		this.panel = page.getByRole('complementary', { name: 'Research plan' });
		this.dialog = page.getByRole('dialog');
	}

	/** Open the app on the plan page. */
	async open() {
		await this.page.goto('/');
		await this.show();
	}

	/** Go to the plan page (the app starts on the tree). */
	async show() {
		await this.page.getByRole('radio', { name: 'Research plan' }).click();
	}

	/** Choose `item` of the campaign menu. */
	async menu(item: string | RegExp) {
		await this.page.getByRole('button', { name: /^Campaign: / }).click();
		await this.page.getByRole('menuitem', { name: item }).click();
	}

	/** Switch to the campaign `name` through the menu. */
	async switchTo(name: string) {
		await this.page.getByRole('button', { name: /^Campaign: / }).click();
		await this.page.getByRole('menuitemradio', { name }).click();
	}

	/** Find research by name and select it, which opens its details. */
	async select(name: string) {
		await this.page.getByRole('button', { name: 'Search entities' }).click();
		await this.page.getByRole('combobox', { name: 'Search entities' }).fill(name);
		await this.page.getByRole('option', { name }).click();
		await expect(this.page.getByRole('heading', { name, exact: true })).toBeVisible();
	}

	async addGoal(name: string) {
		await this.select(name);
		await this.page.getByRole('button', { name: 'Add goal' }).click();
		await expect(this.goals.filter({ hasText: name })).toBeVisible();
	}

	/** Research status in the details panel. */
	get status() {
		return this.page.getByRole('region', { name: 'Campaign plan' });
	}

	/** What the tree says of the selected research (its screen reader text). */
	get treeSummary() {
		return this.page.locator('main p[aria-live="polite"]').first();
	}

	/** Rows of the goal list, in order. */
	get goals() {
		return this.panel
			.getByRole('listitem')
			.filter({ has: this.page.getByRole('button', { name: 'Remove goal' }) });
	}

	/** Rows of "Research next". */
	get next() {
		return this.panel
			.getByRole('listitem')
			.filter({ has: this.page.getByRole('button', { name: 'Mark researched' }) });
	}

	/** The choice selector of the research `node`. */
	choice(node: string) {
		return this.panel.getByRole('combobox', { name: `Requirement of ${node}:` });
	}

	async choose(node: string, option: string) {
		await this.choice(node).click();
		await this.page.getByRole('option', { name: option }).click();
	}

	async expectTotals(techs: string, projects: string) {
		await expect(this.panel.getByText(/^\s*Techs [\d.]+[kM]?\s*$/)).toHaveText(`Techs ${techs}`);
		await expect(this.panel.getByText(/^\s*Projects [\d.]+[kM]?\s*$/)).toHaveText(
			`Projects ${projects}`
		);
	}
}
