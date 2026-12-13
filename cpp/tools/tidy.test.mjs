// Tests of tidy.mjs: which sources are checked again. The second half runs the pinned clang-tidy and
// clang-scan-deps on a tiny project (skipped on a machine without them, where nothing runs tidy either).
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { asTidyCompiles, cacheKey, filesByName, parseMakeDependencies, runTidy, withoutRoot } from "./tidy.mjs";

const pins = JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)), "..", "toolchain.json"), "utf8"));
const llvmBin = join(process.env.RETREAT_LLVM_ROOT || `C:/retreat-tools/llvm-${pins.llvm}`, "bin");

test("make output: continued lines, escaped spaces and hashes, drive letters", () => {
  const text = "a\\b.obj: \\\r\n  C:\\my\\ dir\\a.cpp \\\r\n  C:\\x\\b\\#1$$.hpp\r\nc.obj: C:/c.cpp\r\n";
  assert.deepEqual(parseMakeDependencies(text), [["C:\\my dir\\a.cpp", "C:\\x\\b#1$.hpp"], ["C:/c.cpp"]]);
});

test("the root is replaced in any spelling, but not a sibling folder that starts like it", () => {
  const root = "C:\\work\\repo";
  assert.equal(withoutRoot("-IC:/work/repo/engine /Fo c:\\work\\REPO\\a", root), "-I<root>/engine /Fo <root>\\a");
  assert.equal(withoutRoot("C:/work/repo-other/a", root), "C:/work/repo-other/a");
});

test("clang-tidy's define goes right after the compiler", () => {
  assert.equal(asTidyCompiles({ command: '"C:\\a b\\clang-cl.exe" /c -- x.cpp' }).command, '"C:\\a b\\clang-cl.exe" -D__clang_analyzer__ /c -- x.cpp');
  assert.deepEqual(asTidyCompiles({ arguments: ["clang-cl", "x.cpp"] }).arguments, ["clang-cl", "-D__clang_analyzer__", "x.cpp"]);
});

function project(files) {
  const root = mkdtempSync(join(tmpdir(), "tidy-test-"));
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, name)), { recursive: true });
    writeFileSync(join(root, name), text);
  }
  return root;
}

test("a key follows the source, its includes, its command and the config above them, not the checkout", () => {
  const files = { "src/a.cpp": "a", "include/a.hpp": "h", ".clang-tidy": "c" };
  const key = (root, command = "cl", repository = Object.keys(files)) =>
    cacheKey({
      repositoryFiles: filesByName(repository),
      root,
      version: 1,
      entries: [{ directory: root, file: "src/a.cpp", command: `${command} ${root}/src/a.cpp` }],
      dependencies: [join(root, "src/a.cpp"), join(root, "include/a.hpp")],
      hashFile: (path) => readFileSync(path, "utf8"),
    });
  const first = project(files);
  const second = project(files);
  const before = key(first);
  assert.equal(key(second), before);
  assert.notEqual(key(first, "cl -DX"), before);
  assert.notEqual(key(first, "cl", [...Object.keys(files), "src/a.hpp"]), before, "a new file that can shadow a header");
  assert.equal(key(first, "cl", [...Object.keys(files), "src/other.hpp"]), before);
  assert.equal(key(first, "cl @flags.rsp"), null, "a response file cannot be keyed");
  for (const name of ["src/a.cpp", "include/a.hpp", ".clang-tidy"]) {
    writeFileSync(join(second, name), "changed");
    assert.notEqual(key(second), before, name);
    writeFileSync(join(second, name), files[name]);
  }
  writeFileSync(join(second, "include/.clang-tidy"), "InheritParentConfig: true");
  assert.notEqual(key(second), before, "a new config above a header");
  writeFileSync(join(second, "include/.clang-tidy"), "ExtraArgs: ['-DX']");
  assert.equal(key(second), null, "extra arguments cannot be keyed");
  rmSync(first, { recursive: true });
  rmSync(second, { recursive: true });
});

const CLEAN_HEADER = "#pragma once\ninline int twice(int value) { return value + value; }\n";
const BAD_HEADER = "#pragma once\ninline int twice(int value) { int BadName = value; return value + BadName; }\n";

test("real tools: only what a change reaches is checked again, and a planted error fails it", { skip: !existsSync(join(llvmBin, "clang-tidy.exe")) && "no pinned LLVM" }, async () => {
  const root = project({
    ".clang-tidy": "Checks: '-*,readability-identifier-naming'\nWarningsAsErrors: '*'\nHeaderFilterRegex: '.*'\nCheckOptions:\n  readability-identifier-naming.VariableCase: lower_case\n",
    "include/twice.hpp": CLEAN_HEADER,
    "src/uses.cpp": '#include "twice.hpp"\nint uses(int value) { return twice(value); }\n',
    "src/alone.cpp": "int alone(int value) { return value; }\n",
  });
  spawnSync("git", ["init", "--quiet"], { cwd: root });
  const files = ["src/uses.cpp", "src/alone.cpp"];
  const database = join(root, "build");
  mkdirSync(database);
  const compiler = join(llvmBin, "clang-cl.exe").replaceAll("\\", "/");
  writeFileSync(join(database, "compile_commands.json"), JSON.stringify(files.map((file) => ({
    directory: database,
    file: join(root, file),
    command: `"${compiler}" /nologo -I"${join(root, "include")}" /c -- "${join(root, file)}"`,
  }))));
  const lines = [];
  const log = console.log;
  const run = async (useCache = true) => {
    lines.length = 0;
    console.log = (line) => lines.push(String(line));
    try {
      return await runTidy({ root, database, files, llvmBin, llvmVersion: pins.llvm, useCache, env: { ...process.env, RETREAT_TIDY_CACHE: join(root, "cache") } });
    } finally {
      console.log = log;
    }
  };
  const checked = () => Number(/tidy checks (\d+) of/.exec(lines.join("\n"))[1]);
  try {
    assert.deepEqual(await run(), []);
    assert.equal(checked(), 2);
    assert.deepEqual(await run(), []);
    assert.equal(checked(), 0);

    writeFileSync(join(root, "include/twice.hpp"), BAD_HEADER);
    assert.deepEqual(await run(), ["src/uses.cpp"], "the file that includes the changed header");
    assert.equal(checked(), 1);
    assert.deepEqual(await run(), ["src/uses.cpp"], "a failure is never recorded");

    writeFileSync(join(root, "include/twice.hpp"), CLEAN_HEADER);
    writeFileSync(join(root, "src/alone.cpp"), "int alone(int value) { int BadName = value; return BadName; }\n");
    assert.deepEqual(await run(), ["src/alone.cpp"], "a changed source");

    writeFileSync(join(root, "src/alone.cpp"), "int alone(int value) { return value; }\n");
    assert.deepEqual(await run(false), []);
    assert.equal(checked(), 2, "--no-cache checks everything");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
