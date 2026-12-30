import { admin, obj } from "@earendil-works/pi-roam/v1";
import { AttemptId, flowOf } from "@earendil-works/pi-roam/v1/auth";
import { ModelProvider, type ProviderTypeId } from "@earendil-works/pi-roam/v1/providers";
import { anthropicOAuth } from "./plugin.ts";

export const NAME = "Anthropic OAuth";
export const PROVIDER_TYPE = "anthropic-oauth" as ProviderTypeId;
export const messages = anthropicOAuth.messages({ en: {
  title: "Anthropic OAuth",
  signIn: "Sign in with Claude",
  finish: "Finish signing in with Claude to add this provider.",
} });

export const ClaudeProxy = anthropicOAuth.thing("provider", {
  implements: ModelProvider,
  version: 1,
  make: { atLeast: admin, for: "people" },
  input: obj({ attempt: AttemptId }),
  ticks: {},
});

export const ClaudeFlow = flowOf(ClaudeProxy);
