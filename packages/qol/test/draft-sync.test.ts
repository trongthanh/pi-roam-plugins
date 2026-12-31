import assert from "node:assert/strict";
import { test } from "node:test";
import { type Draft, editTo, mergeDrafts } from "../draft-sync.ts";

const image = { kind: "mention", id: "a", label: "a.png", type: "pi.files.file", subject: { path: "/a.png" } };
const other = { ...image, id: "b" };

function applied(from: Draft, to: Draft): string {
  const { start, end, insert } = editTo(from, to);
  const flat = (draft: Draft) => draft.map((part) => typeof part === "string" ? part : "\uFFFC").join("");
  return flat(from).slice(0, start) + flat(insert) + flat(from).slice(end);
}

test("an edit replaces only what changed, in UTF-16 offsets with a chip as one", () => {
  assert.deepEqual(editTo(["ab👍 ", image, " c"], ["ab👎 ", image, " c"]), { start: 2, end: 4, insert: ["👎"] });
  assert.deepEqual(editTo(["👍", image], ["👍", image, " more"]), { start: 3, end: 3, insert: [" more"] });
  assert.equal(applied(["one two"], ["one ", image, " two"]), "one \uFFFC two");
  assert.deepEqual(editTo(["sent"], []), { start: 0, end: 4, insert: [] });
});

test("changes in different places are both kept", () => {
  assert.deepEqual(mergeDrafts(["fix the bug"], ["fix the bug now"], ["please fix the bug"]), ["please fix the bug now"]);
  assert.deepEqual(mergeDrafts(["look"], ["look here"], [image, "look"]), [image, "look here"]);
  assert.deepEqual(mergeDrafts(["go"], ["go A"], ["go B"]), ["go B A"]);
});

test("clashing drafts keep everything, the other device's first", () => {
  assert.deepEqual(mergeDrafts([], ["here"], ["there"]), ["there\nhere"]);
  assert.deepEqual(mergeDrafts(["old word"], ["old note"], ["old text"]), ["old text\nold note"]);
  assert.deepEqual(mergeDrafts([], [image, " mine"], [image]), [image, "\n mine"]);
  assert.deepEqual(mergeDrafts([], [other], [image]), [image, "\n", other]);
});

test("text typed here survives the rest being sent elsewhere", () => {
  assert.deepEqual(mergeDrafts(["hello"], ["hello again"], []), [" again"]);
  assert.deepEqual(mergeDrafts(["hello"], ["help"], []), ["help"]);
});
