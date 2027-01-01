import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer, type IncomingMessage } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { Browser } from "../browser.ts";
import { findChrome } from "../chrome.ts";
import type { ServerMessage, ViewerMessage } from "../protocol.ts";

type State = Extract<ServerMessage, { type: "state" }>;
const skip = (await findChrome()) === undefined ? "no Chrome on this machine" : false;
const asked: IncomingMessage[] = [];
const PAGES: Record<string, string> = {
  "/form": `<title>Form</title><body style="margin:0;height:3000px">
    <input id="i" style="position:absolute;left:0;top:0;width:200px;height:30px" value="copy me">
    <select id="s" style="position:absolute;left:0;top:50px;width:200px;height:30px"><option>One<option>Two<option disabled>Three</select>
    <a target="_blank" rel="opener" href="/popup" style="position:absolute;left:0;top:100px;width:200px;height:30px;cursor:pointer">popup</a>
    <button onclick="document.title = 'said ' + prompt('Name?', 'Ann')" style="position:absolute;left:0;top:150px;width:200px;height:30px">ask</button>
    <script>
      const say = () => document.title = i.value + "|" + s.value;
      i.oninput = s.onchange = say;
      onscroll = () => document.title = "scrolled";
      onkeydown = (event) => { if (event.key === "Enter") document.title = "entered"; };
    </script>`,
  "/popup": `<title>Popup</title><body onclick="opener.document.title = 'signed in'; window.close()">done`,
};
const site = createServer((request, response) => {
  asked.push(request);
  if (request.url === "/sign-in") response.setHeader("set-cookie", ["stays=1; Max-Age=99999", "session=1"]);
  response.setHeader("content-type", "text/html; charset=utf-8");
  response.end(PAGES[request.url!] ?? `<title>${request.url}</title><h1>${request.url}</h1>`);
});
let origin: string;
let root: string;

before(async () => {
  await new Promise<void>((done) => site.listen(0, "127.0.0.1", done));
  origin = `http://127.0.0.1:${(site.address() as AddressInfo).port}`;
  root = await mkdtemp(join(tmpdir(), "roam-browser-"));
});
after(async () => {
  site.close();
  await rm(root, { recursive: true, force: true, maxRetries: 5 });
});

/** Chrome drops presses made before a new page is first drawn, which no person is fast enough for. */
const drawn = () => new Promise((done) => setTimeout(done, 500));

/** A pane without a page: what it was told, and what it sends. */
function pane(browser: Browser) {
  const told: ServerMessage[] = [];
  const sizes: string[] = [];
  const viewer = browser.attach({
    tell: (message) => told.push(message),
    picture: (frame) => sizes.push(`${frame.readUInt32BE(0)}x${frame.readUInt32BE(4)}`),
  });
  const until = async <T>(what: string, find: () => T | undefined | false): Promise<T> => {
    for (const end = Date.now() + 20_000; Date.now() < end; await new Promise((done) => setTimeout(done, 20))) {
      const found = find();
      if (found !== undefined && found !== false) return found;
    }
    throw new Error(`waited for ${what}; sizes ${sizes.slice(-6)}; last state ${JSON.stringify(told.findLast(({ type }) => type === "state"))}`);
  };
  const state = () => told.findLast((message): message is State => message.type === "state");
  const shown = () => state()?.tabs.find(({ id }) => id === state()?.shown);
  const send = (message: ViewerMessage) => viewer.receive(message);
  const click = (x: number, y: number, button: "left" | "right" = "left") => {
    for (const event of ["mouseMoved", "mousePressed", "mouseReleased"] as const) {
      send({ type: "mouse", event, x, y, button: event === "mouseMoved" ? "none" : button, buttons: event === "mousePressed" ? 1 : 0, clicks: event === "mouseMoved" ? 0 : 1, modifiers: 0 });
    }
  };
  return {
    told, sizes, until, state, shown, send, click,
    title: (title: string) => until(`the title ${title}`, () => shown()?.title === title && shown()),
    running: () => until("the browser", () => state()?.phase.kind === "running" && state()?.shown !== null),
    detach: () => viewer.detach(),
  };
}

