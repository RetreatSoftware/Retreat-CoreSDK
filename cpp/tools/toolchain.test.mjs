// node --test cpp/tools/toolchain.test.mjs
import assert from "node:assert/strict";
import { test } from "node:test";

import { fileURLToPath } from "node:url";

import { locations, readPins, toolchainProblems } from "./toolchain.mjs";

const CPP_DIR = fileURLToPath(new URL("..", import.meta.url));
const pins = readPins(CPP_DIR);
const matching = {
  llvm: pins.llvm, msvc: true, cmake: pins.cmake, ninja: pins.ninja, emsdk: pins.emsdk,
  vcpkg: true, sccache: pins.sccache, node_major: pins.node_major,
};

test("a machine that matches every pin has no problem", () => {
  assert.deepEqual(toolchainProblems(pins, matching), []);
});

test("a missing or different tool is named with what to install", () => {
  const problems = toolchainProblems(pins, { ...matching, llvm: "20.1.8", emsdk: null, vcpkg: false, msvc: false });
  assert.equal(problems.length, 4);
  assert.match(problems[0], new RegExp(`^LLVM: need ${pins.llvm}, found 20.1.8\\. Unpack`));
  assert.match(problems.join("\n"), /emsdk: need .*found nothing\..*emsdk install/);
  assert.match(problems.join("\n"), /vcpkg: need .*git clone/);
  assert.match(problems.join("\n"), /MSVC: need toolset/);
});

test("environment variables override the usual locations", () => {
  const found = locations(pins, { RETREAT_LLVM_ROOT: "L", EMSDK: "E", VCPKG_ROOT: "V" });
  assert.deepEqual(found, { llvm: "L", emsdk: "E", vcpkg: "V" });
});

test("the vcpkg baseline of the manifest is the pinned commit", async () => {
  const { readFileSync } = await import("node:fs");
  const manifest = JSON.parse(readFileSync(new URL("../vcpkg.json", import.meta.url), "utf8"));
  assert.equal(manifest["builtin-baseline"], pins.vcpkg_commit);
});

test("the vcpkg dependencies are built with the pinned MSVC toolset", async () => {
  const { readFileSync } = await import("node:fs");
  const triplet = readFileSync(new URL("../cmake/triplets/x64-windows-static-release.cmake", import.meta.url), "utf8");
  assert.ok(triplet.includes(`set(VCPKG_PLATFORM_TOOLSET_VERSION ${pins.msvc_toolset})`));
});

test("native dependencies are built with the pinned clang-cl, through a self-contained toolchain file", async () => {
  const { readFileSync } = await import("node:fs");
  const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8").replaceAll("\r\n", "\n");
  const triplet = read("../cmake/triplets/x64-windows-static-release.cmake");
  assert.ok(triplet.includes(`# LLVM ${pins.llvm}\n`), "the triplet names the pinned LLVM");
  assert.ok(triplet.includes("toolchains/clang-cl-port.cmake"));
  // vcpkg hashes the chain-loaded file but not what it includes: only vcpkg's own flags file may be included.
  const includes = read("../cmake/toolchains/clang-cl-port.cmake").split("\n").filter((line) => /^\s*include\(/.test(line));
  assert.deepEqual(includes, ['include("${_VCPKG_ROOT_DIR}/scripts/toolchains/windows.cmake")']);
});

test("the dawn overlay port is the pinned vcpkg's port plus the GLSL writer", async (context) => {
  const { readdirSync, readFileSync, existsSync } = await import("node:fs");
  const { join } = await import("node:path");
  const { fileURLToPath } = await import("node:url");
  const overlay = fileURLToPath(new URL("../cmake/vcpkg-ports/dawn", import.meta.url));
  const port = join(locations(pins).vcpkg, "ports", "dawn");
  if (!existsSync(port)) return context.skip("no vcpkg on this machine");
  const read = (folder, file) => readFileSync(join(folder, file), "utf8").replaceAll("\r\n", "\n");
  assert.deepEqual(readdirSync(overlay).sort(), readdirSync(port).sort());
  for (const file of readdirSync(port)) {
    const ours = read(overlay, file).replace(/^[ \t]*-DTINT_BUILD_GLSL_WRITER=ON\n/m, "");
    assert.equal(ours, read(port, file), `${file} differs: copy the port again and re-add the GLSL writer line`);
  }
});

test("the usrsctp overlay port is the pinned vcpkg's port plus the data chunk patch", async (context) => {
  const { readdirSync, readFileSync, existsSync } = await import("node:fs");
  const { join } = await import("node:path");
  const { fileURLToPath } = await import("node:url");
  const overlay = fileURLToPath(new URL("../cmake/vcpkg-ports/usrsctp", import.meta.url));
  const port = join(locations(pins).vcpkg, "ports", "usrsctp");
  if (!existsSync(port)) return context.skip("no vcpkg on this machine");
  const read = (folder, file) => readFileSync(join(folder, file), "utf8").replaceAll("\r\n", "\n");
  const added = ["900-data-chunk-validation.patch", "README.md"];
  assert.deepEqual(readdirSync(overlay).sort(), [...readdirSync(port), ...added].sort());
  for (const file of readdirSync(port)) {
    const ours = read(overlay, file)
      .replace(/^[ \t]*900-data-chunk-validation\.patch.*\n/m, "")
      .replace('"port-version": 5', '"port-version": 4');
    assert.equal(ours, read(port, file), `${file} differs: copy the port again and re-add the patch line and port-version`);
  }
});
