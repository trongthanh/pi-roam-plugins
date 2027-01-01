import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT, withAbortSignal } from "@earendil-works/pi-roam/v1";
import { ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { OneThing } from "@earendil-works/pi-roam/v1/server";
import { DESKTOP, openPage, owner, PHONE, thingsStore } from "@earendil-works/pi-roam/v1/testing";

const name = "[data-coding-start-change-folder] [data-qol-start-folder]";

test("the new-session screen names the project's folder and still opens the picker", { timeout: 60_000 }, async () => {
  const ctx = withAbortSignal(AbortSignal.timeout(50_000), BACKGROUND_CONTEXT);
  const page = await openPage({ plugins: [fileURLToPath(new URL("../", import.meta.url))], as: owner, viewport: DESKTOP,
    ownServer: "Makes a project in a folder of its own" }, ctx);
  const { browser } = page;
  try {
    const folder = join(page.server.home, "code", "clients", "a-rather-long-client-name", "agentic-reel");
    mkdirSync(folder, { recursive: true });
    const things = await thingsStore(page.server.host, ctx);
    const device = await page.server.host.root(async (root) => (await root.get(OneThing, { kind: ThisDevice.name })).thing.value, ctx);
    const project = await things.makeWorkspace({ workspace: things.pi, kind: "pi.coding.project", name: "Agentic Reel",
      input: { machine: device, folder }, by: { kind: "person", person: page.as.person } }, ctx);
    await page.open(`/at/w/${project}?from=pi.coding.app`);
    await browser.wait(`document.querySelector('${name}')`);
    assert.match(await browser.text(name), /…[/\\]agentic-reel$/);
    assert.ok((await browser.text(name)).length <= 32);
    assert.match(await browser.evaluate(`document.querySelector('${name}').dataset.qolStartFolder`), /a-rather-long-client-name[/\\]agentic-reel$/);
    // Pi Roam's own words take no room, and the name has the size they had.
    assert.ok(await browser.evaluate(`(() => { const button = document.querySelector('${name}').parentElement;
      const own = document.createRange(); own.selectNode(Array.from(button.childNodes).find((node) => node.nodeType === 3));
      return own.getBoundingClientRect().width < 1 && parseFloat(getComputedStyle(document.querySelector('${name}')).fontSize) > 10; })()`));
    if (process.env.SHOT) await browser.screenshot(`${process.env.SHOT}-desktop.png`);
    await browser.size(PHONE);
    await browser.settled("[data-coding-start-change-folder]");
    if (process.env.SHOT) await browser.screenshot(`${process.env.SHOT}-phone.png`);
    await browser.size(DESKTOP);
    await browser.click("[data-coding-start-change-folder]");
    await browser.wait(`document.querySelector('[role=dialog] input, [role=dialog] [role=combobox]')`);
    if (process.env.SHOT) await browser.screenshot(`${process.env.SHOT}-picker.png`);
    assert.deepEqual(browser.errors, []);
  } finally {
    await page.close(BACKGROUND_CONTEXT);
  }
});
