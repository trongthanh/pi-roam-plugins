import assert from "node:assert/strict";
import { test } from "node:test";
import type { SelectionRow } from "@earendil-works/pi-roam/v1";
import { ReadAt } from "@earendil-works/pi-roam/v1/sessions";
import { StopSeenAt, unreadRun } from "../inbox-unread.ts";

const row = (run: string, answeredAt: number, marks: SelectionRow["marks"] = {}, busy = 0) => ({
  summary: { run, answeredAt, busy }, touchedAt: 20 as SelectionRow["touchedAt"], marks,
});

test("a new answer is unread until Pi Roam’s reader has seen it", () => {
  assert.equal(unreadRun(row("idle", 20)), "finished");
  assert.equal(unreadRun(row("idle", 20, { [ReadAt.name]: 19 })), "finished");
  assert.equal(unreadRun(row("idle", 20, { [ReadAt.name]: 20 })), undefined);
  assert.equal(unreadRun(row("idle", 0)), undefined);
});

test("stops can be unread without an answer and have their own rising mark", () => {
  assert.equal(unreadRun(row("stopped", 10, { [ReadAt.name]: 10 })), "stopped");
  assert.equal(unreadRun(row("stopped", 0, { [StopSeenAt.name]: 19 })), "stopped");
  assert.equal(unreadRun(row("stopped", 20, { [ReadAt.name]: 20 })), "stopped");
  assert.equal(unreadRun(row("stopped", 10, { [StopSeenAt.name]: 20 })), undefined);
  assert.equal(unreadRun(row("idle", 21, { [StopSeenAt.name]: 20 })), "finished");
});

test("busy and failed sessions are not listed as finished or stopped", () => {
  assert.equal(unreadRun(row("busy", 20, {}, 1)), undefined);
  assert.equal(unreadRun(row("idle", 20, {}, 1)), undefined);
  assert.equal(unreadRun(row("failed", 20)), undefined);
});
