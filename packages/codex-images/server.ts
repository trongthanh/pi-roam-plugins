import {
  BACKGROUND_CONTEXT, bool, type Context, defineFacet, EpochMs, type IdOf, invalid, method, NO_TIME, obj,
  str, ThingId,
} from "@earendil-works/pi-roam/v1";
import { loadProvider, ServerRuntime, thingServer } from "@earendil-works/pi-roam/v1/server";
import { CredentialFlows, saveSignInCredential } from "@earendil-works/pi-roam/v1/server/auth";
import { authorizeStored, CredentialChange, type CredentialRow, piAiFlow, type StoredCredential } from "@earendil-works/pi-roam/v1/server/providers";
import { Secrets } from "@earendil-works/pi-roam/v1/server/secrets";
import { ImageAccount, ImageFlow, messages } from "./contract.ts";
import { codexImages } from "./plugin.ts";

const Empty = { token: "", failedAt: NO_TIME, holder: "" };
const Login = codexImages.thingValue(ImageAccount, "login", {
  version: 1,
  schema: obj({ token: str(), failedAt: EpochMs, holder: str() }),
  empty: Empty,
});
const WriteAfterRefresh = codexImages.local("write-after-refresh", {
  version: 1,
  params: {},
  members: { settle: method(obj({ thing: ThingId, token: str(), change: CredentialChange }), bool()) },
});

async function codex() {
  const provider = await loadProvider("openai-codex");
  if (provider === undefined) throw new Error("This version of Pi Roam has no OpenAI Codex OAuth support.");
  return provider;
}

function validatedCredential(credential: unknown) {
  const c = credential as { type?: unknown; access?: unknown; refresh?: unknown; expires?: unknown } | null;
  if (c?.type !== "oauth" || typeof c.access !== "string" || !c.access || typeof c.refresh !== "string" || !c.refresh || typeof c.expires !== "number" || !Number.isFinite(c.expires)) {
    throw invalid("args", "Codex Images expected a Codex subscription sign-in.");
  }
  return { value: credential, metadata: null };
}

export default defineFacet((host, facet) => {
  facet.contribute(CredentialFlows, [piAiFlow(ImageFlow, { oauth: messages.message("signIn") }, codex)]);
  host.serve(WriteAfterRefresh, (_params, self) => ({
    settle: async ({ thing, token, change }, ctx) => {
      let written = false;
      await Login.at(self, thing as IdOf<typeof ImageAccount>).update((now) => {
        written = now.token === token;
        return written ? apply(now, change) : now;
      }, ctx);
      return written;
    },
  }));
  thingServer(host, ImageAccount, {
    values: [Login],
    making: async ({ thing, input, by }, ctx) => {
      if (by.kind !== "person" || !by.person) throw invalid("args", "A person must sign in to Codex Images.");
      const { token } = await saveSignInCredential({ thing, person: by.person, attempt: input.attempt, flow: ImageFlow, binding: "unbound" }, validatedCredential, ctx);
      await Login.start(thing, { ...Empty, token }, ctx);
    },
    implement: ({ thing, self, caller }) => {
      const login = Login.at(self, thing);
      const secrets = self.get(Secrets, {});
      const server = self.registry(ServerRuntime).value.host;
      const row: CredentialRow = {
        secrets, host: server,
        step: async <T>(decide: (stored: StoredCredential | undefined) => { change?: CredentialChange; answer: T }, context: Context) => {
          let result: { value: T } | undefined;
          await server.root((ctx) => login.update((now) => {
            const { change, answer } = decide(now.token ? { ...now, thing, method: "oauth" } : undefined);
            result = { value: answer };
            return change ? apply(now, change) : now;
          }, ctx), context);
          if (!result) throw new Error("Codex Images credential is not available.");
          return result.value;
        },
        settleLater: (token, change) => server.root(async (ctx) =>
          (await ctx.get(WriteAfterRefresh, {})).settle({ thing, token, change }, ctx), BACKGROUND_CONTEXT),
        models: async () => [],
      };
      return {
        status: () => self.derive([login.value], ([now]) => now.token && now.failedAt === NO_TIME ? "signed-in" as const : "sign-in-again" as const),
        authorize: async (_args, ctx) => {
          const current = login.value.value;
          if (!current.token) throw new Error("Sign in to Codex Images first.");
          const { auth } = await authorizeStored({ ...current, thing, method: "oauth" }, await codex(), row, ctx, ctx.abortSignal);
          if (!auth.apiKey || login.value.value.token !== current.token) throw new Error("The Codex Images sign-in changed; no image request was sent.");
          if (auth.baseUrl && auth.baseUrl.replace(/\/$/, "") !== "https://chatgpt.com/backend-api") throw new Error("Custom Codex endpoints are not supported.");
          return auth.apiKey;
        },
        signInAgain: async ({ attempt }, ctx) => {
          if (caller.kind !== "person" || !caller.person) throw invalid("args", "A person must sign in to Codex Images.");
          const { token } = await saveSignInCredential({ thing, person: caller.person, attempt, flow: ImageFlow, binding: "unbound" }, validatedCredential, ctx);
          let previous = "";
          await login.update((now) => { previous = now.token; return { ...Empty, token }; }, ctx);
          if (previous) await secrets.remove({ thing, token: previous }, ctx);
          return null;
        },
      };
    },
  });
});

function apply(now: { token: string; failedAt: EpochMs; holder: string }, change: CredentialChange) {
  return { token: now.token, failedAt: change.failedAt ?? now.failedAt, holder: change.holder ?? now.holder };
}
