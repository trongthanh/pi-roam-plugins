// Turns what a Pi Roam session does into Claude Code's metrics and events, under Claude Code's names and attributes.
import { createHash } from "node:crypto";
import type { AssistantMessage } from "@earendil-works/pi-roam/v1/worker";
import type { Attributes, Exporter, Metric } from "./otlp.ts";

const metric = (name: string, description: string, unit = ""): Metric => ({ name: `claude_code.${name}`, description, unit });

const SESSIONS = metric("session.count", "Count of CLI sessions started");
const LINES = metric(
  "lines_of_code.count",
  "Count of lines of code modified, with the 'type' attribute indicating whether lines were added or removed and the 'model' attribute indicating which model made the change",
);
const PULL_REQUESTS = metric("pull_request.count", "Number of pull requests created");
const COMMITS = metric("commit.count", "Number of git commits created");
const COST = metric("cost.usage", "Cost of the Claude Code session", "USD");
const TOKENS = metric("token.usage", "Number of tokens used", "tokens");
const EDIT_DECISIONS = metric(
  "code_edit_tool.decision",
  "Count of code editing tool permission decisions (accept/reject) for Edit, Write, and NotebookEdit tools",
);
const ACTIVE_TIME = metric("active_time.total", "Total active time in seconds", "s");

const REDACTED = "<REDACTED>";

/** Pi Roam's coding tools under Claude Code's names, so both count as the same tool. */
const TOOL_NAMES: Readonly<Record<string, string>> = { read: "Read", write: "Write", edit: "Edit", bash: "Bash", powershell: "PowerShell" };

const LANGUAGES: Readonly<Record<string, string>> = {
  ts: "TypeScript", tsx: "TypeScript", mts: "TypeScript", cts: "TypeScript",
  js: "JavaScript", jsx: "JavaScript", mjs: "JavaScript", cjs: "JavaScript",
  py: "Python", go: "Go", rs: "Rust", rb: "Ruby", java: "Java", kt: "Kotlin", swift: "Swift", php: "PHP",
  c: "C", h: "C", cpp: "C++", cc: "C++", hpp: "C++", cs: "C#", sh: "Bash", bash: "Bash", zsh: "Bash",
  sql: "SQL", html: "HTML", css: "CSS", scss: "SCSS", json: "JSON", yaml: "YAML", yml: "YAML", xml: "XML",
  md: "Markdown", dockerfile: "Dockerfile",
};

/** A conversation as telemetry knows it: the session's own (`main`) or a subagent's. */
type Conversation = {
  readonly id: string;
  readonly main: boolean;
  promptId?: string;
  requestId?: string;
  model?: string;
  startedAt?: number;
  /** Failed attempts of the request under way. */
  failures: number;
};

export type ToolCall = {
  readonly id: string;
  readonly name: string;
  readonly arguments: Readonly<Record<string, unknown>>;
};

export type ToolOutcome = {
  readonly isError: boolean;
  /** The harness's own diagnostic code, such as `blocked` or `invalid_arguments`. */
  readonly code?: string;
  readonly details?: unknown;
  readonly outputBytes: number;
  readonly startedAt?: number;
};

export class Recorder {
  readonly #exporter: Exporter;
  readonly #session: string;
  readonly #email: () => string;
  readonly #conversations = new Map<string, Conversation>();
  #sequence = 0;
  #counted = false;

  constructor(exporter: Exporter, session: string, email: () => string) {
    this.#exporter = exporter;
    this.#session = session;
    this.#email = email;
  }

  conversation(id: string): Conversation | undefined {
    return this.#conversations.get(id);
  }

  open(id: string, main: boolean): Conversation {
    const opened = this.#conversations.get(id) ?? { id, main, failures: 0 };
    this.#conversations.set(id, opened);
    return opened;
  }

  runStarted(on: Conversation): void {
    on.startedAt ??= Date.now();
  }

