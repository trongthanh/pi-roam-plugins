import { admin, bool, editor, method, obj, opt, str, viewer } from "@earendil-works/pi-roam/v1";
import { messages } from "./messages.ts";
import { telemetry } from "./plugin.ts";

export { messages } from "./messages.ts";

/** Version 1, which ran before telemetry had an email of its own. */
const TelemetryKindV1 = telemetry.thing("export", {
  version: 1,
  make: { atLeast: { people: editor, agents: admin } },
  override: true,
  state: { enabled: bool() },
  methods: { setEnabled: method(obj({ enabled: bool() })) },
  ticks: {
    read: { label: messages.message("tickRead"), gives: ["enabled"], atLeast: viewer },
    use: { label: messages.message("tickUse"), for: "agents", gives: ["read"], atLeast: viewer },
    edit: {
      label: messages.message("tickEdit"),
      gives: ["read", "setEnabled"],
      atLeast: { people: editor, agents: admin },
    },
  },
  input: obj({ enabled: bool() }),
  seed: { name: "OpenTelemetry", input: { enabled: false } },
});

/** Who usage is reported as; empty: nobody yet, and nothing is sent. */
export const Email = str({ max: 320 });

/** Where usage goes; empty: the endpoint Claude Code's settings name. */
export const Endpoint = str({ max: 2048 });

/**
 * The base address `typed` names, without trailing slashes (`/v1/metrics` and `/v1/logs` are added to it); empty stays
 * empty; `undefined`: no such address. One with a sign-in or a query is refused: neither would reach the collector.
 */
export function endpointOf(typed: string): string | undefined {
  const text = typed.trim();
  if (text === "") return "";
  if (!URL.canParse(text)) return undefined;
  const { protocol, username, password, search, hash, origin, pathname } = new URL(text);
  if ((protocol !== "http:" && protocol !== "https:") || username + password + search + hash !== "") return undefined;
  return (origin + pathname).replace(/\/+$/, "");
}

/** Version 2, which ran before telemetry had an endpoint of its own. */
const TelemetryKindV2 = TelemetryKindV1.evolve(
  (e) =>
    e
      .addState("email", Email)
      .addMethod("setEmail", obj({ email: Email }), obj({}))
      .changeTick("read", { gives: ["enabled", "email"] })
      .changeTick("edit", { gives: ["read", "setEnabled", "setEmail"] }),
  { input: obj({ enabled: bool(), email: opt(Email) }) },
);

/** One per place, the nearest wins: Pi's own is seeded off, and a project overrides it. */
export const TelemetryKind = TelemetryKindV2.evolve(
  (e) =>
    e
      .addState("endpoint", Endpoint)
      .addMethod("setEndpoint", obj({ endpoint: Endpoint }), obj({}))
      .changeTick("read", { gives: ["enabled", "email", "endpoint"] })
      .changeTick("edit", { gives: ["read", "setEnabled", "setEmail", "setEndpoint"] }),
  { input: obj({ enabled: bool(), email: opt(Email), endpoint: opt(Endpoint) }) },
);
