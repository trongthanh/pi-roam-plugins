// Where telemetry sends when no endpoint is entered: the collector Claude Code's own settings on this machine name.
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

type Env = Readonly<Record<string, string | undefined>>;
type Json = Record<string, unknown>;

/** The OTLP endpoint Claude Code uses: its organization's managed settings first, then the person's, then the environment. */
export function otlpEndpoint(env: Env = process.env): string | undefined {
  const dir = configDir(env);
  for (const file of ["remote-settings.json", "settings.json"]) {
    const endpoint = record(readJson(join(dir, file)).env).OTEL_EXPORTER_OTLP_ENDPOINT;
    if (typeof endpoint === "string" && endpoint !== "") return endpoint.replace(/\/+$/, "");
  }
  return env.OTEL_EXPORTER_OTLP_ENDPOINT?.replace(/\/+$/, "") || undefined;
}

function configDir(env: Env): string {
  return env.CLAUDE_CONFIG_DIR || join(homedir(), ".claude");
}

/** A missing or unreadable file counts as empty: Claude Code may not be installed. */
function readJson(path: string): Json {
  try {
    return record(JSON.parse(readFileSync(path, "utf8")));
  } catch {
    return {};
  }
}

function record(value: unknown): Json {
  return typeof value === "object" && value !== null ? (value as Json) : {};
}
