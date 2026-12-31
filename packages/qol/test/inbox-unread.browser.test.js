import assert from "node:assert/strict";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT, Question, withAbortSignal } from "@earendil-works/pi-roam/v1";
import { raiseAsServer, Things } from "@earendil-works/pi-roam/v1/server";
import { ReadAt } from "@earendil-works/pi-roam/v1/sessions";
import { DESKTOP, PHONE, openPage, owner, thingsStore } from "@earendil-works/pi-roam/v1/testing";

const start = "/?app=pi.coding.app";
const entry = "[data-coding-inbox-entry]";
const tab = (n) => `[data-qol-inbox-tab] [role=tab]:nth-child(${n})`;
const tabs = `Array.from(document.querySelectorAll('[data-qol-inbox-tab] [role=tab]'), el => el.textContent)`;
const plugin = fileURLToPath(new URL("../", import.meta.url));

test("Inbox counts recent unread sessions; visiting a stop and reading an answer clear them", { timeout: 60_000 }, async () => {
  const ctx = withAbortSignal(AbortSignal.timeout(50_000), BACKGROUND_CONTEXT);
  const page = await openPage({ plugins: [plugin], as: owner, viewport: DESKTOP, ownServer: "Unread Inbox" }, ctx);
  const { browser } = page;
  try {
    const things = await thingsStore(page.server.host, ctx);
    const kind = "pi.sessions.session";
    const make = (name) => things.makeWorkspace({ workspace: things.pi, kind, name,
      input: { model: null, location: null }, by: { kind: "person", person: page.as.person } }, ctx);
    const stopped = await make("Stopped agent");
    const finished = await make("Finished agent");
    const old = await make("Old agent");
    await page.open(`/at/w/${stopped}?from=pi.coding.app`);
    await browser.wait(`document.querySelector('[data-coding-session] [data-transcript]')`);
    const main = await browser.evaluate(`document.querySelector('[data-coding-session] [data-transcript]').dataset.transcript`);
    await page.open(start);
    const now = Date.now();
    const facts = (row, run, touchedAt, answeredAt) => things.setFacts({ kind, row, touchedAt,
      attention: "none", summary: { main, busy: 0, run, answeredAt } }, ctx);
    await facts(stopped, "stopped", now, 0);
    await facts(finished, "idle", now - 100, now - 100);
    await facts(old, "idle", now - 8 * 86400_000, now - 8 * 86400_000);
    const requests = await page.server.host.get(Things, {}, ctx);
    const request = await raiseAsServer(requests, Question, {
      workspace: finished, input: { question: "Keep the native request?" }, why: "Inbox test",
      by: { kind: "person", person: page.as.person }, to: [page.as.person],
    }, ctx);
    await browser.wait(`document.querySelector('[data-qol-inbox-badge="3"]')`);
    await browser.click(entry);
    await browser.wait(`document.querySelector('[data-qol-inbox-tab="waiting"]') && document.querySelector('[data-coding-inbox-row]')`);
    await browser.click(`[data-coding-inbox-row="${request.request}"]`);
    await browser.wait(`document.querySelector('[data-coding-split] [data-coding-inbox-detail]')`);
    assert.deepEqual(await browser.evaluate(tabs), ["Waiting for me1", "Unread2"]);
    // Leaving the tab closes the request open beside it.
    await browser.click(tab(2));
    await browser.wait(`!document.querySelector('[data-coding-inbox-detail]')`);
    // An answered request makes history: the native tabs appear, and ours still show as the only row.
    const settled = await raiseAsServer(requests, Question, {
      workspace: finished, input: { question: "An old question?" }, why: "Inbox test",
      by: { kind: "person", person: page.as.person }, to: [page.as.person],
    }, ctx);
    await browser.click(tab(1));
    // The new row lands above the first and shifts it, so wait for both before clicking.
    await browser.wait(`document.querySelectorAll('[data-coding-inbox-row]').length === 2`);
    await browser.click(`[data-coding-inbox-row="${settled.request}"]`);
    await browser.wait(`document.querySelector('[data-coding-inbox-detail="${settled.request}"] textarea')`);
    await browser.type('[data-request-pane] textarea', "Yes");
    await browser.click('[data-request-pane] button[type=submit]');
    await browser.wait(`document.querySelectorAll('[data-qol-inbox-tab] [role=tab]').length === 3`);
    assert.deepEqual(await browser.evaluate(tabs), ["Waiting for me1", "Unread2", "History"]);
    assert.equal(await browser.evaluate(`Array.from(document.querySelectorAll('[data-coding-inbox] [role=tablist]')).filter(el => el.getClientRects().length).length`), 1);
    await browser.click(tab(3));
    await browser.wait(`document.querySelector('[data-qol-inbox-tab="history"]') && document.querySelector('[data-coding-inbox-row="${settled.request}"]')?.getClientRects().length`);
    await browser.click(tab(1));
    await browser.wait(`document.querySelector('[data-qol-inbox-tab="waiting"]') && document.querySelector('[data-coding-inbox-row="${request.request}"]')?.getClientRects().length &&
      !document.querySelector('[data-coding-inbox-row="${settled.request}"]')?.getClientRects().length`);
    if (process.env.SHOT) await browser.screenshot(`${process.env.SHOT}-waiting.png`);
    await browser.click(tab(2));
    await browser.wait(`document.querySelectorAll('[data-qol-unread-session]').length === 2`);
    assert.deepEqual(await browser.evaluate(`Array.from(document.querySelectorAll('[data-qol-unread-session] strong'), el => el.textContent)`),
      ["Stopped agent", "Finished agent"]);
    if (process.env.SHOT) await browser.screenshot(`${process.env.SHOT}-unread.png`);
    await browser.click(`[data-qol-unread-session="${stopped}"]`);
    await browser.wait(`document.querySelector('[data-coding-session="${stopped}"] [data-transcript]') && document.querySelector('[data-qol-inbox-badge="2"]')`);
    await things.setMark({ person: page.as.person, workspace: finished, row: finished, mark: ReadAt.name, value: now - 100 }, ctx);
    await browser.wait(`!document.querySelector('[data-qol-inbox-badge]') && document.querySelector('[data-coding-inbox-badge]')`);
    assert.deepEqual(browser.errors, []);
  } finally {
    await page.close(BACKGROUND_CONTEXT);
  }
});