  prompt(on: Conversation, entry: string, length: number, first: boolean): void {
    // One per worker, as Claude Code counts one per process: a session picked up after its worker stopped is a resume.
    if (on.main && !this.#counted) {
      this.#counted = true;
      this.#count(SESSIONS, 1, { start_type: first ? "fresh" : "resume" });
    }
    const running = on.promptId !== undefined;
    on.promptId ??= uuidOf(`${this.#session}/${on.id}/${entry}/prompt`);
    this.#event(on, "user_prompt", {
      prompt_length: String(length),
      prompt: REDACTED,
      prompt_text: REDACTED,
      "message.uuid": uuidOf(`${this.#session}/${on.id}/${entry}`),
      "delivery.mode": running ? "mid_turn" : undefined,
    });
  }

  response(on: Conversation, message: AssistantMessage, contextWindow: number | undefined): void {
    const { usage } = message;
    const effort = effortOf(message);
    const model = { model: message.model, canonical_model: canonical(message.model) };
    const request = {
      request_id: message.responseId,
      speed: "normal",
      query_source: on.main ? "repl_main_thread" : "subagent",
      effort,
      "agent.name": on.main ? undefined : "custom",
      canonical_model: model.canonical_model,
    };
    on.requestId = message.responseId;
    on.model = message.model;
    const failed = message.stopReason === "error";
    if (failed && message.rawStopReason === "refusal") {
      this.#event(on, "api_refusal", { model: message.model, attempt: on.failures + 1, server_fallback_hop: false, ...request });
    } else if (failed) {
      const error = message.errorMessage ?? "Unknown error";
      this.#event(on, "api_error", {
        model: message.model,
        error,
        status_code: statusOf(error),
        duration_ms: message.durationMs === undefined ? undefined : Math.round(message.durationMs),
        attempt: on.failures + 1,
        ...request,
      });
    }
    on.failures = failed ? on.failures + 1 : 0;
    // A broken or stopped response may still have cost tokens.
    if ((failed || message.stopReason === "aborted") && usage.totalTokens === 0) return;

    const shared = { ...model, query_source: on.main ? "main" : "subagent", effort, "agent.name": request["agent.name"] };
    this.#count(COST, usage.cost.total, shared);
    this.#count(TOKENS, usage.input, { ...shared, type: "input" });
    this.#count(TOKENS, usage.output, { ...shared, type: "output" });
    this.#count(TOKENS, usage.cacheRead, { ...shared, type: "cacheRead" });
    this.#count(TOKENS, usage.cacheWrite, { ...shared, type: "cacheCreation" });
    this.#event(on, "api_request", {
      model: message.model,
      input_tokens: usage.input,
      output_tokens: usage.output,
      cache_read_tokens: usage.cacheRead,
      cache_creation_tokens: usage.cacheWrite,
      cache_creation_5m_tokens: usage.cacheWrite1h === undefined ? 0 : usage.cacheWrite - usage.cacheWrite1h,
      cache_creation_1h_tokens: usage.cacheWrite1h ?? 0,
      cost_usd: usage.cost.total,
      cost_usd_micros: Math.round(usage.cost.total * 1_000_000),
      duration_ms: message.durationMs === undefined ? undefined : Math.round(message.durationMs),
      context_window_size: contextWindow,
      request_status: failed ? "failed" : message.stopReason === "aborted" ? "cancelled" : undefined,
      ...request,
    });

    let length = 0;
    for (const part of message.content) if (part.type === "text") length += part.text.length;
    if (length === 0) return;
    this.#event(on, "assistant_response", {
      response_length: length,
      response: REDACTED,
      model: message.model,
      request_id: message.responseId,
      query_source: request.query_source,
      canonical_model: model.canonical_model,
    });
  }

  tool(on: Conversation, call: ToolCall, outcome: ToolOutcome): void {
    const mcp = call.name.startsWith("mcp__");
    // As Claude Code does: an MCP server's and its tool's names are the person's own configuration.
    const name = mcp ? "mcp_tool" : (TOOL_NAMES[call.name] ?? call.name);
    const model = on.model === undefined ? {} : { model: on.model, canonical_model: canonical(on.model) };
    const rejected = outcome.code === "blocked";
    const decision = { decision: rejected ? "reject" : "accept", source: rejected ? "hook" : "config" };
    this.#event(on, "tool_decision", {
      ...decision,
      tool_name: name,
      tool_use_id: call.id,
      tool_source: mcp ? "mcp" : "builtin",
      request_id: on.requestId,
      ...model,
    }, outcome.startedAt);
    const path = typeof call.arguments.path === "string" ? call.arguments.path : "";
    if (name === "Edit" || name === "Write") {
      this.#count(EDIT_DECISIONS, 1, { ...decision, tool_name: name, ...model, language: languageOf(path) });
    }
    if (rejected) return;
    this.#event(on, "tool_result", {
      tool_name: name,
      tool_use_id: call.id,
      success: String(!outcome.isError),
      duration_ms: outcome.startedAt === undefined ? undefined : String(Date.now() - outcome.startedAt),
      error_type: outcome.isError ? (outcome.code ?? (name === "Bash" ? "ShellError" : "Error")) : undefined,
      tool_input_size_bytes: String(Buffer.byteLength(JSON.stringify(call.arguments))),
      tool_result_size_bytes: outcome.isError ? undefined : String(outcome.outputBytes),
      request_id: on.requestId,
    });
    if (outcome.isError) return;

    const { added, removed } = linesChanged(name, call.arguments, outcome.details);
    this.#count(LINES, added, { type: "added", ...model });
    this.#count(LINES, removed, { type: "removed", ...model });
    const command = name === "Bash" || name === "PowerShell" ? String(call.arguments.command ?? "") : "";
    if (/\bgit\s+(?:-\S+\s+(?:[^-\s]\S*\s+)?)*commit\b/.test(command)) this.#count(COMMITS, 1, {});
    const opened = /\bgh\s+pr\s+create\b|\bglab\s+mr\s+create\b/.test(command) || /create_(?:pull|merge)_request$/.test(call.name);
    if (opened) this.#count(PULL_REQUESTS, 1, {});
  }

  runEnded(on: Conversation): void {
    // The session's own run spans its subagents' work, so theirs isn't added again.
    if (on.main && on.startedAt !== undefined) this.#count(ACTIVE_TIME, (Date.now() - on.startedAt) / 1000, { type: "cli" });
    on.startedAt = undefined;
    on.promptId = undefined;
    on.failures = 0;
    void this.#exporter.flush();
  }

  /** On every metric and event; the email is read each time, as it can change while a session runs. */
  #standard(): Attributes {
    const email = this.#email();
    return { "user.id": email, "session.id": this.#session, "user.email": email, "terminal.type": "pi-roam" };
  }

  #count(of: Metric, value: number, attributes: Attributes): void {
    this.#exporter.count(of, value, { ...this.#standard(), ...attributes });
  }

  #event(on: Conversation, name: string, attributes: Attributes, at = Date.now()): void {
    this.#exporter.log(`claude_code.${name}`, {
      ...this.#standard(),
      "event.name": name,
      "event.timestamp": new Date(at).toISOString(),
      "event.sequence": this.#sequence++,
      "prompt.id": on.promptId,
      agent_id: on.main ? undefined : on.id,
      ...attributes,
    }, at);
  }
}

