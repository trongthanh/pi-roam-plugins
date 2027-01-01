import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { OneThing } from "@earendil-works/pi-roam/v1/server";
import { TEST_MODEL_PROVIDER, type TestHarness, testHarness, testServer, thingsStore } from "@earendil-works/pi-roam/v1/testing";
import { fauxAssistantMessage, fauxText, fauxToolCall } from "@earendil-works/pi-roam/v1/worker";
import { findChrome } from "../chrome.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const skip = (await findChrome()) === undefined ? "no Chrome on this machine" : false;

/** What a script answered an agent. */
async function script(h: TestHarness, code: string): Promise<string> {
  h.respond([
    fauxAssistantMessage([fauxToolCall("codemode", { code })], { stopReason: "toolUse" }),
    fauxAssistantMessage([fauxText("Done.")]),
  ]);
  assert.equal((await h.ask("Go on.", context)).status, "done");
  return h.results().at(-1)!.text;
}

test("an agent works the browser from a script, while it may work on this device", { skip, timeout: 120_000 }, async () => {
  const site = createServer((_request, response) => response.setHeader("content-type", "text/html").end(
    `<title>Form</title><input aria-label="Name" oninput="document.title = this.value"><button onclick="document.title += '!'">Send</button>`));
  await new Promise<void>((done) => site.listen(0, "127.0.0.1", done));
  const url = `http://127.0.0.1:${(site.address() as AddressInfo).port}/`;
  const t = await testServer({ plugins: [ROOT, TEST_MODEL_PROVIDER] }, context);
  let h: TestHarness | undefined;
  try {
    h = await testHarness(t, { plugins: [ROOT] }, context);
    const answer = await script(h, `
      const b = (name, args) => tools["trongthanh__browser__tools__" + name](args);
      const { tab } = await b("open", { to: ${JSON.stringify(url)} });
      const { text } = await b("read", { tab });
      const uid = (words) => /uid=(\\S+)/.exec(text.split("\\n").find((line) => line.includes(words)))[1];
      await b("type", { tab, uid: uid("Name"), text: "Ann" });
      const { title } = await b("click", { tab, uid: uid("Send") });
      const shot = await b("screenshot", { tab });
      const refused = await b("click", { tab, uid: "9_9" }).catch((error) => String(error));
      await b("close", { tab });
      return { title, image: shot.image.type, refused };`);
    assert.match(answer, /"title": ?"Ann!"/);
    assert.match(answer, /"image": ?"image"/);
    assert.match(answer, /read the tab again/);

    // Taken off This device, the agents lose the accounts with it.
    const things = await thingsStore(t.host, context);
    const device = (await t.host.get(OneThing, { kind: ThisDevice.name }, context)).thing.value!;
    await things.setRole({ workspace: h.workspace, thing: device, party: { kind: "agent", session: h.session }, role: "none",
      source: { kind: "manual" }, by: { kind: "plugin", plugin: "pi.testing" } } as never, context);
    const refusal = await script(h, `return await tools.trongthanh__browser__tools__tabs({}).catch((error) => "refused: " + error);`);
    assert.match(refusal, /refused: /);
  } finally {
    await h?.close(context);
    await t.close(context);
    site.close();
  }
});
