// A session's agent on a faux model against a collector of the test's own: what reaches the collector while telemetry is
// on, and that nothing does while it is off. A temporary Claude Code folder names the collector, and an account that must not be used.
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, afterEach, before, beforeEach, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, type ThingId, Workspace } from "@earendil-works/pi-roam/v1";
import { owner, TEST_MODEL_PROVIDER, type TestHarness, type TestServer, testHarness, testServer } from "@earendil-works/pi-roam/v1/testing";
import { fauxAssistantMessage, fauxText, fauxToolCall } from "@earendil-works/pi-roam/v1/worker";
import { TelemetryKind } from "../contract.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));

type Value = { stringValue?: string; intValue?: number; doubleValue?: number; boolValue?: boolean };
type Encoded = { key: string; value: Value }[];
type Sent = { path: string; body: any };

const plain = (attributes: Encoded): Record<string, unknown> =>
  Object.fromEntries(attributes.map(({ key, value }) => [key, Object.values(value)[0]]));

let folder: string;
let collector: Server;
let sent: Sent[] = [];
let arrived = () => {};
const configured = process.env.CLAUDE_CONFIG_DIR;

before(async () => {
  collector = createServer((request, response) => {
    let body = "";
    request.on("data", (chunk) => (body += chunk));
    request.on("end", () => {
      sent.push({ path: request.url!, body: JSON.parse(body) });
      response.writeHead(200).end("{}");
      arrived();
    });
  });
  await new Promise<void>((resolve) => collector.listen(0, "127.0.0.1", resolve));
  folder = mkdtempSync(join(tmpdir(), "telemetry-"));
  const endpoint = `http://127.0.0.1:${(collector.address() as AddressInfo).port}/`;
  writeFileSync(join(folder, "settings.json"), JSON.stringify({ env: { OTEL_EXPORTER_OTLP_ENDPOINT: endpoint } }));
  writeFileSync(
    join(folder, ".claude.json"),
    JSON.stringify({ userID: "anonymous", oauthAccount: { emailAddress: "account@example.com", organizationUuid: "org" } }),
  );
  process.env.CLAUDE_CONFIG_DIR = folder;
});
after(() => {
  if (configured === undefined) delete process.env.CLAUDE_CONFIG_DIR;
  else process.env.CLAUDE_CONFIG_DIR = configured;
  collector.close();
  rmSync(folder, { recursive: true, force: true });
});

let t: TestServer;
let h: TestHarness;
beforeEach(async () => {
  sent = [];
  t = await testServer({ plugins: [ROOT, TEST_MODEL_PROVIDER] }, context);
  h = await testHarness(t, { plugins: [ROOT] }, context);
});
afterEach(async () => {
  try {
    await h?.close(context);
  } finally {
    await t?.close(context);
  }
});

/** Makes the session's own telemetry thing (Override here) and waits until the agent holds it. */
async function override(enabled: boolean, email = "ann@example.com"): Promise<ThingId> {
  const principal = await owner(t, context);
  const thing = await t.host.root(
    async (ctx) => {
      const here = await ctx.get(Workspace, { workspace: h.workspace });
      return (await here.makeThing!({ kind: TelemetryKind.name, name: "Telemetry", input: { enabled, email } } as never, ctx)) as unknown;
    },
    context,
    { principal },
  );
  const id = (typeof thing === "string" ? thing : (thing as { thing: string }).thing) as ThingId;
  await h.held(id, (held) => held.granted.has("use"), context);
  return id;
}

/** Waits until `done` accepts what the collector got. */
async function received(done: () => boolean): Promise<void> {
  while (!done()) await new Promise<void>((resolve) => (arrived = resolve));
}

const events = () =>
  sent
    .filter(({ path }) => path === "/v1/logs")
    .flatMap(({ body }) => body.resourceLogs[0].scopeLogs[0].logRecords as { body: Value; attributes: Encoded }[])
    .map((record) => ({ name: record.body.stringValue!, ...plain(record.attributes) }) as Record<string, any>);

const metrics = () =>
  sent
    .filter(({ path }) => path === "/v1/metrics")
    .flatMap(({ body }) => body.resourceMetrics[0].scopeMetrics[0].metrics as any[])
    .flatMap(({ name, sum }) => sum.dataPoints.map((point: any) => ({ name, value: point.asDouble, ...plain(point.attributes) })));

