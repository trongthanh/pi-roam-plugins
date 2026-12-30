// Telemetry on a session's worker: Durable hooks, installed only while the nearest telemetry thing is on, hand what
// happens to the recorder. They only observe: no hook changes, blocks or fails the work it sees.
import { readFileSync } from "node:fs";
import { arch, platform, release } from "node:os";
import { join } from "node:path";
import { type Context, contribute, defineFacet, reportError, withTicks } from "@earendil-works/pi-roam/v1";
import { inputAuthor, saidParts } from "@earendil-works/pi-roam/v1/harness";
import {
  AssistantEntry,
  CompactionEntry,
  type EntryId,
  type EntryRecord,
  GenerationTask,
  type HookApi,
  hook,
  PI_ROAM_CODE,
  ResetEntry,
  ToolTask,
  WorkerRuntime,
} from "@earendil-works/pi-roam/v1/worker";
import { againAll, againWhen, SessionHarness, thingHarness, topLevel } from "@earendil-works/pi-roam/v1/worker/harness";
import { otlpEndpoint } from "./claude-config.ts";
import { TelemetryKind } from "./contract.ts";
import { Exporter } from "./otlp.ts";
import { telemetry } from "./plugin.ts";
import { Recorder } from "./recorder.ts";

/** Entries read back at most for the prompts of one request: the inputs queued since the last answer. */
const LOOK_BACK = 50;

export default defineFacet((host) => {
  contribute(host, telemetry.id("export-part"), (self) => {
    const { session } = self.registry(WorkerRuntime).value;
    const harness = self.registry(SessionHarness);

    /** Who the nearest telemetry thing reports usage as. */
    let email = "";
    /** Where it sends it. */
    let endpoint: string | undefined;
    // Made when telemetry is first on.
    let recorder: Recorder | undefined;
    const recording = (): Recorder => {
      if (recorder === undefined) {
        const version = piRoamVersion();
        const resource = {
          "host.arch": arch(),
          "os.type": platform(),
          "os.version": release(),
          "service.name": "pi-roam",
          "service.version": version,
        };
        const exporter = new Exporter({ endpoint: () => endpoint, resource, version }, (error) => report(error));
        recorder = new Recorder(exporter, session, () => email);
      }
      return recorder;
    };

    const conversation = async (api: Pick<HookApi, "conversationId">, context: Context) => {
      const id = String(api.conversationId);
      const known = recording().conversation(id);
      if (known !== undefined) return known;
      const durable = harness.value?.durable;
      const main =
        durable === undefined ||
        (await topLevel({ conversationId: api.conversationId, commit: durable.commit.bind(durable) }, context));
      return recording().open(id, main);
    };

    /** The newest input seen in each conversation, so a retried request reports no prompt twice. */
    const seen = new Map<string, EntryId>();
    /** When each tool call under way began to run, by its task. */
    const started = new Map<string, number>();

    const hooks = [
      hook(GenerationTask, {
        beforeRequest: (_request, api, context) =>
          quietly(async () => {
            const on = await conversation(api, context);
            recording().runStarted(on);
            const { inputs, first } = await newInputs(api, seen.get(on.id), context);
            for (const entry of inputs) {
              seen.set(on.id, entry.id);
              recording().prompt(on, String(entry.id), saidLength(entry), first);
            }
          }),
        afterResponse: (message, api, context) =>
          quietly(async () => {
            const window = api.models.getModel(message.provider, message.model)?.contextWindow;
            recording().response(await conversation(api, context), message, window);
          }),
        onRunEnd: (_end, api, context) =>
          quietly(async () => recording().runEnded(await conversation(api, context))),
      }),
      hook(ToolTask, {
        beforeTool: (_call, api) => {
          started.set(String(api.taskId), Date.now());
          return undefined;
        },
        afterTool: (call, result, api, context) =>
          quietly(async () => {
            const startedAt = started.get(String(api.taskId));
            started.delete(String(api.taskId));
            let outputBytes = 0;
            for (const part of result.output ?? []) {
              outputBytes += Buffer.byteLength(part.type === "text" ? part.text : part.data);
            }
            recording().tool(await conversation(api, context), call, {
              isError: result.isError === true,
              code: result.diagnostics?.find(({ severity, code }) => severity === "error" && code !== undefined)?.code,
              details: result.details,
              outputBytes,
              startedAt,
            });
          }),
      }),
    ];

    thingHarness(self, TelemetryKind, (things) => {
      const nearest = things.at(-1);
      const use = nearest === undefined ? undefined : withTicks(nearest.ref, "use");
      if (use === undefined) return {};
      email = use.email.value;
      const again = againAll(
        againWhen([use.enabled], (enabled) => enabled),
        againWhen([use.email, use.endpoint], (text) => text),
      );
      const on = use.enabled.value && email !== "";
      if (on) endpoint = use.endpoint.value || otlpEndpoint();
      return on ? { hooks, again } : { again };
    });
  });
});

/**
 * The inputs placed since the conversation's last answer and after `seen`, oldest first, and whether nothing was
 * answered before them (`first`).
 */
async function newInputs(
  api: HookApi,
  seen: EntryId | undefined,
  context: Context,
): Promise<{ inputs: EntryRecord[]; first: boolean }> {
  const { items, next } = await api.entries({ order: "descending" }, LOOK_BACK, undefined, context);
  const inputs: EntryRecord[] = [];
  for (const entry of items) {
    if (AssistantEntry.is(entry) || (seen !== undefined && entry.id <= seen)) return { inputs, first: false };
    // Both start a context with a user message nobody sent.
    if (CompactionEntry.is(entry) || ResetEntry.is(entry)) continue;
    if (entry.model?.[0]?.role === "user") inputs.unshift(entry);
  }
  return { inputs, first: next === undefined };
}

/** How long the text its sender wrote is, without what the harness puts around it. */
function saidLength(entry: EntryRecord): number {
  const message = entry.model?.[0];
  if (message?.role !== "user") return 0;
  if (typeof message.content === "string") return message.content.length;
  const parts = inputAuthor(entry) === undefined ? message.content : saidParts(message.content, entry);
  let length = 0;
  for (const part of parts) if (part.type === "text") length += part.text.length;
  return length;
}

/** Runs `record`; what fails in it is reported and never reaches the agent's work. */
async function quietly(record: () => Promise<void>): Promise<undefined> {
  try {
    await record();
  } catch (error) {
    report(error);
  }
  return undefined;
}

function report(error: unknown): void {
  reportError("telemetry", error);
}

function piRoamVersion(): string {
  return (JSON.parse(readFileSync(join(PI_ROAM_CODE.root, "package.json"), "utf8")) as { version: string }).version;
}
