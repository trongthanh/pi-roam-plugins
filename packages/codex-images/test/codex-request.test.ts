import assert from "node:assert/strict";
import { test } from "node:test";
import { ENDPOINT, requestImage } from "../codex-request.ts";

const token = `header.${Buffer.from(JSON.stringify({ "https://api.openai.com/auth": { chatgpt_account_id: "test-account" } })).toString("base64url")}.signature`;
const signal = new AbortController().signal;
const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/XioAAAAASUVORK5CYII=", "base64");

test("POSTs to the fixed ChatGPT subscription endpoint and returns a PNG", async () => {
  const result = await requestImage({ prompt: "A cloud", background: "transparent" }, token, signal, async (url, init) => {
    assert.equal(url, ENDPOINT);
    assert.equal(init?.redirect, "error");
    assert.equal(init?.method, "POST");
    assert.equal(init?.signal, signal);
    const headers = new Headers(init?.headers);
    assert.equal(headers.get("authorization"), `Bearer ${token}`);
    assert.equal(headers.get("chatgpt-account-id"), "test-account");
    assert.deepEqual(JSON.parse(String(init?.body)), { prompt: "A cloud", background: "transparent", model: "gpt-image-2", size: "auto", quality: "auto" });
    return Response.json({ data: [{ b64_json: png.toString("base64") }] });
  });
  assert.deepEqual(result, png);
});

test("does not dispatch without an OAuth-shaped credential", async () => {
  await assert.rejects(requestImage({ prompt: "A cloud" }, "sk-test", signal, async () => assert.fail("unexpected request")), /OAuth access token/);
});

test("does not repeat a rate-limited request or surface the response body", async () => {
  let attempts = 0;
  await assert.rejects(requestImage({ prompt: "A cloud" }, token, signal, async () => {
    attempts++;
    return new Response(token, { status: 429 });
  }), (error: Error) => error.message.includes("429") && !error.message.includes(token));
  assert.equal(attempts, 1);
});

test("rejects a malformed or non-PNG success response", async () => {
  for (const data of [[], [{ b64_json: "not base64!" }], [{ b64_json: Buffer.alloc(50).toString("base64") }]]) {
    await assert.rejects(requestImage({ prompt: "A cloud" }, token, signal, async () => Response.json({ data })), /did not return/);
  }
});

test("rejects oversized and invalid JSON without echoing response text", async () => {
  for (const response of [new Response(token), new Response(token, { headers: { "content-length": "999999999" } })]) {
    await assert.rejects(requestImage({ prompt: "A cloud" }, token, signal, async () => response), (error: Error) => !error.message.includes(token));
  }
});

test("never echoes a transport exception or retries it", async () => {
  let attempts = 0;
  await assert.rejects(requestImage({ prompt: "A cloud" }, token, signal, async () => {
    attempts++;
    throw new Error(token);
  }), (error: Error) => error.message.includes("No retry") && !error.message.includes(token));
  assert.equal(attempts, 1);
});

test("distinguishes a broken response download from malformed JSON", async () => {
  const broken = new ReadableStream<Uint8Array>({
    pull(controller) { controller.error(new Error(token, { cause: { code: "UND_ERR_SOCKET" } })); },
  });
  const headers = { "content-type": "application/json" };
  await assert.rejects(requestImage({ prompt: "A cloud" }, token, signal, async () => new Response(broken, { headers })), /response download stopped: socket closed \(HTTP 200; application\/json; 0 bytes received\)/);
  await assert.rejects(requestImage({ prompt: "A cloud" }, token, signal, async () => new Response("{", { headers })), /body that is not valid JSON \(HTTP 200; application\/json; 1 bytes received\)/);
});
