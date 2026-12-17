// Tests of tidy.mjs: which sources are checked again. The second half runs the pinned clang-tidy and
// clang-scan-deps on a tiny project (skipped on a machine without them, where nothing runs tidy either); the cache rules
// run with in-process stand-ins for both, so every test stays within 0.1 s.
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { asTidyCompiles, cacheKey, filesByName, parseMakeDependencies, pathKey, runTidy, scanDependencies, tidyOneFile, withoutRoot } from "./tidy.mjs";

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

/** A tiny project with a compile database for `files`; `{ root, database }`. */
function tidyProject(texts, files) {
  const root = project(texts);
  const database = join(root, "build");
  mkdirSync(database);
  const compiler = join(llvmBin, "clang-cl.exe").replaceAll("\\", "/");
  writeFileSync(join(database, "compile_commands.json"), JSON.stringify(files.map((file) => ({
    directory: database,
    file: join(root, file),
    command: `"${compiler}" /nologo -I"${join(root, "include")}" /c -- "${join(root, file)}"`,
  }))));
  return { root, database };
}

const TIDY_CONFIG = "Checks: '-*,readability-identifier-naming'\nWarningsAsErrors: '*'\nHeaderFilterRegex: '.*'\nCheckOptions:\n  readability-identifier-naming.VariableCase: lower_case\n";

