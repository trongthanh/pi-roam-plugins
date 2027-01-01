import assert from "node:assert/strict";
import { test } from "node:test";
import { sentDraft } from "../undo.ts";
import { netChanges, type RawChange, rawChanges } from "../undo-files.ts";

const blob = (id: string | undefined) => id === undefined ? undefined : { mode: "100644", id };
const change = (path: string, before?: string, after?: string): RawChange => ({ path, before: blob(before), after: blob(after) });
const ours = (...changes: RawChange[]) => ({ ours: true, changes });
const others = (...changes: RawChange[]) => ({ ours: false, changes });

test("git's raw changes: added, deleted, and a path with spaces; no submodules", () => {
  const raw = ":000000 100644 0000 aaaa A\0new file.ts\0:100755 000000 bbbb 0000 D\0gone\0:160000 160000 c d M\0module\0";
  assert.deepEqual(rawChanges(raw), [
    { path: "new file.ts", before: undefined, after: blob("aaaa") },
    { path: "gone", before: { mode: "100755", id: "bbbb" }, after: undefined },
  ]);
  assert.deepEqual(rawChanges(""), []);
});

test("several runs on one message come down to what the files were before the first", () => {
  assert.deepEqual(netChanges([ours(change("a", "1", "2")), others(), ours(change("a", "2", "3"), change("b", undefined, "x"))]), [
    { ...change("a", "1", "3"), touched: false }, { ...change("b", undefined, "x"), touched: false },
  ]);
  assert.deepEqual(netChanges([ours(change("a", "1", "2")), ours(change("a", "2", "1"))]), []);
});

test("a file changed by something else after a run is marked; one only others changed isn't listed", () => {
  assert.deepEqual(netChanges([ours(change("a", "1", "2")), others(change("a", "2", "9"), change("mine", "1", "2"))]),
    [{ ...change("a", "1", "9"), touched: true }]);
  assert.deepEqual(netChanges([ours(change("a", "1", "2")), others(change("a", "2", "1"))]), []);
  // Edited by the person first, then by the agent: the person's version is what comes back.
  assert.deepEqual(netChanges([ours(), others(change("a", "1", "2")), ours(change("a", "2", "3"))]), [{ ...change("a", "2", "3"), touched: false }]);
});

test("a sent message becomes a draft again with its mentions", () => {
  const mention = { type: "pi.files.file", subject: { path: "/a.png" }, label: "a.png" };
  const draft = sentDraft("see @a.png now @a.png", [{ ...mention, at: 4, end: 10 }, { ...mention, at: 0, end: 3 }]);
  assert.equal(draft.length, 3);
  assert.equal((draft[1] as { label: string }).label, "a.png");
  assert.equal(draft[2], " now @a.png");
});
