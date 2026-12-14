// node --test cpp/tools/dependency_libs.test.mjs
import assert from "node:assert/strict";
import { test } from "node:test";

import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { librariesUnder, libraryProblems } from "./dependency_libs.mjs";

test("a clang-cl object passes", () => {
  assert.deepEqual(libraryProblems("a.obj:\n00000000 a @feat.00\n00000000 T f\n00000000 r .str\n"), []);
});

test("a DLL's import library passes although Microsoft's tools made it", () => {
  assert.deepEqual(libraryProblems("x.dll:\n0101899a a @comp.id\n00000000 I __IMPORT_DESCRIPTOR_x\n"), []);
});

test("a cl.exe object beside import members is still reported", () => {
  const listing = "x.dll:\n0101899a a @comp.id\n00000000 I __IMPORT_DESCRIPTOR_x\n\nx.dll:\n0101899a a @comp.id\n00000000 I __NULL_IMPORT_DESCRIPTOR\n\na.obj:\n010590a8 a @comp.id\n00000000 T f\n";
  assert.equal(libraryProblems(listing).length, 1);
});

test("libraries in subfolders such as manual-link are listed", () => {
  const folder = mkdtempSync(join(tmpdir(), "retreat-libs-"));
  mkdirSync(join(folder, "manual-link"));
  writeFileSync(join(folder, "a.lib"), "");
  writeFileSync(join(folder, "manual-link", "gtest_main.lib"), "");
  assert.deepEqual(librariesUnder(folder), ["a.lib", "manual-link/gtest_main.lib"]);
  rmSync(folder, { recursive: true, force: true });
});

test("a cl.exe object and a pooled literal are reported", () => {
  const problems = libraryProblems("a.obj:\r\n010590a8 a @comp.id\r\n00000000 R ??_C@_0BA@ABC@vector?5too?5long@\r\n");
  assert.equal(problems.length, 2);
  assert.match(problems[0], /MSVC/);
  assert.match(problems[1], /GF-/);
});