test("a pane shows a page and works it", { skip, timeout: 120_000 }, async () => {
  const browser = new Browser(join(root, "use"), root);
  const view = pane(browser);
  try {
    await view.running();
    view.send({ type: "size", width: 600, height: 400 });
    view.send({ type: "go", to: `${origin}/form` });
    await view.title("Form");
    assert.ok(!asked.at(-1)!.headers["user-agent"]!.includes("Headless"));
    await view.until("a picture of its size", () => view.sizes.at(-1) === "600x400");

    await drawn();
    // A right click opens no menu that would hold every later press.
    view.click(300, 300, "right");
    view.click(190, 15);
    await view.until("the field's cursor", () => view.told.some((message) => message.type === "cursor" && message.cursor === "text"));
    const main = view.state()!.mac ? 4 : 2;
    view.send({ type: "key", event: "down", key: "a", code: "KeyA", keyCode: 65, modifiers: main });
    view.send({ type: "copy", cut: false });
    const copied = await view.until("the copied text", () => view.told.find((message) => message.type === "copied"));
    assert.deepEqual(copied, { type: "copied", text: "copy me" });
    for (const text of ["c", "h", "ào bạn"]) view.send({ type: "text", text });
    await view.title("chào bạn|One");
    view.send({ type: "key", event: "down", key: "Backspace", code: "Backspace", keyCode: 8, modifiers: 0 });
    await view.title("chào bạ|One");
    view.send({ type: "key", event: "down", key: "Enter", code: "Enter", keyCode: 13, modifiers: 0 });
    await view.title("entered");

    view.click(20, 65);
    const choices = await view.until("the select's choices", () => view.told.find((message) => message.type === "choices"));
    assert.deepEqual(choices, { type: "choices", selected: 0, choices: [
      { label: "One", group: "", disabled: false }, { label: "Two", group: "", disabled: false }, { label: "Three", group: "", disabled: true },
    ] });
    view.send({ type: "choose", index: 1 });
    await view.title("chào bạ|Two");

    view.click(20, 165);
    const dialog = await view.until("the page's question", () => view.state()?.dialog ?? undefined);
    assert.deepEqual(dialog, { type: "prompt", message: "Name?", value: "Ann" });
    view.send({ type: "dialog", accept: true, value: "Bob" });
    await view.title("said Bob");
    assert.equal(view.state()!.dialog, null);

    // A sign-in's popup shows in the pane, reaches its opener and gives the pane back.
    const opener = view.shown()!.id;
    view.click(20, 115);
    await view.title("Popup");
    assert.equal(view.state()!.tabs.length, 2);
    await view.until("its picture", () => view.sizes.at(-1) === "600x400");
    await drawn();
    view.click(20, 20);
    await view.title("signed in");
    assert.equal(view.shown()!.id, opener);

    view.send({ type: "wheel", x: 300, y: 300, dx: 0, dy: 400, modifiers: 0 });
    await view.title("scrolled");
    view.send({ type: "go", to: `${origin}/next` });
    await view.title("/next");
    view.send({ type: "history", by: "back" });
    await view.until("the page before", () => view.shown()?.url === `${origin}/form` && view.shown()?.forward);
  } finally {
    await browser.stop();
  }
});

test("panes show different tabs at once, and the last tab closed leaves a new one", { skip, timeout: 120_000 }, async () => {
  const browser = new Browser(join(root, "tabs"), root);
  const one = pane(browser);
  try {
    await one.running();
    one.send({ type: "size", width: 500, height: 300 });
    one.send({ type: "go", to: `${origin}/one` });
    await one.title("/one");
    const two = pane(browser);
    two.send({ type: "size", width: 700, height: 500 });
    two.send({ type: "newTab" });
    await two.until("a second tab", () => two.state()?.tabs.length === 2 && two.shown()?.title === "");
    two.send({ type: "go", to: `${origin}/two` });
    await two.title("/two");
    assert.equal(one.shown()!.title, "/one");
    await two.until("its picture", () => two.sizes.at(-1) === "700x500");
    await drawn();
    one.click(10, 10);
    await one.until("its picture", () => one.sizes.at(-1) === "500x300");

    two.send({ type: "closeTab", tab: two.shown()!.id });
    await two.title("/one");
    two.detach();
    const last = one.shown()!.id;
    one.send({ type: "closeTab", tab: last });
    await one.until("a new tab", () => one.state()?.tabs.length === 1 && one.shown() !== undefined && one.shown()!.id !== last);
  } finally {
    await browser.stop();
  }
});

test("sign-ins and tabs stay when the browser starts again", { skip, timeout: 120_000 }, async () => {
  const profile = join(root, "stay");
  const first = new Browser(profile, root);
  const before = pane(first);
  await before.running();
  before.send({ type: "go", to: `${origin}/sign-in` });
  await before.title("/sign-in");
  // An apply: the next one starts while the last still closes.
  const closed = first.stop();
  const second = new Browser(profile, root);
  const view = pane(second);
  try {
    await view.running();
    await view.until("the tab from before", () => view.state()?.tabs.some(({ url }) => url === `${origin}/sign-in`));
    view.send({ type: "go", to: `${origin}/account` });
    await view.title("/account");
    assert.equal(asked.findLast(({ url }) => url === "/account")!.headers.cookie, "stays=1; session=1");
  } finally {
    await closed;
    await second.stop();
  }
});
