// A small OTLP/HTTP JSON exporter, byte-compatible in shape with what Claude Code's OpenTelemetry SDK sends: metrics are
// monotonic delta sums with `asDouble` points, events are log records.

export type Attributes = Readonly<Record<string, string | number | boolean | undefined>>;

export type Metric = { readonly name: string; readonly description: string; readonly unit: string };

export type Target = {
  /** Without a trailing slash, read at each send, as it can change; `undefined`: nowhere to send. */
  readonly endpoint: () => string | undefined;
  readonly resource: Attributes;
  readonly version: string;
};

type Point = { readonly attributes: Attributes; readonly start: number; value: number };
type Batch = { readonly path: string; readonly body: string };

const FLUSH_MS = 5_000;
const RETRY_MS = 60_000;
const SEND_TIMEOUT_MS = 10_000;
/** Batches kept while the collector is unreachable; the oldest go first. */
const MAX_PENDING = 50;
/** What OTLP calls retryable; any other refusal would be refused again. */
const RETRYABLE = new Set([429, 502, 503, 504]);
const DELTA = 1;

export class Exporter {
  readonly #target: Target;
  readonly #report: (error: Error) => void;
  readonly #metrics = new Map<Metric, Map<string, Point>>();
  #logs: object[] = [];
  #pending: Batch[] = [];
  #timer: ReturnType<typeof setTimeout> | undefined;
  #sending: Promise<void> | undefined;
  /** Reported once until a send succeeds, so an unreachable collector doesn't fill the log. */
  #failing = false;

  constructor(target: Target, report: (error: Error) => void) {
    this.#target = target;
    this.#report = report;
  }

  count(metric: Metric, value: number, attributes: Attributes): void {
    if (!(value > 0)) return;
    let points = this.#metrics.get(metric);
    if (points === undefined) this.#metrics.set(metric, (points = new Map()));
    const key = JSON.stringify(attributes);
    const point = points.get(key);
    if (point === undefined) points.set(key, { attributes, start: Date.now(), value });
    else point.value += value;
    this.#schedule();
  }

  log(body: string, attributes: Attributes, at: number): void {
    this.#logs.push({
      timeUnixNano: nanos(at),
      observedTimeUnixNano: nanos(at),
      body: { stringValue: body },
      attributes: encode(attributes),
      droppedAttributesCount: 0,
    });
    this.#schedule();
  }

  /** Sends what is recorded; never rejects. */
  async flush(): Promise<void> {
    clearTimeout(this.#timer);
    this.#timer = undefined;
    // One at a time, so batches keep their order and none is sent twice.
    while (this.#sending !== undefined) await this.#sending;
    this.#collect();
    if (this.#pending.length === 0) return;
    this.#sending = this.#send();
    await this.#sending;
    this.#sending = undefined;
    if (this.#pending.length > 0) this.#schedule(RETRY_MS);
  }

  #schedule(delay = FLUSH_MS): void {
    if (this.#timer !== undefined) return;
    this.#timer = setTimeout(() => void this.flush(), delay);
    this.#timer.unref();
  }

  #collect(): void {
    const { resource, version } = this.#target;
    const attributes = encode(resource);
    if (this.#logs.length > 0) {
      const scope = { name: "com.anthropic.claude_code.events", version };
      const scopeLogs = [{ scope, logRecords: this.#logs }];
      this.#queue("/v1/logs", { resourceLogs: [{ resource: { attributes, droppedAttributesCount: 0 }, scopeLogs }] });
      this.#logs = [];
    }
    if (this.#metrics.size > 0) {
      const scope = { name: "com.anthropic.claude_code", version };
      const now = nanos(Date.now());
      const metrics = [...this.#metrics].map(([metric, points]) => ({
        ...metric,
        sum: {
          aggregationTemporality: DELTA,
          isMonotonic: true,
          dataPoints: [...points.values()].map((point) => ({
            attributes: encode(point.attributes),
            startTimeUnixNano: nanos(point.start),
            timeUnixNano: now,
            asDouble: point.value,
          })),
        },
      }));
      this.#queue("/v1/metrics", {
        resourceMetrics: [{ resource: { attributes, droppedAttributesCount: 0 }, scopeMetrics: [{ scope, metrics }] }],
      });
      this.#metrics.clear();
    }
  }

  #queue(path: string, body: object): void {
    this.#pending.push({ path, body: JSON.stringify(body) });
    if (this.#pending.length > MAX_PENDING) this.#pending.shift();
  }

  async #send(): Promise<void> {
    const endpoint = this.#target.endpoint();
    if (endpoint === undefined) {
      this.#pending = [];
      this.#fail(new Error("no endpoint is entered and Claude Code's settings name no OTEL_EXPORTER_OTLP_ENDPOINT, so nothing is sent"));
      return;
    }
    for (let batch = this.#pending[0]; batch !== undefined; batch = this.#pending[0]) {
      try {
        const response = await fetch(endpoint + batch.path, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: batch.body,
          signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
        });
        await response.body?.cancel();
        if (response.ok) this.#failing = false;
        else {
          this.#fail(new Error(`${endpoint}${batch.path} answered ${response.status}`));
          // Kept for the next flush.
          if (RETRYABLE.has(response.status)) return;
        }
      } catch (error) {
        this.#fail(error instanceof Error ? error : new Error(String(error)));
        return;
      }
      this.#pending.shift();
    }
  }

  #fail(error: Error): void {
    if (!this.#failing) this.#report(error);
    this.#failing = true;
  }
}

function nanos(ms: number): string {
  return `${Math.round(ms)}000000`;
}

function encode(attributes: Attributes): object[] {
  return Object.entries(attributes).flatMap(([key, value]) => (value === undefined ? [] : [{ key, value: encodeValue(value) }]));
}

function encodeValue(value: string | number | boolean): object {
  if (typeof value === "string") return { stringValue: value };
  if (typeof value === "boolean") return { boolValue: value };
  return Number.isInteger(value) ? { intValue: value } : { doubleValue: value };
}
