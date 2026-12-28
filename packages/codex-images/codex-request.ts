import { randomUUID } from "node:crypto";

export const ENDPOINT = "https://chatgpt.com/backend-api/codex/images/generations";
const MAX_PNG = 12 * 1024 * 1024;
const MAX_JSON = 16 * 1024 * 1024 + 64 * 1024;
const PNG_MAGIC = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
export type Background = "auto" | "opaque" | "transparent";

/** Read the account selector for the request; this is not JWT verification. OpenAI authenticates the bearer. */
function accountFrom(token: string): string | undefined {
  try {
    const encoded = token.split(".")[1];
    if (!encoded) return undefined;
    const payload = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8"));
    const id: unknown = payload["https://api.openai.com/auth"]?.chatgpt_account_id;
    return typeof id === "string" && /^[a-zA-Z0-9_-]{1,256}$/.test(id) ? id : undefined;
  } catch {
    return undefined;
  }
}

function httpError(status: number): string {
  if (status === 401) return "ChatGPT declined the sign-in. Sign in again to your OpenAI Codex provider in Roam.";
  if (status === 403 || status === 404) return `Codex Images is unavailable for this request (HTTP ${status}). The subscription route is not a public API.`;
  if (status === 429) return "Codex Images rate limited the request or the image quota is exhausted (HTTP 429).";
  if (status === 400) return "Codex Images rejected the request (HTTP 400). It may not support this input or background setting.";
  return `Codex Images returned HTTP ${status}. No automatic retry was made.`;
}

function transportCode(error: unknown) {
  // Never include raw exception messages, URLs, headers, or response bodies.
  const cause = (error as { cause?: { code?: unknown } } | undefined)?.cause?.code;
  switch (cause) {
    case "UND_ERR_SOCKET": return "socket closed";
    case "UND_ERR_RES_CONTENT_LENGTH_MISMATCH": return "Content-Length mismatch";
    case "UND_ERR_BODY_TIMEOUT": return "response body timeout";
    case "UND_ERR_HEADERS_TIMEOUT": return "response headers timeout";
    case "UND_ERR_CONNECT_TIMEOUT": return "connect timeout";
    case "ECONNRESET": return "connection reset";
    case "ENOTFOUND": return "DNS lookup failed";
    default: return undefined;
  }
}

async function readJson(response: Response, signal: AbortSignal): Promise<unknown> {
  const type = (response.headers.get("content-type") ?? "").split(";")[0]?.trim().toLowerCase();
  const media = type === "application/json" || type === "text/event-stream" || type === "text/html" || type === "image/png" ? type : "unknown content type";
  const advertised = response.headers.get("content-length");
  const length = advertised && /^[0-9]{1,15}$/.test(advertised) ? Number(advertised) : undefined;
  let size = 0;
  function problem(why: string) {
    return new Error(`Codex Images ${why} (HTTP ${response.status}; ${media}; ${size} bytes received${length === undefined ? "" : `; ${length} advertised`}). No retry was made.`);
  }
  if (!response.body || (length !== undefined && length > MAX_JSON)) {
    void response.body?.cancel().catch(() => {});
    throw problem(response.body ? "advertised a body larger than the local limit" : "returned no response body");
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let body = "";
  try {
    for (;;) {
      const chunk = await reader.read().catch((error: unknown) => {
        const code = transportCode(error);
        throw problem(signal.aborted ? "was cancelled or timed out while downloading its response" : `response download stopped${code ? `: ${code}` : ""}`);
      });
      if (chunk.done) break;
      size += chunk.value.byteLength;
      if (size > MAX_JSON) throw problem("exceeded the local response size limit while downloading");
      try { body += decoder.decode(chunk.value, { stream: true }); }
      catch { throw problem("returned a body that is not valid UTF-8"); }
    }
    try { body += decoder.decode(); }
    catch { throw problem("returned a body ending with incomplete UTF-8"); }
    try { return JSON.parse(body); }
    catch { throw problem(body.trim() ? "returned a body that is not valid JSON" : "returned an empty JSON body"); }
  } catch (error) {
    void reader.cancel().catch(() => {});
    throw error;
  } finally {
    reader.releaseLock();
  }
}

export async function requestImage(
  input: { prompt: string; background?: Background },
  token: string,
  signal: AbortSignal,
  send: typeof fetch = fetch,
): Promise<Buffer> {
  if (token.length > 16384 || !/^[a-zA-Z0-9_-]+\.[a-zA-Z0-9_-]+\.[a-zA-Z0-9_-]+$/.test(token)) {
    throw new Error("Expected a ChatGPT OAuth access token from the OpenAI Codex provider.");
  }
  const account = accountFrom(token);
  if (!account) throw new Error("Could not identify the ChatGPT account in the OpenAI Codex sign-in.");
  const prompt = input.prompt.trim();
  if (prompt.length < 1 || prompt.length > 32_000) throw new Error("Supply an image prompt of 1–32,000 characters.");

  let response: Response;
  try {
    response = await send(ENDPOINT, {
      method: "POST",
      redirect: "error",
      signal,
      headers: {
        authorization: `Bearer ${token}`,
        "chatgpt-account-id": account,
        "content-type": "application/json",
        accept: "application/json",
        originator: "pi",
        "user-agent": "pi-roam-codex-images/1.0.0",
        "openai-beta": "responses=experimental",
        "x-client-request-id": randomUUID(),
        "x-codex-image-turn-id": randomUUID(),
      },
      body: JSON.stringify({ prompt, background: input.background ?? "opaque", model: "gpt-image-2", size: "auto", quality: "auto" }),
    });
  } catch (error) {
    const code = transportCode(error);
    throw new Error(`The Codex Images request ${signal.aborted ? "was cancelled or timed out before response headers" : `failed before response headers${code ? `: ${code}` : ""}`}. No retry was made; quota may have been consumed.`);
  }
  if (!response.ok) {
    void response.body?.cancel().catch(() => {});
    throw new Error(httpError(response.status));
  }
  const payload = await readJson(response, signal) as { data?: { b64_json?: unknown }[] } | null;
  const data = payload?.data;
  const encoded = Array.isArray(data) && data.length === 1 ? data[0]?.b64_json : undefined;
  if (typeof encoded !== "string" || encoded.length > Math.ceil(MAX_PNG / 3) * 4 || encoded.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(encoded)) {
    throw new Error("Codex Images did not return one bounded base64 image. No retry was made.");
  }
  const bytes = Buffer.from(encoded, "base64");
  if (bytes.length < 33 || bytes.length > MAX_PNG || !bytes.subarray(0, 8).equals(PNG_MAGIC) || bytes.readUInt32BE(8) !== 13 || bytes.toString("ascii", 12, 16) !== "IHDR") {
    throw new Error("Codex Images did not return a supported PNG. No retry was made.");
  }
  const width = bytes.readUInt32BE(16);
  const height = bytes.readUInt32BE(20);
  if (!width || !height || width * height > 16_777_216) throw new Error("Codex Images returned a PNG outside the supported pixel limit.");
  return bytes;
}
