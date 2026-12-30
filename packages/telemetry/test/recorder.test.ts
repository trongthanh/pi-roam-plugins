// The parts of the mapping that need no session: the email, line counts, git detection, errors, and a collector that is
// down for a while.
import assert from "node:assert/strict";
import { afterEach, beforeEach, it, mock } from "node:test";
import type { AssistantMessage } from "@earendil-works/pi-roam/v1/worker";
import { type Attributes, Exporter } from "../otlp.ts";
import { endpointOf } from "../contract.ts";
import { linesChanged, Recorder } from "../recorder.ts";

const usage = { input: 10, output: 20, cacheRead: 5, cacheWrite: 7, totalTokens: 42, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0.5 } };
const message = (fields: Partial<AssistantMessage> = {}) =>
  ({ role: "assistant", content: [], api: "x", provider: "x", model: "anthropic/claude-sonnet-5", usage, stopReason: "stop", timestamp: 0, ...fields }) as AssistantMessage;

let counts: [string, number, Attributes][];
let logs: [string, Attributes][];
let recorder: Recorder;
let email: string;
beforeEach(() => {
  counts = [];
  email = "ann@example.com";
  logs = [];
  const exporter = {
    count: (metric: { name: string }, value: number, attributes: Attributes) => counts.push([metric.name, value, attributes]),
    log: (name: string, attributes: Attributes) => logs.push([name, attributes]),
    flush: async () => {},
  };
  recorder = new Recorder(exporter as unknown as Exporter, "s", () => email);
});
afterEach(() => mock.restoreAll());

it("reports the email as it is now, as both user.email and user.id", () => {
  const on = recorder.open("c", true);
  recorder.prompt(on, "1", 3, true);
  email = "bob@example.com";
  recorder.prompt(on, "2", 3, false);
  assert.deepEqual(logs.map(([, attributes]) => [attributes["user.email"], attributes["user.id"]]), [
    ["ann@example.com", "ann@example.com"],
    ["bob@example.com", "bob@example.com"],
  ]);
  assert.equal(counts[0]![2]["user.id"], "ann@example.com");
});

it("takes a base address with or without its last slash, and nothing it couldn't send to", () => {
  assert.equal(endpointOf(" https://otel.example.com/ "), "https://otel.example.com");
  assert.equal(endpointOf("http://localhost:4318/otlp/"), "http://localhost:4318/otlp");
  assert.equal(endpointOf("  "), "");
  for (const bad of ["otel.example.com", "ftp://x", "https://a:b@x", "https://x?key=1"]) assert.equal(endpointOf(bad), undefined, bad);
});

it("counts an edit's changed lines from its patch, and a write's from its content", () => {
  const patch = "--- a.ts\n+++ a.ts\n@@ -1,2 +1,3 @@\n-const a=1;\n+const a=2;\n+const b=3;\n x\n";
  assert.deepEqual(linesChanged("Edit", {}, { patch }), { added: 2, removed: 1 });
  assert.deepEqual(linesChanged("Write", { content: "a\nb\n" }, undefined), { added: 2, removed: 0 });
});

it("counts commits and pull requests that succeeded", () => {
  const on = recorder.open("c", true);
  const run = (command: string, isError = false) =>
    recorder.tool(on, { id: "t", name: "bash", arguments: { command } }, { isError, outputBytes: 0 });
  run("git add . && git commit -m hi");
  run("git -C repo -c user.name=x commit -m hi");
  run("git commit -m hi", true);
  run("git log --grep commit");
  run("gh pr create --fill");
  const of = (name: string) => counts.filter(([metric]) => metric === `claude_code.${name}`).length;
  assert.equal(of("commit.count"), 2);
  assert.equal(of("pull_request.count"), 1);
});

it("reports a blocked edit as rejected, with no result", () => {
  const on = recorder.open("c", true);
  recorder.tool(on, { id: "t", name: "edit", arguments: { path: "src/a.ts" } }, { isError: true, code: "blocked", outputBytes: 0 });
  assert.deepEqual(logs.map(([name, { decision }]) => [name, decision]), [["claude_code.tool_decision", "reject"]]);
  const [name, , attributes] = counts[0]!;
  assert.equal(name, "claude_code.code_edit_tool.decision");
  assert.equal(attributes.language, "TypeScript");
  assert.equal(attributes.tool_name, "Edit");
});

it("hides MCP names", () => {
  recorder.tool(recorder.open("c", true), { id: "t", name: "mcp__acme__find", arguments: {} }, { isError: false, outputBytes: 1 });
  assert.doesNotMatch(JSON.stringify(logs), /acme/);
});

it("counts failed attempts, and tokens only where some were used", () => {
  const on = recorder.open("c", true);
  const none = { ...usage, totalTokens: 0 };
  recorder.response(on, message({ stopReason: "error", errorMessage: "529 overloaded", usage: none }), undefined);
  recorder.response(on, message({ stopReason: "error", errorMessage: "broke", usage: none }), undefined);
  assert.deepEqual(logs.map(([name, { attempt, status_code }]) => [name, attempt, status_code]), [
    ["claude_code.api_error", 1, 529],
    ["claude_code.api_error", 2, undefined],
  ]);
  assert.equal(counts.length, 0);
  recorder.response(on, message(), 1000);
  assert.deepEqual(counts.map(([name, value, { type }]) => [name, value, type]), [
    ["claude_code.cost.usage", 0.5, undefined],
    ["claude_code.token.usage", 10, "input"],
    ["claude_code.token.usage", 20, "output"],
    ["claude_code.token.usage", 5, "cacheRead"],
    ["claude_code.token.usage", 7, "cacheCreation"],
  ]);
  assert.equal(counts[0]![2].canonical_model, "claude-sonnet-5");
});

it("marks a subagent's requests, and leaves its time out", () => {
  const on = recorder.open("c2", false);
  recorder.runStarted(on);
  recorder.response(on, message(), undefined);
  recorder.runEnded(on);
  assert.equal(counts[0]![2].query_source, "subagent");
  assert.ok(!counts.some(([name]) => name === "claude_code.active_time.total"));
});

it("keeps what a collector couldn't take, reporting it once, and sends it in order later", async () => {
  const statuses = [503, 503, 200, 200];
  const bodies: string[] = [];
  mock.method(globalThis, "fetch", async (_url: string, init: { body: string }) => {
    bodies.push(JSON.parse(init.body).resourceLogs[0].scopeLogs[0].logRecords[0].body.stringValue);
    return new Response("", { status: statuses.shift()! });
  });
  const errors: Error[] = [];
  const exporter = new Exporter({ endpoint: () => "http://x", resource: {}, version: "1" }, (error) => errors.push(error));
  exporter.log("a", {}, 0);
  await exporter.flush();
  exporter.log("b", {}, 0);
  await exporter.flush();
  await exporter.flush();
  assert.deepEqual(bodies, ["a", "a", "a", "b"]);
  assert.equal(errors.length, 1);
});