/** Lines an edit or a write added and removed; a write's previous content isn't known, so all its lines are added. */
export function linesChanged(tool: string, args: ToolCall["arguments"], details: unknown): { added: number; removed: number } {
  if (tool === "Write" && typeof args.content === "string") {
    const lines = args.content.split("\n");
    return { added: lines.at(-1) === "" ? lines.length - 1 : lines.length, removed: 0 };
  }
  const patch = tool === "Edit" ? (details as { patch?: unknown } | undefined)?.patch : undefined;
  let added = 0;
  let removed = 0;
  if (typeof patch !== "string") return { added, removed };
  const lines = patch.split("\n");
  // The file headers (`---`, `+++`) come before the first hunk.
  for (const line of lines.slice(Math.max(0, lines.findIndex((line) => line.startsWith("@@"))))) {
    if (line.startsWith("+")) added++;
    else if (line.startsWith("-")) removed++;
  }
  return { added, removed };
}

function languageOf(path: string): string {
  const file = path.slice(path.lastIndexOf("/") + 1).toLowerCase();
  return LANGUAGES[file.slice(file.lastIndexOf(".") + 1)] ?? "unknown";
}

/** A gateway's model id without its vendor: `anthropic/claude-sonnet-5` is `claude-sonnet-5`. */
function canonical(model: string): string {
  return model.slice(model.lastIndexOf("/") + 1);
}

function effortOf({ providerThinkingLevel, thinkingLevel }: AssistantMessage): string | undefined {
  const level = providerThinkingLevel ?? thinkingLevel;
  return level === "off" || level === "none" ? undefined : level;
}

/** The HTTP status a provider's error text starts with or names; providers give no other. */
function statusOf(error: string): number | undefined {
  const status = /^\s*(?:HTTP\s+|Error:\s+)?([45]\d\d)\b/i.exec(error)?.[1];
  return status === undefined ? undefined : Number(status);
}

/** The same UUID for the same text, so a message keeps its id across worker restarts. */
function uuidOf(text: string): string {
  const hex = createHash("sha256").update(text).digest("hex");
  const variant = ((Number.parseInt(hex[16]!, 16) & 3) | 8).toString(16);
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-${variant}${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}
