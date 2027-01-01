import assert from "node:assert/strict";
import { test } from "node:test";
import { addressOf } from "../address.ts";
import { macCommand, swapped, typed } from "../keys.ts";
import { ALT, CTRL, META, SHIFT } from "../protocol.ts";

test("the address field opens addresses and searches for the rest", () => {
  assert.equal(addressOf(" github.com/trongthanh "), "https://github.com/trongthanh");
  assert.equal(addressOf("http://example.com/a b"), "http://example.com/a b");
  assert.equal(addressOf("localhost:3000/x"), "http://localhost:3000/x");
  assert.equal(addressOf("127.0.0.1"), "http://127.0.0.1");
  assert.equal(addressOf("about:blank"), "about:blank");
  assert.equal(addressOf("  "), undefined);
  for (const words of ["what is node.js", "hello", "a.b c", "file:///etc/passwd", "chrome://settings", "javascript:alert(1)"]) {
    assert.equal(addressOf(words), `https://www.google.com/search?q=${encodeURIComponent(words)}`);
  }
});

test("a change of the field is deletions, then text", () => {
  assert.deepEqual(typed("", "a"), { deleted: 0, inserted: "a" });
  assert.deepEqual(typed("xin chaof", "xin chào"), { deleted: 3, inserted: "ào" });
  assert.deepEqual(typed("aa", "â"), { deleted: 2, inserted: "â" });
  assert.deepEqual(typed("👍👎", "👍"), { deleted: 1, inserted: "" });
});

test("shortcuts cross between a Mac and another system", () => {
  assert.equal(macCommand("A", META), "selectAll");
  assert.equal(macCommand("ArrowLeft", ALT | SHIFT), "moveWordLeftAndModifySelection");
  assert.equal(macCommand("a", 0), undefined);
  assert.equal(swapped(CTRL | SHIFT), META | SHIFT);
});
