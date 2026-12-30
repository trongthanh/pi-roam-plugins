import {
  arr, defineFacet, EpochMs, type JsonValue, method, NO_TIME, obj, str, ThingId, unknown,
  type IdOf, type Static,
} from "@earendil-works/pi-roam/v1";
import { DEFAULT_PROMPT_CACHE, ModelId, ModelInfo, type ModelsRefreshedAt, PromptCache } from "@earendil-works/pi-roam/v1/providers";
import { loadProvider, thingServer } from "@earendil-works/pi-roam/v1/server";
import { CredentialFlows, saveSignInCredential } from "@earendil-works/pi-roam/v1/server/auth";
import { ModelDefinitions, modelDefinition, modelInfo, ModelRows, modelRows, setPromptCache } from "@earendil-works/pi-roam/v1/server/providers";
import { Secrets, valueUnavailable, withSecret } from "@earendil-works/pi-roam/v1/server/secrets";
import { ClaudeFlow, ClaudeProxy, messages, NAME, PROVIDER_TYPE } from "./contract.ts";
import { anthropicOAuth } from "./plugin.ts";
import { authorizeClaude, ProxyHttpError, proxyKey, proxyModelIds, proxyOrigin } from "./proxy.ts";

const Catalog = arr(obj({ info: ModelInfo, definition: str() }));
const LoginValue = obj({ token: str(), origin: str(), checkedAt: EpochMs, catalog: Catalog });
const EMPTY = { token: "", origin: "", checkedAt: NO_TIME, catalog: [] };
const Login = anthropicOAuth.thingValue(ClaudeProxy, "login", { version: 1, schema: LoginValue, empty: EMPTY });
const Cache = anthropicOAuth.thingValue(ClaudeProxy, "prompt-cache", { version: 1, schema: PromptCache, empty: { ...DEFAULT_PROMPT_CACHE, warm: false } });
const Offered = anthropicOAuth.local("offered", {
  version: 1,
  params: { thing: ThingId },
  members: { rows: ModelRows, definition: method(obj({ model: ModelId }), unknown()) },
});

async function listModels(origin: string, key: string, signal?: AbortSignal): Promise<Static<typeof Catalog>> {
  const ids = await proxyModelIds(origin, key, signal);
  const anthropic = await loadProvider("anthropic");
  if (!anthropic) throw new Error("This version of Pi Roam has no Anthropic model catalog.");
  const seen = new Set<string>();
  return anthropic.getModels().flatMap((entry) => {
    if (entry.api !== "anthropic-messages" || !ids.has(entry.id) || seen.has(entry.id)) return [];
    seen.add(entry.id);
    // Keep Roam's known limits, vision, and thinking capabilities, never a model definition from the proxy.
    const model = { ...entry, headers: undefined, baseUrl: origin, provider: PROVIDER_TYPE };
    return [{ info: modelInfo(model), definition: JSON.stringify(modelDefinition(model)) }];
  });
}

