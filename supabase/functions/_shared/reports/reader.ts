// Reads a company's report components through their adapters and keeps the last good figures. A
// read that is still fresh is answered from what is kept, so opening the dashboard twice in a row
// never calls a source twice and a source's rate limit is never spent on a reload. A failed read
// keeps the last good figures and records why; while that failure is recent it is answered from
// what is kept too, so a source that asked us to slow down is left alone. Components are read one
// at a time, so two never refresh the same sign-in at once. The database side (the store) is
// handed in, so all of this is unit-tested without a database or the network.
import { cleanSourceRef, isReportProvider, isVizType } from "./config.ts";
import { ReportError, isReportErrorCode, reportErrorCode } from "./errors.ts";
import type { ReportAdapterRegistry, ReportData, ReportErrorCode, ReportResult } from "./types.ts";

export const FRESH_MS = 15 * 60_000;
export const RETRY_AFTER_MS = 2 * 60_000;
// Refresh pressed again within this long is answered from what was just read, so nobody leaning
// on the button spends a source's rate limit.
export const REFRESH_FLOOR_MS = 30_000;

export interface ComponentSpec { id: string; connection_id: string; provider: string; viz_type: string; source_ref: unknown }
export interface KeptRead { payload: ReportData | null; fetched_at: string | null; error_code: string | null; error_at: string | null }
export interface ReportStore {
  load(componentIds: string[]): Promise<Map<string, KeptRead>>;
  saveSuccess(componentId: string, data: ReportData, at: Date): Promise<void>;
  saveFailure(componentId: string, code: ReportErrorCode, at: Date): Promise<void>;
}
export interface ConnectionState { id: string; provider: string; status: string }

export interface ReadInput {
  specs: ComponentSpec[];
  connections: Map<string, ConnectionState>;
  adapters: ReportAdapterRegistry;
  store: ReportStore;
  now: () => Date;
  timeZone: string;
  // True when the person pressed Refresh: fresh figures are read again, a recent failure retried.
  refresh: boolean;
  // Wall time to spend calling sources; components past it are answered from what is kept.
  budgetMs: number;
  onStoreError?: (componentId: string) => void;
}

const within = (stamp: string | null, ms: number, now: Date) => stamp !== null && now.getTime() - Date.parse(stamp) < ms;

// One component read live, with no cache: the builder's preview and the reader's own read.
export async function readLive(spec: Omit<ComponentSpec, "id">, connection: ConnectionState | undefined, adapters: ReportAdapterRegistry, now: Date, timeZone: string): Promise<ReportData> {
  if (!isReportProvider(spec.provider) || !isVizType(spec.viz_type)) throw new ReportError("bad_config");
  const ref = cleanSourceRef(spec.provider, spec.viz_type, spec.source_ref);
  if (!ref) throw new ReportError("bad_config");
  if (!connection || connection.provider !== spec.provider) throw new ReportError("bad_config");
  if (connection.status !== "connected") throw new ReportError("not_connected");
  const adapter = adapters[spec.provider];
  if (!adapter) throw new ReportError("not_set_up");
  return adapter.read(ref, spec.viz_type, { connection: { id: connection.id }, now, timeZone });
}

export async function readComponents(input: ReadInput): Promise<ReportResult[]> {
  const started = input.now().getTime();
  const kept = await input.store.load(input.specs.map((s) => s.id));
  const results: ReportResult[] = [];
  for (const spec of input.specs) {
    const now = input.now();
    const had = kept.get(spec.id) ?? { payload: null, fetched_at: null, error_code: null, error_at: null };
    const lastError = isReportErrorCode(had.error_code) ? had.error_code : null;
    // The newest thing known about the component: a failure counts only when it came after the figures.
    const failedSince = lastError !== null && had.error_at !== null && (had.fetched_at === null || had.error_at > had.fetched_at);
    const answerKept = (error: ReportErrorCode | null): ReportResult => ({ component_id: spec.id, data: had.payload, fetched_at: had.fetched_at, error });

    if (input.refresh && !failedSince && within(had.fetched_at, REFRESH_FLOOR_MS, now)) {
      results.push(answerKept(null));
      continue;
    }
    if (!input.refresh) {
      if (failedSince && within(had.error_at, RETRY_AFTER_MS, now)) {
        results.push(answerKept(lastError));
        continue;
      }
      if (!failedSince && within(had.fetched_at, FRESH_MS, now)) {
        results.push(answerKept(null));
        continue;
      }
    }
    if (now.getTime() - started > input.budgetMs) {
      results.push(answerKept(failedSince ? lastError : null));
      continue;
    }
    try {
      const data = await readLive(spec, input.connections.get(spec.connection_id), input.adapters, now, input.timeZone);
      await input.store.saveSuccess(spec.id, data, now).catch(() => input.onStoreError?.(spec.id));
      results.push({ component_id: spec.id, data, fetched_at: now.toISOString(), error: null });
    } catch (err) {
      const code = reportErrorCode(err);
      await input.store.saveFailure(spec.id, code, now).catch(() => input.onStoreError?.(spec.id));
      results.push(answerKept(code));
    }
  }
  return results;
}
