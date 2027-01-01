import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { type Agent, agentOf } from "../agent.ts";
import { Browser } from "../browser.ts";
import { findChrome } from "../chrome.ts";
import type { ServerMessage, ViewerMessage } from "../protocol.ts";

const skip = (await findChrome()) === undefined ? "no Chrome on this machine" : false;
const PAGES: Record<string, string> = {
  "/shop": `<title>Shop</title><h1>Tea <b>shop</b></h1><p>Fresh leaves from <a href="/da-lat">Da Lat</a> daily.</p>
    <label>Name <input id="name" value="old"></label>
    <label>Password <input type="password" value="hunter2"></label>
    <label>Day <input id="day" type="date"></label>
    <label>Size <select id="size"><option value="s">Small<option value="l">Large<option disabled>Huge</select></label>
    <label><input id="gift" type="checkbox"> Gift</label>
    <div id="note" contenteditable aria-label="Note">hi</div>
    <label>Receipt <input id="file" type="file"></label>
    <button id="late" disabled onclick="document.title = 'late hit'">Late</button>
    <button onclick="document.title = 'bought ' + confirm('Buy it?')">Buy</button>
    <button onclick="document.title = 'menu'" onmouseenter="menu.hidden = false">Menu</button><div id="menu" hidden>Hidden offer</div>
    <a href="/popup" target="_blank" rel="opener">Terms</a>
    <iframe title="Inner" src="/inner"></iframe><iframe title="Other" src="http://localhost:PORT/inner"></iframe>
    <div draggable="true" role="button" tabindex="0" aria-label="Cup" ondragstart="event.dataTransfer.setData('text/plain', 'cup')">cup</div>
    <div role="button" tabindex="0" aria-label="Basket" ondragover="event.preventDefault()" ondrop="document.title = 'got ' + event.dataTransfer.getData('text/plain')">basket</div>
    <form action="/found"><input name="q" aria-label="Find"></form>
    <div style="height:2000px"></div><button onclick="document.title = 'deep hit'">Deep</button>
    <script>setTimeout(() => { late.disabled = false; }, 600);</script>`,
  "/inner": `<button onclick="this.textContent = 'pressed'">Inside</button>`,
  "/slow": `<title>Slow</title><div id="a"></div><script>setTimeout(() => { a.textContent = 'arrived'; }, 60)</script>`,
};
const site = createServer((request, response) => {
  const path = request.url!.split("?")[0]!;
  response.setHeader("content-type", "text/html; charset=utf-8");
  response.end(PAGES[path]?.replace("PORT", String((site.address() as AddressInfo).port)) ?? `<title>${request.url}</title><p>At ${request.url}`);
});
let origin: string;
let root: string;
let browser: Browser;
let agent: Agent;

before(async () => {
  await new Promise<void>((done) => site.listen(0, "127.0.0.1", done));
  origin = `http://127.0.0.1:${(site.address() as AddressInfo).port}`;
  root = await mkdtemp(join(tmpdir(), "roam-browser-"));
  browser = new Browser(join(root, "profile"), root);
  agent = agentOf(browser);
});
after(async () => {
  await browser.stop();
  site.close();
  await rm(root, { recursive: true, force: true, maxRetries: 5 });
});

/** The uid of the line that says `words`. */
async function uidOf(tab: string, words: string): Promise<string> {
  const { text } = await agent.read({ tab });
  const line = text.split("\n").find((each) => each.includes(words));
  assert.ok(line, `no ${words} in:\n${text}`);
  return /uid=(\S+)/.exec(line)![1]!;
}
const value = async (tab: string, expression: string) => (await agent.evaluate({ tab, expression })).value;