test("the phone Inbox keeps its native request drawer and shows the unread badge in the menu", { timeout: 60_000 }, async () => {
  const ctx = withAbortSignal(AbortSignal.timeout(50_000), BACKGROUND_CONTEXT);
  const page = await openPage({ plugins: [plugin], as: owner, viewport: PHONE, ownServer: "Unread Inbox on phone" }, ctx);
  const { browser } = page;
  try {
    const things = await thingsStore(page.server.host, ctx);
    const kind = "pi.sessions.session";
    const row = await things.makeWorkspace({ workspace: things.pi, kind, name: "Unread on phone",
      input: { model: null, location: null }, by: { kind: "person", person: page.as.person } }, ctx);
    await page.open(`/at/w/${row}?from=pi.coding.app`);
    await browser.wait(`document.querySelector('[data-transcript]')`);
    const main = await browser.evaluate(`document.querySelector('[data-transcript]').dataset.transcript`);
    await page.open(start);
    const now = Date.now();
    await things.setFacts({ kind, row, touchedAt: now, attention: "none",
      summary: { main, busy: 0, run: "idle", answeredAt: now } }, ctx);
    const requests = await page.server.host.get(Things, {}, ctx);
    const { request } = await raiseAsServer(requests, Question, {
      workspace: row, input: { question: "Show the native drawer?" }, why: "Inbox phone test",
      by: { kind: "person", person: page.as.person }, to: [page.as.person],
    }, ctx);
    await browser.wait(`document.querySelector('[data-coding-rail-open]')`);
    await browser.click('[data-coding-rail-open]');
    await browser.wait(`document.querySelector('[data-coding-rail-foot] [data-qol-inbox-badge="2"]')`);
    await browser.evaluate(`document.querySelector('[data-coding-rail-foot] ${entry}').click()`);
    await browser.wait(`document.querySelector('[data-qol-inbox-tab="waiting"]') && document.querySelector('[data-coding-inbox-row]')`);
    await browser.evaluate(`document.querySelector('[data-qol-inbox-tab] [role=tab]:nth-child(2)').click()`);
    await browser.wait(`document.querySelector('[data-qol-unread-session="${row}"]')?.getClientRects().length`);
    await browser.evaluate(`document.querySelector('[data-qol-inbox-tab] [role=tab]:first-child').click()`);
    await browser.evaluate(`document.querySelector('[data-coding-inbox-row="${request}"]').click()`);
    await browser.wait(`document.querySelector('[data-coding-inbox-detail="${request}"]')`);
    assert.deepEqual(browser.errors, []);
  } finally {
    await page.close(BACKGROUND_CONTEXT);
  }
});
