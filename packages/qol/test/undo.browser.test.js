import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT, withAbortSignal } from "@earendil-works/pi-roam/v1";
import { ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { OneThing } from "@earendil-works/pi-roam/v1/server";
import { callAnswer, DESKTOP, openPage, owner, PHONE, TEST_MODEL_PROVIDER, testModelProvider, thingsStore } from "@earendil-works/pi-roam/v1/testing";

const field = "[data-message][contenteditable]";
const words = `(document.querySelector('${field}')?.innerText ?? '').replace(/[\\u200b\\ufeff]/g, '').trim()`;
const shown = (text) => `document.querySelector('[data-transcript]')?.innerText.includes(${JSON.stringify(text)})`;

test("undo takes the newest message and its answer back, with the files it changed", { timeout: 110_000 }, async () => {
  const ctx = withAbortSignal(AbortSignal.timeout(100_000), BACKGROUND_CONTEXT);
  const page = await openPage({ plugins: [fileURLToPath(new URL("../", import.meta.url)), TEST_MODEL_PROVIDER], as: owner, viewport: DESKTOP,
    ownServer: "Runs an agent in a repository of its own" }, ctx);
  const { browser } = page;
  try {
    const repo = join(page.server.home, "repo");
    mkdirSync(repo);
    const git = (...args) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...args], { cwd: repo, encoding: "utf8" });
    git("init", "-q");
    writeFileSync(join(repo, "a.txt"), "one\n");
    writeFileSync(join(repo, "gone.txt"), "keep me\n");
    git("add", "-A");
    git("commit", "-qm", "start");
    // Not committed: undo must bring this back, not the commit's version.
    writeFileSync(join(repo, "a.txt"), "my edit\n");
    writeFileSync(join(repo, "mine.txt"), "1\n");

    const things = await thingsStore(page.server.host, ctx);
    const provider = await testModelProvider(page.server, { workspace: things.pi, by: page.as, script: [
      "First answer",
      callAnswer("bash", { command: "echo agent > a.txt; while [ -e wait ]; do sleep 0.1; done; echo new > 'new file.txt'; rm gone.txt; echo agent > mine.txt" }),
      "Second answer",
      "Third answer",
    ] }, ctx);
    const device = await page.server.host.root(async (root) => (await root.get(OneThing, { kind: ThisDevice.name })).thing.value, ctx);
    const session = await things.makeWorkspace({ workspace: things.pi, kind: "pi.sessions.session", name: "Undo",
      input: { model: { provider, model: "faux-1", thinking: "off" }, location: { kind: "folder", location: { machine: device, folder: repo } } },
      by: { kind: "person", person: page.as.person } }, ctx);
    await page.open(`/at/w/${session}?from=pi.coding.app`);
    await browser.wait(`document.querySelector('${field}')`);
    const send = async (text) => {
      await browser.evaluate(`document.querySelector('${field}').focus()`);
      await browser.call("Input.insertText", { text });
      await browser.click("[data-composer-send]");
    };
    const main = () => browser.evaluate(`document.querySelector('[data-transcript]').dataset.transcript`);
    const shot = async (name) => process.env.SHOT && browser.screenshot(`${process.env.SHOT}-${name}.png`);

    await send("First prompt");
    await browser.wait(shown("First answer"));
    await send("Change the files");
    await browser.wait(shown("Second answer"));
    await browser.wait(`document.querySelectorAll('[data-qol-message-line]').length === 2 && !document.querySelector('[data-composer-stop]')`);
    assert.equal(readFileSync(join(repo, "a.txt"), "utf8"), "agent\n");
    assert.equal(await browser.evaluate(`document.querySelectorAll('[data-qol-message-undo]').length`), 1);
    // Changed again by hand since: undo leaves it alone.
    // (The snapshot at a run's end takes a moment.)
    await new Promise((done) => setTimeout(done, 1_000));
    writeFileSync(join(repo, "mine.txt"), "by hand\n");
    const opacity = (n) => `getComputedStyle(document.querySelectorAll('[data-qol-message-line]')[${n}]).opacity`;
    const point = (x, y) => browser.call("Input.dispatchMouseEvent", { type: "mouseMoved", x, y });
    await point(5, 5);
    await browser.wait(`${opacity(0)} === '0' && ${opacity(1)} === '0'`);
    const bubble = await browser.box('[data-transcript-user="own"] > :first-child');
    await point(bubble.x + 10, bubble.y + 10);
    await browser.wait(`${opacity(0)} === '1' && ${opacity(1)} === '0'`);
    await shot("line");
    await browser.evaluate(`navigator.clipboard.writeText = async (text) => { window.copied = text; }`);
    await browser.click("[data-qol-message-copy]");
    await browser.wait(`window.copied === 'First prompt'`);

    await browser.evaluate(`document.querySelector('${field}').focus()`);
    await browser.call("Input.insertText", { text: "half written" });
    const before = await main();
    await browser.click("[data-qol-message-undo]");
    await browser.wait(`document.querySelectorAll('[data-qol-undo-dialog] li').length === 4`);
    await shot("dialog");
    assert.deepEqual(await browser.evaluate(`Array.from(document.querySelectorAll('[data-qol-undo-dialog] li'), (li) => [li.dataset.change, li.children[1].textContent, li.dataset.touched ?? ''])`), [
      ["modified", "a.txt", ""], ["deleted", "gone.txt", ""], ["modified", "mine.txt", "true"], ["added", "new file.txt", ""],
    ]);
    await browser.wait(`document.activeElement?.matches('[data-qol-undo-confirm]')`);
    await browser.enter();
    await browser.wait(`!document.querySelector('[data-qol-undo-dialog]') && document.querySelector('[data-transcript]')?.dataset.transcript !== '${before}' && ${shown("First answer")}`);
    assert.equal(await browser.evaluate(shown("Second answer")), false);
    await browser.wait(`${words}.startsWith('Change the files')`);
    assert.match(await browser.evaluate(words), /^Change the files\s+half written$/);
    await shot("after");
    assert.equal(readFileSync(join(repo, "a.txt"), "utf8"), "my edit\n");
    assert.equal(readFileSync(join(repo, "gone.txt"), "utf8"), "keep me\n");
    assert.equal(readFileSync(join(repo, "mine.txt"), "utf8"), "by hand\n");
    assert.equal(existsSync(join(repo, "new file.txt")), false);
    assert.equal(git("status", "--porcelain"), " M a.txt\n?? mine.txt\n", "the staging area is as it was");

    // Resubmitted: the test model answers by how many answers it is shown, so the same step again means it was shown
    // nothing of the undone turn.
    await browser.click("[data-composer-send]");
    await browser.wait(shown("Second answer"));
    assert.equal(await browser.evaluate(`document.querySelector('[data-transcript]').innerText.split('Second answer').length`), 2);
    await page.open(`/at/w/${session}?from=pi.coding.app`);
    await browser.wait(`${shown("Second answer")} && document.querySelector('[data-qol-message-undo]')`);
    await new Promise((done) => setTimeout(done, 1_000));

    // Kept this time: the files stay as the agent left them.
    const undo = async (says, revert = true) => {
      const conversation = await main();
      await browser.click("[data-qol-message-undo]");
      await browser.wait(`document.querySelector('[data-qol-undo-dialog] [role=status]')?.textContent.includes('${says}')`);
      if (!revert) await browser.click("[data-qol-undo-dialog] [role=checkbox]");
      if (says.includes("not make")) await shot("none");
      await browser.click("[data-qol-undo-confirm]");
      await browser.wait(`!document.querySelector('[data-qol-undo-dialog]') && ![undefined, '${conversation}'].includes(document.querySelector('[data-transcript]')?.dataset.transcript)`);
    };
    await undo("changed while the agent worked", false);
    await browser.wait(`${shown("First answer")} && document.querySelector('[data-qol-message-undo]')`);
    assert.equal(readFileSync(join(repo, "a.txt"), "utf8"), "agent\n");

    // The very first message: a chat starting over.
    await undo("not make any code changes");
    await browser.wait(`${words}.startsWith('First prompt') && !(${shown("First answer")})`);
    await browser.click("[data-composer-send]");
    await browser.wait(shown("First answer"));

    // On a touch screen: a tap on the message shows the line, one elsewhere hides it.
    await browser.size(PHONE);
    await browser.wait(`matchMedia('(hover: none)').matches && ${opacity(0)} === '0'`);
    await browser.click('[data-transcript-user="own"] > :first-child');
    await browser.wait(`${opacity(0)} === '1'`);
    await shot("phone");
    await browser.click("[data-transcript-answer]");
    await browser.wait(`${opacity(0)} === '0'`);
    await browser.size(DESKTOP);

    // While the agent works: it stops first, and what it did so far goes back.
    await browser.wait(`document.querySelector('[data-qol-message-undo]') && !document.querySelector('[data-composer-stop]')`);
    writeFileSync(join(repo, "a.txt"), "mine again\n");
    writeFileSync(join(repo, "wait"), "");
    await send("Change them slowly");
    while (readFileSync(join(repo, "a.txt"), "utf8") !== "agent\n") await new Promise((done) => setTimeout(done, 50));
    await browser.wait(`document.querySelectorAll('[data-qol-message-line]').length === 2`);
    await undo("1 file changed while");
    await browser.wait(`${words}.startsWith('Change them slowly') && !document.querySelector('[data-composer-stop]')`);
    assert.equal(readFileSync(join(repo, "a.txt"), "utf8"), "mine again\n");
    assert.deepEqual(browser.errors, []);
  } finally {
    await page.close(BACKGROUND_CONTEXT);
  }
});
