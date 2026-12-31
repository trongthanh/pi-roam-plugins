import assert from "node:assert/strict";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT, withAbortSignal } from "@earendil-works/pi-roam/v1";
import { Browser, DESKTOP, openPage, owner, PHONE, thingsStore } from "@earendil-works/pi-roam/v1/testing";

import { DraftStore } from "../draft-sync.server.ts";

const PNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jP0sAAAAASUVORK5CYII=";
const field = "[data-message][contenteditable]";
// The editor puts zero-width spaces beside chips.
const words = `(document.querySelector('${field}')?.innerText ?? '').replace(/[\\u200b\\ufeff]/g, '').trim()`;
const live = `document.querySelector('[data-qol-draft-sync="live"]')`;

const attach = (browser) => browser.evaluate(`(() => {
  const editor = document.querySelector('${field}');
  editor.focus();
  const clipboardData = new DataTransfer();
  clipboardData.items.add(new File([Uint8Array.from(atob('${PNG}'), c => c.charCodeAt(0))], 'phone.png', { type: 'image/png' }));
  editor.dispatchEvent(new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }));
})()`);
const typeAtEnd = async (browser, text) => {
  await browser.evaluate(`(() => { document.querySelector('${field}').focus(); getSelection().selectAllChildren(document.querySelector('${field}')); getSelection().collapseToEnd(); })()`);
  await browser.call("Input.insertText", { text });
};

test("a draft and its image follow the person between a phone and a desktop", { timeout: 110_000 }, async () => {
  const ctx = withAbortSignal(AbortSignal.timeout(100_000), BACKGROUND_CONTEXT);
  const page = await openPage({ plugins: [fileURLToPath(new URL("../", import.meta.url))], as: owner, viewport: DESKTOP,
    ownServer: "Two devices share one person's draft" }, ctx);
  const desktop = page.browser;
  const phone = await Browser.start();
  try {
    const things = await thingsStore(page.server.host, ctx);
    const make = (name) => things.makeWorkspace({ workspace: things.pi, kind: "pi.sessions.session", name,
      input: { model: null, location: null }, by: { kind: "person", person: page.as.person } }, ctx);
    const session = await make("Shared draft");
    const second = await make("Another session");
    const path = `/at/w/${session}?from=pi.coding.app`;
    // The phone signs in as the same person, with browser storage of its own.
    await page.open("/_pi-roam/signed-in");
    const token = await desktop.evaluate(`localStorage.getItem('pi.sign-in')`);
    await phone.open(`${page.origin}/_pi-roam/signed-in`);
    await phone.evaluate(`localStorage.setItem('pi.sign-in', ${JSON.stringify(token)})`);
    await phone.size(PHONE);
    await phone.open(page.origin + path);
    await phone.wait(live);

    // Attached on the phone before the desktop opens the session.
    await attach(phone);
    await phone.wait(`document.querySelector('${field} [data-file-chip="place"]')`);
    await page.open(path);
    await desktop.wait(`document.querySelector('${field} [data-file-chip="place"]') &&
      document.querySelector('[data-qol-draft-images] img')?.naturalWidth === 1`);

    // Continued on the desktop, then on the phone, both open.
    await typeAtEnd(desktop, " what is this?");
    await phone.wait(`${words}.endsWith('what is this?')`);
    await typeAtEnd(phone, " Thanks 👍");
    await desktop.wait(`${words}.endsWith('what is this? Thanks 👍')`);
    assert.equal(await desktop.evaluate(`document.querySelectorAll('${field} [data-chip-id]').length`), 1);

    // Another session has a draft of its own.
    await page.open(`/at/w/${second}?from=pi.coding.app`);
    await desktop.wait(live);
    assert.equal(await desktop.evaluate(words), "");
    await page.open(path);
    await desktop.wait(`${words}.endsWith('Thanks 👍')`);

    // Typing on both within the same moment keeps both.
    await Promise.all([typeAtEnd(desktop, " DESK"), typeAtEnd(phone, " PHONE")]);
    const both = `${words}.includes('DESK') && ${words}.includes('PHONE')`;
    await Promise.all([desktop.wait(both), phone.wait(both)]);
    await phone.wait(`${words} === ${JSON.stringify(await desktop.evaluate(words))}`);

    // Closed on the phone, emptied on the desktop: the phone's stored copy is old, not an edit.
    await phone.open("about:blank");
    await desktop.evaluate(`(() => { const f = document.querySelector('${field}'); f.focus(); getSelection().selectAllChildren(f); document.execCommand('delete'); })()`);
    await desktop.wait(`!document.querySelector('${field} [data-chip-id]') && ${words} === ''`);
    await new Promise((done) => setTimeout(done, 500));
    await phone.open(page.origin + path);
    await phone.wait(`${live} && document.querySelector('${field}') && ${words} === '' && !document.querySelector('${field} [data-chip-id]')`);

    // Leaving the session right after typing still saves it.
    await desktop.evaluate(`(() => { document.querySelector('${field}').focus(); document.execCommand('insertText', false, 'last words');
      document.querySelector('a[href*="${second}"]').click(); })()`);
    await phone.wait(`${words} === 'last words'`);

    // Sending on the phone empties the desktop.
    await page.open(path);
    await desktop.wait(`${words} === 'last words'`);
    await phone.click('[data-composer-send]');
    await desktop.wait(`${words} === '' && document.querySelector('[data-transcript]').innerText.includes('last words')`);

    // Deleted for good, the session takes its drafts with it.
    const store = await page.server.host.get(DraftStore, {}, ctx);
    const conversation = await desktop.evaluate(`document.querySelector('[data-transcript]').dataset.transcript`);
    // A save over "never saved" is refused while there is a row.
    const gone = async () => await store.save({ person: page.as.person, session, conversation, over: "", text: "[]" }, ctx) !== null;
    assert.equal(await gone(), false);
    await phone.open("about:blank");
    await page.open("/");
    await things.removeWorkspace({ workspace: session }, ctx);
    while (!await gone()) await new Promise((done) => setTimeout(done, 50));
    assert.deepEqual([...desktop.errors, ...phone.errors], []);
  } finally {
    await phone.close();
    await page.close(BACKGROUND_CONTEXT);
  }
});
