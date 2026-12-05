import { describe, expect, it, vi } from 'vitest';
import { DataChanges } from './data-changes';

describe('DataChanges', () => {
	it('resets every store, then moves the revision on', () => {
		const order: string[] = [];
		const changes = new DataChanges((revision) => order.push(`revision ${revision}`));
		changes.onChanged(() => order.push('app'));
		changes.onChanged(() => order.push('wiki'));
		changes.notify();
		expect(order).toEqual(['app', 'wiki', 'revision 1']);
		expect(changes.revision).toBe(1);
	});

	it('stops resetting a store once it unsubscribes', () => {
		const changes = new DataChanges();
		const reset = vi.fn();
		const stop = changes.onChanged(reset);
		changes.notify();
		stop();
		changes.notify();
		expect(reset).toHaveBeenCalledTimes(1);
		expect(changes.revision).toBe(2);
	});

	it('reloads after the switch, then resets', async () => {
		const order: string[] = [];
		const changes = new DataChanges();
		changes.onChanged(() => order.push('reset'));
		await changes.switchData(
			async () => order.push('switch'),
			async () => order.push('reload')
		);
		expect(order).toEqual(['switch', 'reload', 'reset']);
		expect(changes.revision).toBe(1);
	});

	it('resets even when the reload fails, and passes the error on', async () => {
		const changes = new DataChanges();
		const reset = vi.fn();
		changes.onChanged(reset);
		await expect(
			changes.switchData(
				async () => true,
				async () => {
					throw new Error('no meta');
				}
			)
		).rejects.toThrow('no meta');
		expect(reset).toHaveBeenCalledTimes(1);
	});

	it('changes nothing when the switch does not happen or fails', async () => {
		const changes = new DataChanges();
		const reset = vi.fn();
		const reload = vi.fn(async () => {});
		changes.onChanged(reset);
		await changes.switchData(async () => false, reload);
		await expect(
			changes.switchData(async () => {
				throw new Error('refused');
			}, reload)
		).rejects.toThrow('refused');
		expect(reload).not.toHaveBeenCalled();
		expect(reset).not.toHaveBeenCalled();
		expect(changes.revision).toBe(0);
	});
});
