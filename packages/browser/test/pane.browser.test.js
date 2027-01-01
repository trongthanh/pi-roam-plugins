import assert from "node:assert/strict";
import { createServer } from "node:http";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT, withAbortSignal } from "@earendil-works/pi-roam/v1";
import { DESKTOP, openPage, owner, person, PHONE, thingsStore } from "@earendil-works/pi-roam/v1/testing";

const SITE = `<title>Shop</title><body style="margin:0;background:rgb(0,128,0)">
  <input id="q" style="position:absolute;left:20px;top:20px;width:200px;height:30px">
  <select id="s" style="position:absolute;left:20px;top:80px;width:200px;height:30px"><option>Small<option>Large</select>
  <button onclick="confirm('Buy it?') && (document.title = 'Bought')" style="position:absolute;left:20px;top:140px;width:200px;height:30px">Buy</button>
  <script>q.oninput = () => document.title = q.value; s.onchange = () => document.title = s.value;</script>`;
const plugins = [fileURLToPath(new URL("../", import.meta.url))];
const canvas = "[data-browser-page]";
const address = "document.querySelector('[data-browser-address]')";
const shots = process.env.SHOTS;

async function openPane(page, viewport, ctx) {
  const things = await thingsStore(page.server.host, ctx);
  const session = await things.makeWorkspace({ workspace: things.pi, kind: "pi.sessions.session", name: "Browsing",
    input: { model: null, location: null }, by: { kind: "person", person: page.as.person } }, ctx);
  await page.browser.size(viewport);
  await page.open(`/w/${things.pi}/${session}/-/~side/trongthanh.browser.pane?app=pi.coding.app`);
}

/** Presses the page shown in the pane, at its own pixels. */
async function press(browser, x, y) {
  const box = await browser.box(canvas);
  for (const type of ["mouseMoved", "mousePressed", "mouseReleased"]) {
    await browser.call("Input.dispatchMouseEvent", { type, x: box.x + x, y: box.y + y, button: type === "mouseMoved" ? "none" : "left", clickCount: type === "mouseMoved" ? 0 : 1 });
  }
}

test("the pane browses a site", { timeout: 120_000 }, async () => {
  const ctx = withAbortSignal(AbortSignal.timeout(110_000), BACKGROUND_CONTEXT);
  const site = createServer((_request, response) => response.setHeader("content-type", "text/html").end(SITE));
  await new Promise((done) => site.listen(0, "127.0.0.1", done));
  const url = `127.0.0.1:${site.address().port}`;
  const page = await openPage({ plugins, as: owner, viewport: DESKTOP, ownServer: "The browser runs as long as its server" }, ctx);
  const { browser } = page;
  const title = (text) => browser.wait(`document.querySelector('[data-browser-pane]').dataset.title === ${JSON.stringify(text)}`);
  try {
    await openPane(page, DESKTOP, ctx);
    await browser.wait(`document.querySelector('[data-browser-pane="running"] ${canvas}[data-drawn]')`);
    if (shots) await browser.screenshot(`${shots}/new-tab.png`);

    await browser.evaluate(`${address}.focus()`);
    await browser.call("Input.insertText", { text: url });
    await browser.enter();
    await title("Shop");
    await browser.wait(`${address}.value === 'http://${url}/'`);
    // The site's own green, sharp and filling the pane.
    await browser.wait(`(() => { const c = document.querySelector('${canvas}'); const [r, g] = c.getContext('2d').getImageData(c.width - 9, c.height - 9, 1, 1).data;
      const box = c.getBoundingClientRect(); const area = c.parentElement;
      return r < 20 && g > 110 && Math.abs(box.width - area.clientWidth) < 2 && Math.abs(box.height - area.clientHeight) < 2 && c.width >= 2 * area.clientWidth - 2; })()`);
    // Edge to edge: nothing of the session's area around it.
    await browser.wait(`document.querySelector('[data-browser-pane]').getBoundingClientRect().right === innerWidth && document.querySelector('${canvas}').getBoundingClientRect().right >= innerWidth - 1`);
    await new Promise((done) => setTimeout(done, 500));

    await press(browser, 60, 35);
    await browser.wait("document.activeElement.matches('[data-browser-input]')");
    for (const key of ["h", "i"]) {
      await browser.call("Input.dispatchKeyEvent", { type: "keyDown", key, text: key });
      await browser.call("Input.dispatchKeyEvent", { type: "keyUp", key });
    }
    await title("hi");
    // An input method: shown as it is composed, then corrected.
    await browser.call("Input.imeSetComposition", { text: "viet", selectionStart: 4, selectionEnd: 4 });
    await title("hiviet");
    await browser.call("Input.insertText", { text: "việt" });
    await title("hiviệt");
    await browser.call("Input.dispatchKeyEvent", { type: "rawKeyDown", key: "Backspace", code: "Backspace", windowsVirtualKeyCode: 8 });
    await title("hiviệ");
    await browser.evaluate(`(() => { const clipboardData = new DataTransfer(); clipboardData.setData('text/plain', ' pasted');
      document.activeElement.dispatchEvent(new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true })); })()`);
    await title("hiviệ pasted");

    await press(browser, 60, 95);
    await browser.wait("document.querySelectorAll('[data-browser-choices] [role=option]').length === 2");
    if (shots) await browser.screenshot(`${shots}/choices.png`);
    await browser.click("[data-browser-choices] [role=option][aria-selected=false]");
    await title("Large");

    await press(browser, 60, 155);
    await browser.wait("document.querySelector('[data-browser-dialog=confirm]')?.innerText.includes('Buy it?')");
    if (shots) await browser.screenshot(`${shots}/dialog.png`);
    await browser.click("[data-browser-dialog] [type=submit]");
    await title("Bought");

    await browser.click("button[aria-label='New tab']");
    await browser.wait("document.querySelectorAll('[data-browser-tab]').length === 2");
    await browser.wait(`document.activeElement === ${address}`);
    await new Promise((done) => setTimeout(done, 500));
    if (shots) await browser.screenshot(`${shots}/tabs.png`);
    await browser.click("[data-browser-tab]");
    await title("Bought");

    // On a phone the same tab shows, laid out for its width.
    await openPane(page, PHONE, ctx);
    await browser.wait(`document.querySelector('${canvas}[data-drawn]') && Math.abs(document.querySelector('${canvas}').getBoundingClientRect().width - document.querySelector('${canvas}').parentElement.clientWidth) < 2`);
    await title("Bought");
    if (shots) await browser.screenshot(`${shots}/phone.png`);
    assert.deepEqual(browser.errors, []);
  } finally {
    await page.close(BACKGROUND_CONTEXT);
    site.close();
  }
});

test("someone who isn't an owner can't open the browser", { timeout: 60_000 }, async () => {
  const ctx = withAbortSignal(AbortSignal.timeout(50_000), BACKGROUND_CONTEXT);
  const editor = async (server, context) => person(server, { name: "Ben", in: [(await thingsStore(server.host, context)).pi] }, context);
  const page = await openPage({ plugins, as: editor, viewport: DESKTOP, ownServer: "The browser runs as long as its server" }, ctx);
  try {
    await openPane(page, DESKTOP, ctx);
    await page.browser.wait("document.querySelector('[data-browser-refused]')?.innerText.trim()");
    assert.equal(await page.browser.evaluate("document.querySelector('[data-browser-page]')"), null);
  } finally {
    await page.close(BACKGROUND_CONTEXT);
  }
});
