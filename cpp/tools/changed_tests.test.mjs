// node --test cpp/tools/changed_tests.test.mjs
import assert from "node:assert/strict";
import { test } from "node:test";

import { addAlwaysTests, cppChanges, selectTests } from "./changed_tests.mjs";

const target = (name, dir, dependencies = []) => ({ id: name, name, dir, dependencies });
const targets = [
  target("math", "retreat_engine_math"),
  target("math_test", "retreat_engine_math", ["math"]),
  target("physics", "retreat_engine_physics", ["math"]),
  target("physics_test", "retreat_engine_physics", ["physics"]),
  target("ui", "retreat_engine_ui"),
  target("ui_test", "retreat_engine_ui", ["ui"]),
];

test("Rust, documentation and other folders are not C++ changes", () => {
  assert.deepEqual(cppChanges(["crates/x/src/lib.rs", "engine/README.md", "scripts/web/a.mjs", "engine/tools/x.test.mjs"], "engine"), []);
  assert.deepEqual(selectTests(["CLAUDE.md"], targets, "engine"), { all: false, tests: [] });
});

test("a library's change runs its tests and the tests of what links it", () => {
  assert.deepEqual(selectTests(["engine/retreat_engine_math/include/v.hpp"], targets, "engine").tests, ["math_test", "physics_test"]);
  assert.deepEqual(selectTests(["engine/retreat_engine_ui/src/panel.cpp"], targets, "engine").tests, ["ui_test"]);
});

test("a change outside every library runs all tests", () => {
  for (const path of ["engine/CMakeLists.txt", "engine/CMakePresets.json", "engine/vcpkg.json", "engine/coresdk.pin", "engine/tools/toolchain.mjs"]) {
    assert.deepEqual(selectTests([path], targets, "engine"), { all: true }, path);
  }
});

test("the tests a repository always runs are added, and an unknown name fails", () => {
  const targets = [{ name: "a_test" }, { name: "manifest_test" }];
  assert.deepEqual(addAlwaysTests({ all: false, tests: ["a_test"] }, ["manifest_test"], targets), { all: false, tests: ["a_test", "manifest_test"] });
  assert.deepEqual(addAlwaysTests({ all: true }, ["manifest_test"], targets), { all: true });
  assert.throws(() => addAlwaysTests({ all: false, tests: [] }, ["gone_test"], targets), /gone_test/);
});
