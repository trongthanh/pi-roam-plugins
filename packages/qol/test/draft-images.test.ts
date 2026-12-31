import assert from "node:assert/strict";
import { test } from "node:test";
import { imageName, matchUploadBatch, uploadChips } from "../draft-images.ts";

const existing = { kind: "upload", id: "existing", label: "image.png" };
const first = { kind: "upload", id: "first", label: "image.png" };
const second = { kind: "upload", id: "second", label: "image.png" };
const file1 = { name: "image.png", size: 100 };
const file2 = { name: "image.png", size: 200 };

test("pairs new badges with the correct files even when names repeat", () => {
  const before = [existing];
  const after = uploadChips(["Text ", first, " ", second, existing]);
  assert.deepEqual(matchUploadBatch(before, after, [file1, file2]), [["first", file1], ["second", file2]]);
});

test("skips files over the composer limit without shifting the remaining matches", () => {
  const oversized = { name: "image.png", size: 26 * 1024 * 1024 };
  assert.deepEqual(matchUploadBatch([], [first], [oversized, file1]), [["first", file1]]);
});

test("does not guess when a captured event didn't produce the expected badges", () => {
  assert.deepEqual(matchUploadBatch([], [first], [file1, file2]), []);
  assert.deepEqual(matchUploadBatch([], [first], [{ name: "another.png", size: 100 }]), []);
});

test("identifies native raster formats without including other attachment types", () => {
  assert.ok(imageName("Screenshot.JPG"));
  assert.ok(imageName("image.webp"));
  assert.ok(!imageName("logo.svg"));
  assert.ok(!imageName("readme.md"));
});
