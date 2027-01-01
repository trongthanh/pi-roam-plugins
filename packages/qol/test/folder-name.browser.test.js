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

test("the folder shows on the new-session screen and under a session's composer, and opens the picker", { timeout: 60_000 }, async () => {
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
    await browser.escape();

    // In a session: the folder beside the icon under the composer, as much of it as the row has room for.
    const session = await things.makeWorkspace({ workspace: project, kind: "pi.sessions.session", name: "In a folder",
      input: { model: null, location: { kind: "folder", location: { machine: device, folder } } }, by: { kind: "person", person: page.as.person } }, ctx);
    await page.open(`/at/w/${session}?from=pi.coding.app`);
    const beside = "[data-composer-footer] [data-qol-footer-folder]";
    const shown = `document.querySelector('${beside}:not([hidden])')`;
    const apart = `document.querySelector('${beside}').getBoundingClientRect().left >= document.querySelector('[data-composer-footer] [data-sessions-location] svg').getBoundingClientRect().right`;
    const oneLine = `(() => { const row = document.querySelector('[data-composer-footer]'); const tops = Array.from(row.children, (part) => part.getBoundingClientRect()).filter((box) => box.width > 0);
      return tops.every((box) => box.top < tops[0].bottom) && row.scrollWidth <= row.clientWidth + 1; })()`;
    await browser.wait(`${shown}?.textContent.endsWith('a-rather-long-client-name/agentic-reel')`);
    assert.ok(await browser.evaluate(oneLine));
    assert.ok(await browser.evaluate(apart));
    if (process.env.SHOT) await browser.screenshot(`${process.env.SHOT}-footer.png`);
    await browser.size({ width: 800, height: 800, phone: false });
    await browser.wait(`${shown}?.textContent.includes('…')`);
    assert.ok(await browser.evaluate(oneLine));
    if (process.env.SHOT) await browser.screenshot(`${process.env.SHOT}-footer-narrow.png`);
    await browser.size(PHONE);
    await browser.wait(`document.querySelector('${beside}')?.getClientRects().length === 0`);
    if (process.env.SHOT) await browser.screenshot(`${process.env.SHOT}-footer-phone.png`);
    await browser.size(DESKTOP);
    await browser.wait(`${shown}?.getClientRects().length`);
    await browser.click(beside);
    await browser.wait(`document.querySelector('[role=dialog] input, [role=dialog] [role=combobox]')`);
    assert.deepEqual(browser.errors, []);
  } finally {
    await page.close(BACKGROUND_CONTEXT);
  }
});
