// Stands in for the Rust backend at Tauri's IPC boundary. The page runs the app's real command
// wrappers (`tauriApi`), and every `invoke` is answered here, in the test's process: state
// survives page reloads as files on disk would, and each test starts with its own.
import type { Page } from '@playwright/test';
import type { CommandName, Commands, Handlers } from './commands.ts';

type Args<C extends CommandName> = Commands[C]['args'];
type Reply = { value: unknown } | { error: string };

interface Hold {
	command: CommandName;
	matches: (args: never) => boolean;
	arrived: () => void;
	released: Promise<void>;
}

export class Backend {
	/** Commands no handler answers: a journey left the scripted scenario. */
	readonly unhandled: string[] = [];
	private readonly calls: { command: string; args: unknown }[] = [];
	private readonly failures = new Map<string, string[]>();
	private readonly holds: Hold[] = [];
	/** Calls in progress, by command. */
	private readonly pending = new Map<string, number>();

	constructor(private readonly handlers: Handlers) {}

	/** Arguments of every call of `command` so far. */
	callsOf<C extends CommandName>(command: C): Args<C>[] {
		return this.calls.filter((c) => c.command === command).map((c) => c.args as Args<C>);
	}

	/** Every call of `command` so far has been answered. */
	settled(command: CommandName): boolean {
		return !this.pending.get(command);
	}

	/** Reject the next call of `command` with `error`, as a failing Rust command does. */
	failNext(command: CommandName, error: string) {
		this.failures.set(command, [...(this.failures.get(command) ?? []), error]);
	}

	/**
	 * Keep the next call of `command` that `matches` waiting: `arrived` resolves once the page
	 * has made it, `release` answers it.
	 */
	hold<C extends CommandName>(command: C, matches: (args: Args<C>) => boolean = () => true) {
		const arrived = Promise.withResolvers<void>();
		const released = Promise.withResolvers<void>();
		this.holds.push({
			command,
			matches,
			arrived: arrived.resolve,
			released: released.promise
		});
		return { arrived: arrived.promise, release: () => released.resolve() };
	}

	/** Answer the commands of `page`. Call before the first navigation. */
	async install(page: Page) {
		await page.exposeFunction('__e2eInvoke', (command: string, args: unknown) =>
			this.track(command, () => this.answer(command, args))
		);
		await page.addInitScript(() => {
			type Bridge = typeof globalThis & {
				__e2eInvoke(command: string, args: unknown): Promise<Reply>;
			};
			const callbacks = new Map<number, (message: unknown) => void>();
			let nextCallback = 1;
			Object.assign(globalThis, {
				isTauri: true,
				__TAURI_INTERNALS__: {
					invoke: async (command: string, args: unknown = {}) => {
						// Through JSON, as real IPC: drops `undefined`, serializes channels.
						const plain: unknown = JSON.parse(JSON.stringify(args));
						const reply = await (globalThis as Bridge).__e2eInvoke(command, plain);
						// Rust commands reject with a plain string.
						if ('error' in reply) throw reply.error;
						return reply.value;
					},
					transformCallback: (callback: (message: unknown) => void) => {
						callbacks.set(nextCallback, callback);
						return nextCallback++;
					},
					unregisterCallback: (id: number) => callbacks.delete(id),
					// No game artwork: every asset is an empty image.
					convertFileSrc: () =>
						'data:image/svg+xml,%3Csvg xmlns="http://www.w3.org/2000/svg" width="1" height="1"/%3E'
				}
			});
		});
	}

	private async track(command: string, answer: () => Promise<Reply>): Promise<Reply> {
		const count = (by: number) => this.pending.set(command, (this.pending.get(command) ?? 0) + by);
		count(1);
		try {
			return await answer();
		} finally {
			count(-1);
		}
	}

	private async answer(command: string, args: unknown): Promise<Reply> {
		this.calls.push({ command, args });
		const held = this.holds.findIndex((h) => h.command === command && h.matches(args as never));
		if (held >= 0) {
			const [hold] = this.holds.splice(held, 1);
			hold.arrived();
			await hold.released;
		}
		const failure = this.failures.get(command)?.shift();
		if (failure !== undefined) return { error: failure };
		const handler = this.handlers[command as CommandName] as
			((args: unknown) => unknown) | undefined;
		if (!handler) {
			this.unhandled.push(command);
			return { error: `No scripted answer for the command ${command}` };
		}
		try {
			return { value: handler(args) ?? null };
		} catch (e) {
			// Rejections are thrown as strings; anything else is a bug in the scenario.
			if (typeof e === 'string') return { error: e };
			this.unhandled.push(`${command}: ${e instanceof Error ? e.message : String(e)}`);
			return { error: String(e) };
		}
	}
}
