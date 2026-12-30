import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer } from "node:http";
import { test } from "node:test";
import { loadProvider } from "@earendil-works/pi-roam/v1/server";
import { proxyProvider } from "../worker.ts";

test("streams Anthropic Messages at the proxy origin with its inference key", async (t) => {
  let received: { path?: string; key?: string; body: string } | undefined;
  const upstream = createServer((req, res) => {
    let body = "";
    req.on("data", (bytes) => { body += bytes; });
    req.on("end", () => {
      received = { path: req.url, key: req.headers["x-api-key"] as string, body };
      res.writeHead(200, { "Content-Type": "text/event-stream" });
      for (const event of [
        { type: "message_start", message: { id: "msg_test", type: "message", role: "assistant", model: "claude-test", content: [], usage: { input_tokens: 1, output_tokens: 0 } } },
        { type: "content_block_start", index: 0, content_block: { type: "text", text: "" } },
        { type: "content_block_delta", index: 0, delta: { type: "text_delta", text: "Hello from the proxy" } },
        { type: "content_block_stop", index: 0 },
        { type: "message_delta", delta: { stop_reason: "end_turn" }, usage: { output_tokens: 5 } },
        { type: "message_stop" },
      ]) res.write(`event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`);
      res.end();
    });
  });
  upstream.listen(0, "127.0.0.1");
  await once(upstream, "listening");
  t.after(() => { upstream.closeAllConnections(); upstream.close(); });
  const address = upstream.address();
  assert.ok(address && typeof address !== "string");
  const builtIn = (await loadProvider("anthropic"))?.getModels().find((model) => model.api === "anthropic-messages");
  assert.ok(builtIn);
  const provider = proxyProvider();
  const model = { ...builtIn, baseUrl: `http://127.0.0.1:${address.port}`, provider: provider.id };
  const context = { messages: [{ role: "user", content: "Hello", timestamp: Date.now() }] } as Parameters<typeof provider.streamSimple>[1];
  const result = await provider.streamSimple(model, context,
    { apiKey: "test-inference-key", signal: AbortSignal.timeout(3000) }).result();
  assert.equal(result.stopReason, "stop", result.errorMessage);
  assert.deepEqual(result.content, [{ type: "text", text: "Hello from the proxy" }]);
  assert.equal(received?.path?.split("?")[0], "/v1/messages");
  assert.equal(received?.key, "test-inference-key");
  assert.equal(JSON.parse(received.body).model, model.id);
});
