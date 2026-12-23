// The wiki as a player uses it. It is a dialog over the page it was opened on.
import { expect, type Locator, type Page } from '@playwright/test';

export class WikiPage {
	readonly dialog: Locator;
	readonly filter: Locator;
	/** What the page on show says of the active campaign, with the goal controls. */
	readonly goal: Locator;

	constructor(readonly page: Page) {
		this.dialog = page.getByRole('dialog', { name: 'Wiki' });
		this.filter = this.dialog.getByRole('textbox', { name: 'Filter entries' });
		this.goal = this.dialog.getByRole('region', { name: 'Research plan' });
	}

	async open() {
		await this.page.getByRole('button', { name: 'Browse the wiki' }).click();
		await expect(this.dialog).toBeVisible();
	}

	async close() {
		await this.page.keyboard.press('Escape');
		await expect(this.dialog).toBeHidden();
	}

	heading(name: string) {
		return this.dialog.getByRole('heading', { name, exact: true, level: 2 });
	}

	/** The row of `name` in the list of entries. Its accessible name also has its icon and kind. */
	entry(name: string) {
		return this.dialog
			.locator('[id^="wiki-entry-"]')
			.filter({ has: this.page.getByText(name, { exact: true }) });
	}

	/** Find an entry of any kind and open its page. */
	async find(name: string) {
		await this.dialog.getByRole('textbox', { name: 'Search all wiki entities' }).fill(name);
		await this.entry(name).click();
		await expect(this.heading(name)).toBeVisible();
	}

	async showSpoilers(on: boolean) {
		await this.dialog.getByRole('switch', { name: /Show spoilers in wiki/ }).setChecked(on);
	}
}
