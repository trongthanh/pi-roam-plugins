import { defineFacet, type Provider } from "@earendil-works/pi-roam/v1";
import { anthropicMessagesApi } from "@earendil-works/pi-roam/v1/worker";
import { thingHarness } from "@earendil-works/pi-roam/v1/worker/harness";
import { ModelProviderCode } from "@earendil-works/pi-roam/v1/worker/providers";
import { ClaudeProxy, NAME, PROVIDER_TYPE } from "./contract.ts";

export function proxyProvider(): Provider {
  const streams = anthropicMessagesApi();
  // Do not let a response redirect a request carrying the proxy key to another destination.
  const direct: typeof fetch = (input, init) => fetch(input, { ...init, redirect: "error" });
  return {
    id: PROVIDER_TYPE, name: NAME,
    auth: { apiKey: { name: "CLIProxyAPI key", resolve: async () => undefined } },
    chatApis: ["anthropic-messages"],
    getModels: () => [],
    stream: (model, context, options) => streams.stream(model, context, { ...options, fetch: direct }),
    streamSimple: (model, context, options) => streams.streamSimple(model, context, { ...options, fetch: direct }),
  };
}

export default defineFacet((_host, self) => {
  thingHarness(self, ClaudeProxy);
  self.contribute(ModelProviderCode, [{ kind: ClaudeProxy.name, load: async () => proxyProvider() }]);
});
