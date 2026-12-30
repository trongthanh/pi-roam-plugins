import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { test, type TestContext } from "node:test";
import { authorizeClaude, callbackCode, proxyKey, proxyModelIds, proxyOrigin, validateAuthorizeURL } from "../proxy.ts";

const callback = "http://localhost:54545/callback";
const state = "test-state";
const authURL = `https://claude.ai/oauth/authorize?${new URLSearchParams({ state, redirect_uri: callback })}`;

async function listen(t: TestContext, handler: (req: IncomingMessage, res: ServerResponse) => void) {
  const server = createServer(handler);
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => { server.closeAllConnections(); server.close(); });
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("No test server address");
  return `http://127.0.0.1:${address.port}`;
}

function send(res: ServerResponse, body: unknown, status = 200) {
  res.writeHead(status, { "Content-Type": "application/json" }).end(JSON.stringify(body));
}

test("requires HTTPS except on loopback and accepts only a bare origin", () => {
  assert.equal(proxyOrigin("http://127.0.0.1:8317/"), "http://127.0.0.1:8317");
  assert.equal(proxyOrigin("http://[::1]:8317"), "http://[::1]:8317");
  assert.equal(proxyOrigin("https://proxy.example"), "https://proxy.example");
  for (const url of ["http://proxy.example", "https://proxy.example/v1", "https://proxy.example/?q=1", "https://proxy.example/#", "https://key@proxy.example"]) {
    assert.throws(() => proxyOrigin(url));
  }
  assert.throws(() => proxyKey("sk-ant-oat-test"));
});

test("requires the Claude authorization endpoint and exact callback state", () => {
  assert.equal(validateAuthorizeURL(authURL, state), authURL);
  assert.throws(() => validateAuthorizeURL(authURL.replace("claude.ai", "claude.ai.example"), state));
  assert.throws(() => validateAuthorizeURL(authURL + `&state=${state}`, state));
  assert.equal(callbackCode(`${callback}?state=${state}&code=sample%2Bcode`, state), "sample+code");
  assert.throws(() => callbackCode(`${callback}?state=another&code=sample`, state));
  assert.throws(() => callbackCode(`http://localhost:9999/callback?state=${state}&code=sample`, state));
  assert.throws(() => callbackCode(`${callback}?state=${state}&code=sample&code=other`, state));
});

test("delegates OAuth to the management API; only the inference key lists models", async (t) => {
  const requests: [string | undefined, string | undefined, string | undefined][] = [];
  let submitted = "";
  const origin = await listen(t, (req, res) => {
    requests.push([req.method, req.url, req.headers.authorization]);
    switch (req.url) {
      case "/v0/management/anthropic-auth-url": return send(res, { status: "ok", url: authURL, state });
      case "/v0/management/oauth-callback":
        req.on("data", (bytes) => { submitted += bytes; });
        req.on("end", () => send(res, { status: "ok" }));
        return;
      case `/v0/management/get-auth-status?state=${state}`: return send(res, { status: "ok" });
      case "/v1/models": return send(res, { data: [{ id: "claude-test" }, null, { id: "claude-test" }] });
      default: return send(res, {}, 404);
    }
  });
  await authorizeClaude(origin, "management-key", {
    signal: new AbortController().signal,
    async prompt(prompt) {
      assert.equal(prompt.type, "secret");
      return `${callback}?state=${state}&code=one-time-code`;
    },
    notify(event) { if (event.type === "auth_url") assert.equal(event.url, authURL); },
  });
  assert.deepEqual(JSON.parse(submitted), { provider: "anthropic", state, code: "one-time-code" });
  assert.deepEqual([...await proxyModelIds(origin, "inference-key")], ["claude-test"]);
  assert.deepEqual(requests, [
    ["GET", "/v0/management/anthropic-auth-url", "Bearer management-key"],
    ["POST", "/v0/management/oauth-callback", "Bearer management-key"],
    ["GET", `/v0/management/get-auth-status?state=${state}`, "Bearer management-key"],
    ["GET", "/v1/models", "Bearer inference-key"],
  ]);
});

test("cancels the pending proxy session after an invalid callback", async (t) => {
  let cancelled!: () => void;
  const seen = new Promise<void>((resolve) => { cancelled = resolve; });
  const origin = await listen(t, (req, res) => {
    if (req.method === "DELETE" && req.url === `/v0/management/oauth-session?state=${state}`) {
      send(res, { status: "ok" });
      cancelled();
    } else send(res, { status: "ok", url: authURL, state });
  });
  await assert.rejects(authorizeClaude(origin, "management-key", {
    signal: new AbortController().signal,
    async prompt() { return `${callback}?state=wrong&code=test`; },
    notify() {},
  }), /Paste the full localhost callback URL/);
  await seen;
});

test("rejects redirects and keeps returned secrets out of errors", async (t) => {
  let redirected = false;
  const target = await listen(t, (_req, res) => { redirected = true; send(res, { data: [] }); });
  const origin = await listen(t, (req, res) => {
    if (req.headers.authorization === "Bearer redirect") res.writeHead(302, { Location: `${target}/v1/models` }).end();
    else send(res, { error: "do-not-show-this-secret" }, 401);
  });
  await assert.rejects(proxyModelIds(origin, "redirect"), /Could not read CLIProxyAPI/);
  assert.equal(redirected, false);
  await assert.rejects(proxyModelIds(origin, "do-not-show-this-secret"), { message: "CLIProxyAPI returned HTTP 401. Check the proxy keys and server configuration." });
});
