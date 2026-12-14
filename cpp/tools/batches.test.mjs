import assert from "node:assert/strict";
import { test } from "node:test";

import { batchesByLength } from "./batches.mjs";

test("batches keep the order, stay within the limit and lose no file", () => {
  const files = ["aaaa", "bbbb", "cc", "dddddddddddd", "e"];
  const batches = batchesByLength(files, 10);
  assert.deepEqual(batches, [["aaaa", "bbbb"], ["cc"], ["dddddddddddd"], ["e"]]);
  assert.deepEqual(batches.flat(), files);
  assert.deepEqual(batchesByLength([], 10), []);
});
