import { randomUUID } from "node:crypto";
import { agentTool, type Context, type JsonObject, contribute, defineFacet, described, obj, oneOf, opt, str, withTicks } from "@earendil-works/pi-roam/v1";
import { conversationKey } from "@earendil-works/pi-roam/v1/harness";
import { type ExecutionEnv, type ConversationId, WorkerRuntime } from "@earendil-works/pi-roam/v1/worker";
import { MachineUploads } from "@earendil-works/pi-roam/v1/worker/environments";
import { answered, defineTool, SessionHarness, thingHarness } from "@earendil-works/pi-roam/v1/worker/harness";
import { type Background, requestImage } from "./codex-request.ts";
import { ImageAccount } from "./contract.ts";
import { codexImages } from "./plugin.ts";

const resultSchema = obj({ path: str(), mimeType: str(), machine: opt(str()) });
const fields = {
  prompt: described(str({ min: 1, max: 32000 }), "The image-generation prompt."),
  background: opt(described(oneOf("auto", "opaque", "transparent"), "Set transparent for a PNG with alpha; default opaque.")),
};
const description = "Generate one PNG using OpenAI Codex subscription OAuth, not Radius or API billing. Only call on an explicit user request. May consume ChatGPT quota. Use code mode with a 320000 ms timeout. Never retry automatically. The saved image appears on a chat card with an Open in side panel button; don't call read just to display it.";

export default defineFacet((host) => {
  contribute(host, codexImages.id("image-part"), (self) => {
    const session = self.registry(WorkerRuntime).value.session;
    const uploads = self.registry(MachineUploads);
    const harness = self.registry(SessionHarness);
    const machineOf = async (conversation: ConversationId, context: Context) =>
      (await harness.value?.location(conversationKey(conversation), context))?.machine;
    async function folderFor(env: ExecutionEnv, context: Context) {
      return written(await env.joinPath([await uploads.value.folder(env, context), session], context));
    }

    async function generate(
      args: { prompt: string; background?: Background }, env: ExecutionEnv | undefined, machine: string | undefined,
      authorize: () => Promise<string>, context: Context,
    ) {
      if (!env) throw new Error("Codex Images needs a workspace machine to save the image.");
      const folder = await folderFor(env, context);
      written(await env.createDir(folder, { recursive: true }, context));
      const path = written(await env.joinPath([folder, `${randomUUID()}-codex-image.png`], context));
      const token = await authorize();
      const deadline = AbortSignal.timeout(300_000);
      const signal = context.abortSignal ? AbortSignal.any([deadline, context.abortSignal]) : deadline;
      const png = await requestImage(args, token, signal);
      const saved = await env.writeFile(path, png, context);
      if (!saved.ok) throw new Error("The image was generated, but Roam could not save it to uploads. No generation retry was made.");
      return answered(result(path, machine));
    }

    function showTool(verify: () => void) {
      return defineTool({
        name: agentTool(ImageAccount.name, "show"), scope: "main", replay: "safe",
        description: "Show an existing Codex Images PNG from this session's uploads on a chat card. No generation or quota use.",
        parameters: obj({ file: described(str({ pattern: "^[a-f0-9-]{36}-codex-image\\.png$" }), "The generated PNG's filename, without any folder.") }),
        structuredOutputSchema: resultSchema,
        subject: (_args, outcome) => subject(outcome?.structuredOutput),
        execute: async ({ file }, api, context) => {
          verify();
          const env = api.env;
          if (!env) throw new Error("No workspace machine to read the image from.");
          const path = written(await env.joinPath([await folderFor(env, context), file], context));
          const info = await env.fileInfo(path, context);
          if (!info.ok || info.value.kind !== "file") throw new Error("That image is not in this session's uploads on the current machine.");
          return answered(result(path, await machineOf(api.conversationId, context)));
        },
      });
    }

    thingHarness(self, ImageAccount, (things) => {
      const enabled = things.at(-1);
      if (!enabled || !enabled.granted.has("use")) return {};
      const getUse = () => {
        const use = enabled.ref.state.value.kind === "live" ? withTicks(enabled.ref, "use") : undefined;
        if (!use) throw new Error("Codex Images is no longer enabled here.");
        return use;
      };
      return {
        description: "Codex Images: generate and display PNGs in chat using the image-only ChatGPT subscription sign-in.",
        tools: [defineTool({
          name: agentTool(ImageAccount.name, "generate"), scope: "main", replay: "unsafe", description,
          parameters: obj(fields), structuredOutputSchema: resultSchema,
          subject: (_args, outcome) => subject(outcome?.structuredOutput),
          execute: async (args, api, context) => {
            getUse();
            return generate(args, api.env, await machineOf(api.conversationId, context), () => getUse().authorize({}, context), context);
          },
        }), showTool(getUse)],
      };
    });
  });
});

function result(path: string, machine: string | undefined) {
  return { path, mimeType: "image/png", ...(machine ? { machine } : {}) };
}

function subject(value: unknown): JsonObject {
  if (value && typeof value === "object" && "path" in value && typeof value.path === "string") {
    return { path: value.path, machine: "machine" in value && typeof value.machine === "string" ? value.machine : null };
  }
  return {};
}

function written<T>(result: { ok: true; value: T } | { ok: false }): T {
  if (!result.ok) throw new Error("Cannot access the session uploads folder; no image request was sent.");
  return result.value;
}
