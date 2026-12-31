import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT, withAbortSignal } from "@earendil-works/pi-roam/v1";
import { DESKTOP, openPage, owner, thingsStore } from "@earendil-works/pi-roam/v1/testing";

const PNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jP0sAAAAASUVORK5CYII=";
const editor = "[data-message][contenteditable]";

async function paste(browser, name) {
  await browser.evaluate(`(() => {
    const editor = document.querySelector(${JSON.stringify(editor)});
    editor.focus();
    const range = document.createRange();
    range.selectNodeContents(editor);
    range.collapse(false);
    getSelection().removeAllRanges();
    getSelection().addRange(range);
    const bytes = Uint8Array.from(atob(${JSON.stringify(PNG)}), c => c.charCodeAt(0));
    const clipboardData = new DataTransfer();
    clipboardData.items.add(new File([bytes], ${JSON.stringify(name)}, { type: 'image/png' }));
    editor.dispatchEvent(new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }));
  })()`);
}

test("ordered draft previews and badge clicks work in the real composer", { timeout: 60_000 }, async () => {
  const ctx = withAbortSignal(AbortSignal.timeout(50_000), BACKGROUND_CONTEXT);
  const page = await openPage({
    plugins: [fileURLToPath(new URL("../", import.meta.url))],
    as: owner,
    viewport: DESKTOP,
    ownServer: "Tests a start draft and an upload in an isolated session",
  }, ctx);
  const { browser } = page;
  try {
    await page.open("/?app=pi.coding.app");
    await browser.wait(`document.querySelector('[data-qol-image-anchor]')`);
    await paste(browser, "first.png");
    await browser.wait(`document.querySelector('[data-qol-draft-images] img')?.naturalWidth === 1`);
    await paste(browser, "second.png");
    await browser.wait(`document.querySelectorAll('[data-qol-draft-images] img').length === 2`);
    assert.deepEqual(await browser.evaluate(`Array.from(document.querySelectorAll('[data-qol-draft-images] button'), b => b.title)`),
      ["first.png", "second.png"]);
    assert.ok(await browser.evaluate(`document.querySelector('[data-qol-draft-images]').getBoundingClientRect().bottom <=
      document.querySelector('[data-composer-field]').getBoundingClientRect().top`), "thumbnails sit above the input");
    await browser.click('[data-message] [data-chip-id]:last-of-type');
    await browser.wait(`document.querySelector('dialog[open] img')?.alt === 'second.png'`);
    await browser.escape();
    await browser.wait(`!document.querySelector('dialog[open]')`);

    const things = await thingsStore(page.server.host, ctx);
    const workspace = await things.makeWorkspace({
      workspace: things.pi,
      kind: "pi.sessions.session",
      name: "Image attachment test",
      input: { model: null, location: null },
      by: { kind: "person", person: page.as.person },
    }, ctx);
    await page.open(`/at/w/${workspace}?from=pi.coding.app`);
    await browser.wait(`document.querySelector('[data-composer-attach]') && document.querySelector('[data-qol-image-anchor]')`);
    const picked = resolve(page.server.home, "picked.png");
    await writeFile(picked, Buffer.from(PNG, "base64"));
    const { root } = await browser.call("DOM.getDocument");
    const { nodeId } = await browser.call("DOM.querySelector", {
      nodeId: root.nodeId, selector: '[data-composer] input[type="file"]',
    });
    await browser.call("DOM.setFileInputFiles", { nodeId, files: [picked] });
    await browser.wait(`document.querySelector('[data-message] [data-file-chip="place"]') &&
      document.querySelector('[data-qol-draft-images] img')?.naturalWidth === 1`);
    await browser.click('[data-message] [data-chip-id]');
    await browser.wait(`location.href.includes('pi.files.file') && document.querySelector('[data-files-image]')?.naturalWidth === 1`);
    assert.deepEqual(browser.errors, []);
  } finally {
    await page.close(BACKGROUND_CONTEXT);
  }
});