export default defineFacet((host, facet) => {
  facet.contribute(CredentialFlows, [{
    flow: ClaudeFlow,
    methods: [{ method: "oauth", label: messages.message("signIn"), browser: true }],
    failures: "own",
    run: async (interaction) => {
      const origin = proxyOrigin(process.env.PI_ROAM_CLIPROXYAPI_ORIGIN ?? "http://127.0.0.1:8317");
      const key = proxyKey(await interaction.prompt({ type: "secret", message: `Enter the CLIProxyAPI inference key for ${origin}.` }));
      const managementKey = proxyKey(await interaction.prompt({ type: "secret", message: `Enter the CLIProxyAPI management key for ${origin}. It will not be saved.` }));
      if (key === managementKey) throw new Error("Use distinct management and inference keys.");
      await proxyModelIds(origin, key, interaction.signal);
      await authorizeClaude(origin, managementKey, interaction);
      return { origin, key };
    },
  }]);
  facet.contribute(ModelDefinitions, [{
    kind: ClaudeProxy.name,
    async definition(thing, model, ctx) {
      const offered = await ctx.get(Offered, { thing });
      return ((await offered.definition({ model }, ctx)) ?? undefined) as JsonValue | undefined;
    },
  }]);
  host.serve(Offered, ({ thing }, self) => {
    const login = Login.at(self, thing as IdOf<typeof ClaudeProxy>);
    return {
      rows: modelRows(self, self.derive([login.value], ([value]) => value.catalog.map(({ info }) => info))),
      definition: async ({ model }) => {
        const found = login.value.value.catalog.find(({ info }) => info.model === model);
        return found ? JSON.parse(found.definition) : null;
      },
    };
  });
  thingServer(host, ClaudeProxy, {
    policy: { restrict: {} },
    values: [Login, Cache],
    making: async ({ thing, input, by }, ctx) => {
      if (by.kind !== "person" || !by.person) throw new Error("A person must authorize Claude.");
      const { token, metadata } = await saveSignInCredential({ thing, person: by.person, attempt: input.attempt, flow: ClaudeFlow, binding: "unbound" },
        (credential) => prepare(credential, ctx.abortSignal), ctx);
      await Login.start(thing, { token, ...metadata }, ctx);
    },
    implement: ({ thing, self, caller }) => {
      const login = Login.at(self, thing);
      const cache = Cache.at(self, thing);
      const offered = self.get(Offered, { thing });
      const secrets = self.get(Secrets, {});
      return {
        info: self.derive([login.value], ([value]) => ({
          providerType: PROVIDER_TYPE, providerName: NAME, method: "oauth" as const,
          status: value.token ? "signedIn" as const : "signInAgain" as const,
          catalog: { kind: "listed" as const },
        })),
        models: self.list("models", offered.rows).value,
        modelsRefreshedAt: self.derive([login.value], ([{ checkedAt }]): ModelsRefreshedAt => checkedAt
          ? { kind: "refreshed" as const, at: checkedAt } : { kind: "never" as const }),
        promptCache: cache.value,
        setPromptCache: (change, ctx) => setPromptCache(cache, change, ctx),
        authorize: async ({ model }, ctx) => {
          const current = login.value.value;
          if (!current.token) throw new Error("Sign in with Claude first.");
          let key: string;
          try {
            key = await withSecret(secrets, { thing, token: current.token }, readKey, ctx);
          } catch (error) {
            if (valueUnavailable(error)) throw new Error("The CLIProxyAPI key is unavailable. Sign in again.");
            throw error;
          }
          if (login.value.value.token !== current.token ||
              (model !== undefined && !login.value.value.catalog.some(({ info }) => info.model === model))) {
            throw new Error("The provider changed or no longer offers this model. Select a model and try again.");
          }
          return { auth: { apiKey: key, baseUrl: current.origin }, source: "CLIProxyAPI" };
        },
        refreshModels: async (_args, ctx) => {
          const { token, origin, checkedAt } = login.value.value;
          if (!token) throw new Error("Sign in with Claude first.");
          let catalog: Static<typeof Catalog>;
          try {
            catalog = await withSecret(secrets, { thing, token }, (bytes) => listModels(origin, readKey(bytes), ctx.abortSignal), ctx);
          } catch (error) {
            if (valueUnavailable(error) || (error instanceof ProxyHttpError && [401, 403].includes(error.status))) {
              throw new Error("CLIProxyAPI did not accept the saved inference key. Sign in again.");
            }
            throw error;
          }
          await login.update((now) => now.token === token && now.checkedAt === checkedAt
            ? { ...now, checkedAt: asEpoch(), catalog } : now, ctx);
          return null;
        },
        signInAgain: async ({ attempt }, ctx) => {
          if (caller.kind !== "person" || !caller.person) throw new Error("A person must authorize Claude.");
          const previous = login.value.value;
          const { token, metadata } = await saveSignInCredential({ thing, person: caller.person, attempt, flow: ClaudeFlow, binding: "unbound" },
            (credential) => prepare(credential, ctx.abortSignal, previous.origin), ctx);
          let selected = false;
          await login.update((now) => {
            selected = now.token === previous.token;
            return selected ? { token, ...metadata } : now;
          }, ctx);
          const discard = selected ? previous.token : token;
          if (discard) await secrets.remove({ thing, token: discard }, ctx);
          if (!selected) throw new Error("The provider was signed in again meanwhile. No changes were made.");
          return null;
        },
      };
    },
  });
});

function asEpoch(): EpochMs { return Date.now() as EpochMs; }

async function prepare(raw: unknown, signal?: AbortSignal, expectedOrigin?: string) {
  if (!raw || typeof raw !== "object" || !("key" in raw) || !("origin" in raw) || typeof raw.origin !== "string") {
    throw new Error("Finish a CLIProxyAPI sign-in first.");
  }
  const key = proxyKey(raw.key);
  const origin = proxyOrigin(raw.origin);
  if (expectedOrigin && expectedOrigin !== origin) throw new Error("The proxy origin changed. Add a new Anthropic OAuth provider for it.");
  const catalog = await listModels(origin, key, signal);
  if (!catalog.length) throw new Error("No Claude model IDs match this version of Pi Roam's catalog. Check CLIProxyAPI's model list and avoid renamed aliases.");
  return { value: key, metadata: { origin, catalog, checkedAt: asEpoch() } };
}

function readKey(bytes: Uint8Array): string {
  return proxyKey(JSON.parse(new TextDecoder().decode(bytes)));
}