/** The files a source reads: itself and the headers its `#include "x"` lines name in `<root>/include`. */
function readsOf(root, source) {
  const names = [...readFileSync(source, "utf8").matchAll(/#include "([^"]+)"/g)].map((match) => join(root, "include", match[1]));
  return [source, ...names];
}

/**
 * In-process stand-ins for clang-scan-deps (make output of what each source reads, as the real one writes it) and
 * clang-tidy (fails a source when it or a header it reads names `BadName`). So the cache rules run without the
 * ~60 ms each real process costs; the real tools are checked once each by the two tests after this one.
 */
function fakeTools(root) {
  const run = async (executable, args) => {
    if (executable === "fake-scan-deps") {
      const database = args.find((arg) => arg.startsWith("-compilation-database=")).slice("-compilation-database=".length);
      const rules = JSON.parse(readFileSync(database, "utf8")).map((entry, index) =>
        `${index}.obj: ${readsOf(root, entry.file).map((path) => path.replaceAll(" ", "\\ ")).join(" \\\n  ")}`);
      return { status: 0, stdout: `${rules.join("\n")}\n`, stderr: "" };
    }
    const file = args.at(-1);
    const bad = readsOf(root, join(root, file)).some((path) => readFileSync(path, "utf8").includes("BadName"));
    return bad ? { status: 1, stdout: `${file}:1:1: error: invalid case style for variable 'BadName'\n`, stderr: "" } : { status: 0, stdout: "", stderr: "" };
  };
  return { clangTidy: ["fake-clang-tidy"], scanDeps: "fake-scan-deps", run, repositoryPaths: () => ["include/twice.hpp", "src/uses.cpp", "src/alone.cpp"] };
}

/**
 * A two-source project (`src/uses.cpp` includes `include/twice.hpp`; `src/alone.cpp` includes nothing) and `tidy(useCache)`,
 * which runs `runTidy` on it with the stand-ins and returns `{ failed, checked }` (`checked`: sources not skipped).
 * `body(tidy, root)` runs inside; the project is deleted after.
 */
async function withFakeTidyProject(body) {
  const files = ["src/uses.cpp", "src/alone.cpp"];
  const { root, database } = tidyProject({
    ".clang-tidy": TIDY_CONFIG,
    "include/twice.hpp": CLEAN_HEADER,
    "src/uses.cpp": '#include "twice.hpp"\nint uses(int value) { return twice(value); }\n',
    "src/alone.cpp": ALONE_CLEAN,
  }, files);
  const tidy = async (useCache = true) => {
    const lines = [];
    const log = console.log;
    console.log = (line) => lines.push(String(line));
    try {
      const failed = await runTidy({ root, database, files, llvmBin, llvmVersion: pins.llvm, useCache, tools: fakeTools(root), env: { RETREAT_TIDY_CACHE: join(root, "cache"), RETREAT_TIDY_JOBS: "2" } });
      return { failed, checked: Number(/tidy checks (\d+) of/.exec(lines.join("\n"))[1]) };
    } finally {
      console.log = log;
    }
  };
  try {
    await body(tidy, root);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

const ALONE_CLEAN = "int alone(int value) { return value; }\n";

// Rule: a source that passed is recorded, and is not checked again while nothing it reads changed.
test("a pass is recorded and an unchanged source is not checked again", () =>
  withFakeTidyProject(async (tidy) => {
    assert.deepEqual(await tidy(), { failed: [], checked: 2 });
    assert.deepEqual(await tidy(), { failed: [], checked: 0 });
  }));

// Rule: a changed header re-checks only the sources that include it, and a failure is never recorded as a pass.
test("a changed header re-checks only its includers, and a failure is never recorded", () =>
  withFakeTidyProject(async (tidy, root) => {
    await tidy();
    writeFileSync(join(root, "include/twice.hpp"), BAD_HEADER);
    assert.deepEqual(await tidy(), { failed: ["src/uses.cpp"], checked: 1 }, "the file that includes the changed header");
    assert.deepEqual(await tidy(), { failed: ["src/uses.cpp"], checked: 1 }, "a failure is never recorded");
  }));

// Rule: a changed source is checked again.
test("a changed source is checked again", () =>
  withFakeTidyProject(async (tidy, root) => {
    await tidy();
    writeFileSync(join(root, "src/alone.cpp"), "int alone(int value) { int BadName = value; return BadName; }\n");
    assert.deepEqual(await tidy(), { failed: ["src/alone.cpp"], checked: 1 });
  }));

// Rule: `useCache: false` (`tidy --no-cache`) checks every source, even ones that passed unchanged.
test("--no-cache checks every source", () =>
  withFakeTidyProject(async (tidy) => {
    await tidy();
    assert.deepEqual(await tidy(false), { failed: [], checked: 2 });
  }));

const noLlvm = !existsSync(join(llvmBin, "clang-tidy.exe")) && "no pinned LLVM";

// Rule: the pinned clang-scan-deps' make output, read as `runTidy` reads it, lists a source and the header it includes.
test("real clang-scan-deps: a source's dependencies include its header", { skip: noLlvm }, async () => {
  const { root, database } = tidyProject({ "include/twice.hpp": CLEAN_HEADER, "src/uses.cpp": '#include "twice.hpp"\nint uses(int value) { return twice(value); }\n' }, ["src/uses.cpp"]);
  try {
    const entries = JSON.parse(readFileSync(join(database, "compile_commands.json"), "utf8"));
    const dependencies = await scanDependencies({ scanDeps: join(llvmBin, "clang-scan-deps.exe"), entries, jobs: 1, env: process.env });
    const read = dependencies.get(pathKey(join(root, "src/uses.cpp")));
    assert.deepEqual(read.map(pathKey), [join(root, "src/uses.cpp"), join(root, "include/twice.hpp")].map(pathKey));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

// Rule: the pinned clang-tidy, started as `runTidy` starts it (`-p <database> --quiet <file>`, the nearest `.clang-tidy`),
// passes a clean source and fails one whose included header breaks a check (`HeaderFilterRegex` reaches headers).
test("real clang-tidy: a clean source passes and a planted error in its header fails it", { skip: noLlvm }, async () => {
  const files = ["src/uses.cpp", "src/alone.cpp"];
  const { root, database } = tidyProject({
    ".clang-tidy": TIDY_CONFIG,
    "include/twice.hpp": BAD_HEADER,
    "src/uses.cpp": '#include "twice.hpp"\nint uses(int value) { return twice(value); }\n',
    "src/alone.cpp": "int alone(int value) { return value; }\n",
  }, files);
  try {
    const clangTidy = [join(llvmBin, "clang-tidy.exe")];
    const [uses, alone] = await Promise.all(files.map((file) => tidyOneFile({ clangTidy, database, file, root, env: process.env })));
    assert.notEqual(uses.status, 0, uses.output);
    assert.ok(uses.found && /BadName/.test(uses.output), uses.output);
    assert.equal(alone.status, 0, alone.output);
    assert.equal(alone.found, false, alone.output);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
