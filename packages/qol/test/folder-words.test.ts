import assert from "node:assert/strict";
import { test } from "node:test";
import { fittingFolder, shortFolder } from "../folder-words.ts";

test("a folder's path loses whole names from its middle, never its own name", () => {
  assert.equal(shortFolder("~/code/pi", 32), "~/code/pi");
  assert.equal(shortFolder("~/Projects/clients/acme/web/agentic-reel", 32), "~/…/acme/web/agentic-reel");
  assert.equal(shortFolder("~/Projects/clients/acme/web/agentic-reel", 20), "~/…/web/agentic-reel");
  assert.equal(shortFolder("/Volumes/Work/very/deep/place/for/things", 20), "/…/place/for/things");
  assert.equal(shortFolder("C:\\Users\\anna\\Documents\\work\\reel", 20), "C:\\…\\work\\reel");
  assert.equal(shortFolder("~/a-folder-with-a-really-long-name-of-its-own", 20), "~/a-folder-…-its-own");
});

test("what is cut stays within the room there is", () => {
  for (const max of [16, 24, 32]) {
    assert.ok(shortFolder("~/Projects/clients/acme/web/a-long-name-for-a-folder", max).length <= max);
  }
});

test("the longest form that fits is taken, and none when even the shortest doesn't", () => {
  const path = "~/Projects/clients/acme/web/agentic-reel";
  const within = (room: number) => fittingFolder(path, (words) => words.length <= room, 14, 60);
  assert.equal(within(100), path);
  assert.equal(within(26), "~/…/acme/web/agentic-reel");
  assert.equal(within(17), "~/…/agentic-reel");
  assert.equal(within(5), undefined);
  assert.equal(fittingFolder("~/pi", (words) => words.length <= 5, 14, 60), "~/pi");
});
