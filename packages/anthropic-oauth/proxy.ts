import { setTimeout as delay } from "node:timers/promises";
import type { CredentialInteraction } from "@earendil-works/pi-roam/v1/server/auth";

const MANAGEMENT = "/v0/management/";
const AUTH_ORIGIN = "https://claude.ai";
const MAX_RESPONSE = 1024 * 1024;
const CLAUDE_CALLBACK = "http://localhost:54545/callback";
const STATE = /^[A-Za-z0-9_-]{1,256}$/;

export function proxyOrigin(value: string): string {
  let url: URL;
  try { url = new URL(value); }
  catch { throw new Error("Set CLIProxyAPI's origin to an HTTPS URL or a loopback HTTP URL."); }
  const loopback = ["127.0.0.1", "[::1]", "localhost"].includes(url.hostname);
  if (!(url.protocol === "https:" || (url.protocol === "http:" && loopback)) ||
      url.username || url.password || url.pathname !== "/" || /[?#]/.test(url.href)) {
    throw new Error("Set CLIProxyAPI's origin to an HTTPS URL or a loopback HTTP URL, with no path or credentials.");
  }
  return url.origin;
}

export function proxyKey(value: unknown): string {
  const key = typeof value === "string" ? value.trim() : "";
  if (!/^[\x21-\x7e]{1,1024}$/.test(key) || key.includes("sk-ant-oat")) {
    throw new Error("Enter a CLIProxyAPI key, not an Anthropic OAuth token.");
  }
  return key;
}

export class ProxyHttpError extends Error {
  readonly status: number;
  constructor(status: number) {
    super(`CLIProxyAPI returned HTTP ${status}. Check the proxy keys and server configuration.`);
    this.status = status;
  }
}

// Only send bearer keys to the configured origin. Never follow a redirect or echo backend error bodies.
async function proxyJson(origin: string, path: string, key: string, signal?: AbortSignal,
  method = "GET", body?: unknown): Promise<Record<string, unknown>> {
  const timeout = AbortSignal.timeout(10_000);
  try {
    const res = await fetch(`${origin}${path}`, {
      method, redirect: "error", signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
      headers: { Authorization: `Bearer ${key}`, Accept: "application/json",
        ...(body === undefined ? {} : { "Content-Type": "application/json" }) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (!res.ok) {
      void res.body?.cancel().catch(() => {});
      throw new ProxyHttpError(res.status);
    }
    if (!res.body) throw new Error();
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let size = 0, text = "";
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        if ((size += value.length) > MAX_RESPONSE) throw new Error();
        text += decoder.decode(value, { stream: true });
      }
    } finally {
      void reader.cancel().catch(() => {});
    }
    const data: unknown = JSON.parse(text + decoder.decode());
    if (!data || typeof data !== "object" || Array.isArray(data)) throw new Error();
    return data as Record<string, unknown>;
  } catch (error) {
    if (signal?.aborted) signal.throwIfAborted();
    if (error instanceof ProxyHttpError) throw error;
    throw new Error("Could not read CLIProxyAPI's response. Check the endpoint, connectivity, and proxy version.");
  }
}

export async function proxyModelIds(origin: string, key: string, signal?: AbortSignal): Promise<Set<string>> {
  const { data } = await proxyJson(origin, "/v1/models", key, signal);
  if (!Array.isArray(data)) throw new Error("CLIProxyAPI did not return a model list.");
  return new Set(data.flatMap((entry: unknown) => {
    const id = entry && typeof entry === "object" && "id" in entry ? entry.id : undefined;
    return typeof id === "string" ? [id] : [];
  }));
}

export function validateAuthorizeURL(value: unknown, state: string): string {
  try {
    if (typeof value !== "string") throw new Error();
    const url = new URL(value);
    if (url.origin !== AUTH_ORIGIN || url.pathname !== "/oauth/authorize" || url.username || url.password || url.hash ||
        url.searchParams.getAll("state").length !== 1 || url.searchParams.get("state") !== state ||
        url.searchParams.getAll("redirect_uri").length !== 1 || url.searchParams.get("redirect_uri") !== CLAUDE_CALLBACK) throw new Error();
    return url.href;
  } catch {
    throw new Error("CLIProxyAPI did not return the expected Claude authorization URL.");
  }
}

export function callbackCode(value: string, state: string): string {
  try {
    const url = new URL(value.trim());
    if (`${url.origin}${url.pathname}` !== CLAUDE_CALLBACK || url.username || url.password ||
        url.searchParams.getAll("state").length !== 1 || url.searchParams.get("state") !== state ||
        url.searchParams.has("error") || url.searchParams.getAll("code").length !== 1) throw new Error();
    const code = url.searchParams.get("code") ?? "";
    if (!/^[\x21-\x7e]{1,4096}$/.test(code)) throw new Error();
    return code;
  } catch {
    throw new Error("Paste the full localhost callback URL from this Claude sign-in. If you denied access, start again.");
  }
}

/** CLIProxyAPI handles the OAuth exchange and keeps the resulting Anthropic tokens. */
export async function authorizeClaude(origin: string, managementKey: string, interaction: CredentialInteraction): Promise<void> {
  const { signal } = interaction;
  const start = await proxyJson(origin, `${MANAGEMENT}anthropic-auth-url`, managementKey, signal);
  const state = start.state;
  if (start.status !== "ok" || typeof state !== "string" || !STATE.test(state)) {
    throw new Error("CLIProxyAPI could not start a Claude sign-in.");
  }
  const stateQuery = `?${new URLSearchParams({ state })}`;
  let completed = false;
  try {
    interaction.notify({ type: "auth_url", url: validateAuthorizeURL(start.url, state),
      instructions: "After authorizing in Claude, copy the full localhost URL from the browser address bar, even if that page cannot load." });
    // This is a secret rather than ordinary text: the URL contains an authorization code.
    const pasted = await interaction.prompt({ type: "secret", message: "Paste the full localhost callback URL from Claude." });
    const code = callbackCode(pasted, state);
    const callback = await proxyJson(origin, `${MANAGEMENT}oauth-callback`, managementKey, signal, "POST",
      { provider: "anthropic", state, code });
    if (callback.status !== "ok") throw new Error("CLIProxyAPI rejected the Claude callback.");
    interaction.notify({ type: "progress", message: "Waiting for CLIProxyAPI to register the Claude credential…" });
    for (let attempts = 0; attempts < 30; attempts++) {
      const status = await proxyJson(origin, `${MANAGEMENT}get-auth-status${stateQuery}`, managementKey, signal);
      if (status.status === "ok" && status.adopted !== false) {
        completed = true;
        if (status.requires_sign_in === true) throw new Error("CLIProxyAPI reports that Claude needs another sign-in.");
        return;
      }
      if (status.status !== "wait" && status.status !== "ok") throw new Error("CLIProxyAPI could not complete the Claude authorization.");
      await delay(1000, undefined, { signal });
    }
    throw new Error("Timed out waiting for CLIProxyAPI to register the Claude credential.");
  } finally {
    if (!completed) {
      // Use a short independent deadline so cancellation still reaches the proxy after Roam aborts the attempt.
      void proxyJson(origin, `${MANAGEMENT}oauth-session${stateQuery}`, managementKey, AbortSignal.timeout(2000), "DELETE").catch(() => {});
    }
  }
}
