import assert from 'node:assert';
import { describe, it, mock } from 'node:test';
import { createExportedNotifier, type ExportedPayload } from './exportedNotifier.js';

function setup() {
	const calls: string[] = [];
	const emitted: ExportedPayload[] = [];
	let hash = 'h1';
	const schedule = createExportedNotifier(
		{
			exportAll: async () => {
				calls.push('exportAll');
			},
			updateMeta: async () => {
				calls.push('updateMeta');
			},
			getExportMeta: async () => ({ hash, ts: '2026-12-02 10:00:00' }),
			emit: payload => emitted.push(payload),
			schemaDir: '/app/schema-sync',
			logger: console,
		},
		1000
	);
	return { schedule, calls, emitted, setHash: (h: string) => (hash = h) };
}

const flush = () => new Promise(resolve => setImmediate(resolve));

describe('createExportedNotifier', () => {
	it('exports everything once after a series of changes, then emits the new hash', async () => {
		mock.timers.enable({ apis: ['setTimeout'] });
		try {
			const { schedule, calls, emitted } = setup();
			schedule();
			mock.timers.tick(600);
			schedule();
			mock.timers.tick(600);
			assert.deepStrictEqual(calls, []);

			mock.timers.tick(400);
			await flush();
			assert.deepStrictEqual(calls, ['exportAll', 'updateMeta']);
			assert.deepStrictEqual(emitted, [{ hash: 'h1', ts: '2026-12-02 10:00:00', schemaDir: '/app/schema-sync' }]);
		} finally {
			mock.timers.reset();
		}
	});

	it('runs again when a change comes in during an export', async () => {
		mock.timers.enable({ apis: ['setTimeout'] });
		try {
			let release!: () => void;
			const emitted: ExportedPayload[] = [];
			let exports = 0;
			const schedule = createExportedNotifier(
				{
					exportAll: () => {
						exports++;
						return exports === 1 ? new Promise<void>(resolve => (release = resolve)) : Promise.resolve();
					},
					updateMeta: async () => {},
					getExportMeta: async () => ({ hash: `h${exports}`, ts: 'ts' }),
					emit: payload => emitted.push(payload),
					schemaDir: '/app/schema-sync',
					logger: console,
				},
				1000
			);

			schedule();
			mock.timers.tick(1000);
			// A change while the first export runs
			schedule();
			mock.timers.tick(1000);
			release();
			await flush();
			assert.deepStrictEqual(
				emitted.map(e => e.hash),
				['h1']
			);

			mock.timers.tick(1000);
			await flush();
			assert.strictEqual(exports, 2);
			assert.deepStrictEqual(
				emitted.map(e => e.hash),
				['h1', 'h2']
			);
		} finally {
			mock.timers.reset();
		}
	});

	it('logs a failed export instead of emitting', async () => {
		mock.timers.enable({ apis: ['setTimeout'] });
		try {
			const errors: unknown[] = [];
			const emitted: ExportedPayload[] = [];
			const schedule = createExportedNotifier(
				{
					exportAll: async () => {
						throw new Error('db down');
					},
					updateMeta: async () => {},
					getExportMeta: async () => ({ hash: 'h', ts: 'ts' }),
					emit: payload => emitted.push(payload),
					schemaDir: '/app/schema-sync',
					logger: { error: e => errors.push(e) },
				},
				1000
			);
			schedule();
			mock.timers.tick(1000);
			await flush();
			assert.strictEqual(emitted.length, 0);
			assert.strictEqual((errors[0] as Error).message, 'db down');
		} finally {
			mock.timers.reset();
		}
	});
});