test("reads a page, and never its passwords", { skip, timeout: 60_000 }, async () => {
  const shop = await agent.open({ to: `${origin}/shop` });
  assert.deepEqual([shop.title, shop.url], ["Shop", `${origin}/shop`]);
  const { text, next } = await agent.read({ tab: shop.tab });
  for (const words of ['heading "Tea shop"', 'link "Da Lat"', 'url="/da-lat"', 'textbox "Name"', 'value="old"', 'combobox "Size"', 'button "Inside"']) {
    assert.ok(text.includes(words), `${words} in:\n${text}`);
  }
  assert.equal(text.split('button "Inside"').length, 3, "both frames");
  assert.ok(!text.includes("hunter2"));
  assert.equal(next, undefined);
  assert.equal(await uidOf(shop.tab, 'textbox "Name"'), await uidOf(shop.tab, 'textbox "Name"'));
  await agent.close({ tab: shop.tab });
  assert.ok(!(await agent.tabs({})).tabs.some(({ tab }) => tab === shop.tab));
});

test("fills in and presses what a page has", { skip, timeout: 90_000 }, async () => {
  const { tab } = await agent.open({ to: `${origin}/shop` });
  // Not ready yet: waited for.
  assert.equal((await agent.click({ tab, uid: await uidOf(tab, 'button "Late"') })).title, "late hit");
  const name = await uidOf(tab, 'textbox "Name"');
  await agent.type({ tab, uid: name, text: "Trần" });
  await agent.type({ tab, uid: name, text: " Trọng", append: true });
  assert.equal(await value(tab, "name.value ?? document.querySelector('#name').value"), "Trần Trọng");
  await agent.type({ tab, uid: await uidOf(tab, '"Day"'), text: "2026-01-31" });
  await agent.type({ tab, uid: await uidOf(tab, 'checkbox "Gift"'), text: "true" });
  await agent.type({ tab, uid: await uidOf(tab, '"Note"'), text: "bye" });
  const size = await uidOf(tab, 'combobox "Size"');
  await agent.choose({ tab, uid: size, option: "Large" });
  assert.deepEqual(await value(tab, "[day.value, gift.checked, note.innerText.trim(), size.value]"), ["2026-01-31", true, "bye", "l"]);
  await assert.rejects(agent.choose({ tab, uid: size, option: "Medium" }), /no option "Medium".*Small/);

  assert.equal((await agent.click({ tab, uid: await uidOf(tab, 'button "Deep"') })).title, "deep hit");
  await agent.hover({ tab, uid: await uidOf(tab, 'button "Menu"') });
  assert.ok((await agent.read({ tab })).text.includes("Hidden offer"));
  assert.equal((await agent.drag({ tab, from: await uidOf(tab, '"Cup"'), to: await uidOf(tab, '"Basket"') })).title, "got cup");
  const receipt = join(root, "receipt.txt");
  await writeFile(receipt, "paid");
  await agent.upload({ tab, uid: await uidOf(tab, '"Receipt'), paths: [receipt] });
  assert.equal(await value(tab, "document.querySelector('#file').files[0].text()"), "paid");

  // Both frames: the page's own site, and another.
  for (const at of [0, 0]) {
    const line = (await agent.read({ tab })).text.split("\n").filter((each) => each.includes('button "Inside"'))[at]!;
    await agent.click({ tab, uid: /uid=(\S+)/.exec(line)![1]! });
  }
  assert.equal((await agent.read({ tab })).text.split('button "pressed"').length, 3);

  await agent.type({ tab, uid: name, text: "abc" });
  await agent.press({ tab, key: "Mod+A" });
  await agent.press({ tab, key: "Backspace" });
  assert.equal(await value(tab, "document.querySelector('#name').value"), "");
  await assert.rejects(agent.press({ tab, key: "Nope" }), /Nope is invalid/);
  const found = await agent.type({ tab, uid: await uidOf(tab, 'textbox "Find"'), text: "trà xanh", submit: true });
  assert.equal(found.url, `${origin}/found?q=tr%C3%A0+xanh`);
  await assert.rejects(agent.click({ tab, uid: name }), /read the tab again/);
  await agent.close({ tab });
});

