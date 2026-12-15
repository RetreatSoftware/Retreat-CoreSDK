import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { rewriteWithLf, splitByLineEnding } from "./line_endings.mjs";

test("files are split by line ending and rewritten with LF", () => {
  const root = mkdtempSync(join(tmpdir(), "line-endings-"));
  try {
    writeFileSync(join(root, "a.cpp"), "int a;\nint b;\n");
    writeFileSync(join(root, "b.cpp"), "int a;\r\nint b;\r\n");
    assert.deepEqual(splitByLineEnding(root, ["a.cpp", "b.cpp"]), { lf: ["a.cpp"], crlf: ["b.cpp"] });
    rewriteWithLf(root, ["b.cpp"]);
    assert.equal(readFileSync(join(root, "b.cpp"), "utf8"), "int a;\nint b;\n");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
