/** Action emitted once all files are exported after changes, so other extensions can use them, e.g. commit them */
export const EXPORTED_EVENT = 'schema-sync.exported';

export type ExportedPayload = {
	/** Hash and timestamp written to hash.txt */
	hash: string;
	ts: string;
	/** Absolute path of the schema-sync folder, holding hash.txt and the data folder */
	schemaDir: string;
};

export interface ExportedNotifierDeps {
	/** Export every exporter, so the files match the database also for changes this instance didn't export */
	exportAll: () => Promise<void>;
	/** Update hash.txt (and the database, depending on the mode) for the exported files */
	updateMeta: () => Promise<void>;
	getExportMeta: () => Promise<{ hash: string; ts: string } | null>;
	emit: (payload: ExportedPayload) => void;
	schemaDir: string;
	logger: { error: (...args: any[]) => void };
}

/**
 * Debounces changes: once nothing has changed for `delayMs`, exports everything and emits EXPORTED_EVENT.
 * A change while that runs schedules another round.
 */
export function createExportedNotifier(deps: ExportedNotifierDeps, delayMs: number) {
	let timer: ReturnType<typeof setTimeout> | undefined;
	let running = false;
	let again = false;

	async function run() {
		if (running) {
			again = true;
			return;
		}
		running = true;
		try {
			await deps.exportAll();
			await deps.updateMeta();
			const meta = await deps.getExportMeta();
			if (meta) deps.emit({ ...meta, schemaDir: deps.schemaDir });
		} catch (e) {
			deps.logger.error(e);
		} finally {
			running = false;
			if (again) {
				again = false;
				schedule();
			}
		}
	}

	function schedule() {
		clearTimeout(timer);
		timer = setTimeout(run, delayMs);
	}

	return schedule;
}