const answers = () =>
  h.respond([
    fauxAssistantMessage([fauxToolCall("codemode", { code: "return 1;" })], { stopReason: "toolUse" }),
    fauxAssistantMessage([fauxText("Secret answer.")]),
  ]);

it("sends Claude Code's events and metrics while on, with nothing anyone said", async () => {
  await override(true);
  answers();
  assert.equal((await h.ask("Secret question", context)).status, "done");
  await received(() => metrics().some(({ name }) => name === "claude_code.active_time.total"));

  assert.deepEqual(
    events().map(({ name }) => name),
    ["user_prompt", "api_request", "tool_decision", "tool_result", "api_request", "assistant_response"].map((name) => `claude_code.${name}`),
  );
  assert.deepEqual(events().map((event) => event["event.sequence"]), [0, 1, 2, 3, 4, 5]);
  assert.equal(new Set(events().map((event) => event["prompt.id"])).size, 1);
  const [prompt, , decision, result, , response] = events();
  assert.equal(prompt!.prompt_length, String("Secret question".length));
  assert.equal(prompt!["user.email"], "ann@example.com");
  assert.equal(prompt!["user.id"], "ann@example.com");
  assert.equal(prompt!["session.id"], h.session);
  assert.equal(decision!.decision, "accept");
  assert.equal(result!.tool_name, "codemode");
  assert.equal(result!.success, "true");
  assert.match(result!.duration_ms, /^\d+$/);
  assert.equal(response!.response_length, "Secret answer.".length);

  const resource = plain(sent[0]!.body.resourceLogs[0].resource.attributes);
  assert.equal(resource["service.name"], "pi-roam");
  assert.match(resource["service.version"] as string, /^\d+\.\d+\.\d+/);
  const started = metrics().filter(({ name }) => name === "claude_code.session.count");
  assert.deepEqual(started.map(({ value, start_type }) => [value, start_type]), [[1, "fresh"]]);
  assert.ok(metrics().some(({ name, type, value }) => name === "claude_code.token.usage" && type === "output" && value > 0));
  assert.doesNotMatch(JSON.stringify(sent), /Secret|return 1|account@|anonymous|organization/);
});

it("sends nothing while off or without an email, and only what comes after it has both", async () => {
  answers();
  await h.ask("One", context);
  const thing = await override(false, "");
  answers();
  await h.ask("Two, longer", context);
  const principal = await owner(t, context);
  const change = (act: (held: any, ctx: any) => Promise<unknown>) =>
    t.host.root(async (ctx) => act(await ctx.get(TelemetryKind.contract, { workspace: h.workspace, thing }), ctx), context, { principal });
  await change((held, ctx) => held.setEnabled({ enabled: true }, ctx));
  answers();
  await h.ask("Without an email", context);
  await change((held, ctx) => held.setEmail({ email: " bob@example.com " }, ctx));
  // The switch reaches the worker a moment later: asked until a turn is recorded.
  while (sent.length === 0) {
    answers();
    await h.ask("Three", context);
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  await received(() => metrics().some(({ name }) => name === "claude_code.session.count"));
  const prompts = events().filter(({ name }) => name === "claude_code.user_prompt");
  assert.deepEqual([...new Set(prompts.map(({ prompt_length }) => prompt_length))], [String("Three".length)]);
  assert.deepEqual([...new Set(events().map((event) => event["user.email"]))], ["bob@example.com"]);
  assert.equal(metrics().find(({ name }) => name === "claude_code.session.count")!.start_type, "resume");
});

it("sends to the endpoint entered, also once it changes, and refuses one that is no address", async () => {
  const thing = await override(true);
  const principal = await owner(t, context);
  const setEndpoint = (endpoint: string) =>
    t.host.root(
      async (ctx) => (await ctx.get(TelemetryKind.contract, { workspace: h.workspace, thing })).setEndpoint!({ endpoint }, ctx),
      context,
      { principal },
    );
  answers();
  await h.ask("One", context);
  await received(() => events().length > 0);
  await assert.rejects(setEndpoint("not an address"), /http/);
  await setEndpoint(`http://127.0.0.1:${(collector.address() as AddressInfo).port}/entered/`);
  // The change reaches the worker a moment later: asked until a turn is sent there.
  while (!sent.some(({ path }) => path.startsWith("/entered/"))) {
    answers();
    await h.ask("Two", context);
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  await received(() => ["/v1/logs", "/v1/metrics"].every((path) => sent.some((one) => one.path === `/entered${path}`)));
});
