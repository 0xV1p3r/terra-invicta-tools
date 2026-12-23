// The equipment page as a player uses it: the tables, the pins, the comparison and planning.
import { expect, type Locator, type Page } from '@playwright/test';

export class EquipmentPage {
	readonly main: Locator;
	readonly pins: Locator;
	readonly comparison: Locator;
	/** The dialog that plans research for an item. */
	readonly dialog: Locator;
	readonly search: Locator;

	constructor(readonly page: Page) {
		this.main = page.getByRole('main');
		this.pins = page.getByRole('region', { name: 'Pinned to compare' });
		this.comparison = page.getByRole('table', { name: 'Comparison' });
		this.dialog = page.getByRole('dialog');
		this.search = page.getByRole('searchbox');
	}

	/** Open the app on the equipment page, for the campaign `name` if given. */
	async open(campaign?: string) {
		await this.page.goto('/');
		await this.show();
		if (campaign) await this.choose(campaign);
	}

	async show() {
		await this.page.getByRole('radio', { name: 'Equipment', exact: true }).click();
	}

	/** The selector of the campaign that distances are shown for. */
	get campaign() {
		return this.page.getByRole('combobox', { name: /^Research distances for: / });
	}

	/** Show distances for a campaign, or `Without a campaign`. */
	async choose(name: string) {
		await this.campaign.click();
		await this.page.getByRole('option', { name }).click();
		await expect(this.campaign).toHaveAccessibleName(`Research distances for: ${name}`);
	}

	table(category = 'Drives') {
		return this.page.getByRole('table', { name: category, exact: true });
	}

	/** The row of `item` in the table on show. */
	row(item: string) {
		return this.main.getByRole('row').filter({ has: this.pinBox(item) });
	}

	/** Names in the table, top to bottom. */
	get names() {
		return this.main.locator('tbody [data-cell="wiki"]');
	}

	pinBox(item: string) {
		return this.page.getByRole('checkbox', { name: `Pin ${item} to compare` });
	}

	async pin(...items: string[]) {
		for (const item of items) await this.pinBox(item).click();
	}

	async compare() {
		await this.pins.getByRole('button', { name: /^Compare/ }).click();
		await expect(this.comparison).toBeVisible();
	}

	/** Cells of the comparison's row `label`, one per pinned item. Units and notes follow the label. */
	compared(label: string) {
		return this.comparison
			.getByRole('row')
			.filter({ has: this.page.getByRole('rowheader', { name: new RegExp(`^${label}`) }) })
			.getByRole('cell');
	}

	/** Open the preview of planning research for `item`. */
	async plan(item: string) {
		await this.main.getByRole('button', { name: `Plan research for ${item}` }).click();
		await expect(this.dialog).toBeVisible();
	}

	/** An option of a route to choose, by the start of its label. */
	route(label: string) {
		return this.dialog.getByRole('radio', { name: new RegExp(`^${label}`) });
	}

	/** A figure of "On top of the current plan". */
	async expectChange(techs: string, projects: string, steps: string) {
		const values = this.dialog
			.getByRole('region', { name: 'What it adds to the plan' })
			.getByRole('definition');
		await expect(values).toHaveText([`${techs} RP`, `${projects} RP`, steps]);
	}

	/** Choose an option of the filter `facet`, and close its menu. */
	async filter(facet: string, option: string) {
		await this.main.getByRole('button', { name: new RegExp(`^${facet}: `) }).click();
		await this.page.getByRole('menuitemcheckbox', { name: option }).click();
		await this.page.keyboard.press('Escape');
		await expect(this.page.getByRole('menu')).toBeHidden();
	}
}
