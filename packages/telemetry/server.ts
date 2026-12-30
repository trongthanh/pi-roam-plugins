import { bool, defineFacet, invalid } from "@earendil-works/pi-roam/v1";
import { thingServer } from "@earendil-works/pi-roam/v1/server";
import { Email, Endpoint, endpointOf, TelemetryKind } from "./contract.ts";
import { telemetry } from "./plugin.ts";

const Enabled = telemetry.thingValue(TelemetryKind, "enabled", { version: 1, schema: bool(), empty: false });
const EmailValue = telemetry.thingValue(TelemetryKind, "email", { version: 1, schema: Email, empty: "" });
const EndpointValue = telemetry.thingValue(TelemetryKind, "endpoint", { version: 1, schema: Endpoint, empty: "" });

/** `typed` as it is stored; refused when it is no address to send to. */
function checkedEndpoint(typed: string): string {
  const endpoint = endpointOf(typed);
  if (endpoint === undefined) throw invalid("args", "telemetry: the endpoint must be an http:// or https:// address without a sign-in or a query");
  return endpoint;
}

export default defineFacet((host) => {
  thingServer(host, TelemetryKind, {
    values: [Enabled, EmailValue, EndpointValue],
    implement: ({ thing, self }) => {
      const value = Enabled.at(self, thing);
      const email = EmailValue.at(self, thing);
      const endpoint = EndpointValue.at(self, thing);
      return {
        enabled: () => value.value,
        setEnabled: async ({ enabled }, ctx) => {
          await value.update(() => enabled, ctx);
          return null;
        },
        endpoint: () => endpoint.value,
        setEndpoint: async (change, ctx) => {
          const checked = checkedEndpoint(change.endpoint);
          await endpoint.update(() => checked, ctx);
          return {};
        },
        email: () => email.value,
        setEmail: async (change, ctx) => {
          await email.update(() => change.email.trim(), ctx);
          return {};
        },
      };
    },
    making: async ({ thing, input }, ctx) => {
      const endpoint = checkedEndpoint(input.endpoint ?? "");
      await EndpointValue.start(thing, endpoint, ctx);
      await Enabled.start(thing, input.enabled, ctx);
      await EmailValue.start(thing, input.email?.trim() ?? "", ctx);
    },
  });
});
