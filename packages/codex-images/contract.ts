import { admin, method, obj, oneOf, str, viewer } from "@earendil-works/pi-roam/v1";
import { AttemptId, flowOf } from "@earendil-works/pi-roam/v1/auth";
import { codexImages } from "./plugin.ts";

export const messages = codexImages.messages({
  en: {
    read: "Read",
    manage: "Manage image sign-in",
    account: "Codex Images",
    signIn: "Sign in with ChatGPT",
    finish: "Sign in with ChatGPT to add Codex Images.",
    connected: "Signed in · Images only",
    reconnect: "Sign in again to continue generating images.",
    generating: "Generating an image with Codex Images",
    generated: "Generated an image",
    showing: "Opening the saved image",
    shown: "Saved image",
    use: "Generate images using the workspace's ChatGPT subscription",
  },
});

/** A Codex sign-in for images only. Intentionally does not implement the ModelProvider interface. */
export const ImageAccount = codexImages.thing("account", {
  version: 1,
  override: true,
  make: { atLeast: admin, for: "people" },
  input: obj({ attempt: AttemptId }),
  state: { status: oneOf("signed-in", "sign-in-again") },
  methods: {
    authorize: method(obj({}), str()),
    signInAgain: method(obj({ attempt: AttemptId })),
  },
  ticks: {
    read: { label: messages.message("read"), gives: ["status"], atLeast: viewer },
    use: { label: messages.message("use"), gives: ["authorize"], atLeast: viewer, for: "agents" },
    manage: { label: messages.message("manage"), gives: ["read", "signInAgain"], atLeast: admin, for: "people" },
  },
});

export const ImageFlow = flowOf(ImageAccount);