test("dialogs, popups and moves are told", { skip, timeout: 60_000 }, async () => {
  const { tab } = await agent.open({ to: `${origin}/shop` });
  const buy = await uidOf(tab, 'button "Buy"');
  const asked = await agent.click({ tab, uid: buy });
  assert.deepEqual(asked.dialog, { type: "confirm", message: "Buy it?", value: "" });
  await assert.rejects(agent.click({ tab, uid: buy }), /answer it first/);
  assert.equal((await agent.read({ tab })).text, "");
  const answered = await agent.answer({ tab, accept: true });
  assert.deepEqual([answered.title, answered.dialog], ["bought true", undefined]);

  const { opened } = await agent.click({ tab, uid: await uidOf(tab, 'link "Terms"') });
  assert.equal(opened?.length, 1);
  assert.ok((await agent.read({ tab: opened![0]! })).text.includes("At /popup"));
  // Covered by its popup, the first tab still works, at its size.
  const shot = await agent.screenshot({ tab });
  assert.deepEqual([shot.width, shot.height], [1280, 800]);
  assert.equal(shot.image.mimeType, "image/jpeg");
  assert.equal((await agent.click({ tab, uid: await uidOf(tab, 'button "Deep"') })).title, "deep hit");
  await agent.close({ tab: opened![0]! });

  assert.equal((await agent.go({ tab, to: `${origin}/slow` })).title, "Slow");
  await assert.rejects(agent.evaluate({ tab, expression: "nope()" }), /nope is not defined/);
  assert.equal(await value(tab, "new Promise((done) => setInterval(() => a.textContent && done(a.textContent), 20))"), "arrived");
  assert.equal((await agent.go({ tab, by: "back" })).url, `${origin}/shop`);
  assert.equal((await agent.go({ tab, by: "forward" })).title, "Slow");
  await assert.rejects(agent.go({ tab, by: "forward" }), /no page to go forward/);
  await assert.rejects(agent.go({ tab, to: "http://127.0.0.1:1/" }), /ERR_/);
  await assert.rejects(agent.read({ tab: "gone" }), /no tab gone/);
  await agent.close({ tab });
});

test("a person and an agent use one tab, and the pane keeps its size", { skip, timeout: 60_000 }, async () => {
  const { tab } = await agent.open({ to: `${origin}/shop` });
  const told: ServerMessage[] = [];
  let size = "";
  const viewer = browser.attach({
    tell: (message) => told.push(message),
    picture: (frame) => { size = `${frame.readUInt32BE(0)}x${frame.readUInt32BE(4)}`; },
  });
  const send = (message: ViewerMessage) => viewer.receive(message);
  const until = async (find: () => boolean) => {
    for (const end = Date.now() + 10_000; !find(); await new Promise((done) => setTimeout(done, 20))) assert.ok(Date.now() < end, `${find} ${size}`);
  };
  try {
    send({ type: "show", tab });
    send({ type: "size", width: 600, height: 400 });
    await until(() => size === "600x400");
    const { opened } = await agent.click({ tab, uid: await uidOf(tab, 'link "Terms"') });
    await until(() => told.some((message) => message.type === "state" && message.shown === opened![0]));
    send({ type: "show", tab });
    await new Promise((done) => setTimeout(done, 800));
    assert.equal(size, "600x400");
    assert.equal(await value(tab, "innerWidth + 'x' + innerHeight"), "600x400");
    // The person answers the dialog an agent's click opened.
    await agent.click({ tab, uid: await uidOf(tab, 'button "Buy"') });
    send({ type: "dialog", accept: false, value: "" });
    await until(() => told.some((message) => message.type === "state" && message.tabs.some(({ title }) => title === "bought false")));
    await agent.close({ tab: opened![0]! });
  } finally {
    viewer.detach();
    await agent.close({ tab });
  }
});
