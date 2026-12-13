// node --test cpp/tools/build_folder.test.mjs
import assert from "node:assert/strict";
import { test } from "node:test";

import { cacheValue, normalizePath, foreignDependency, staleReason } from "./build_folder.mjs";

const cache = (source, build) =>
  `CMAKE_CACHEFILE_DIR:INTERNAL=${build}\nCMAKE_HOME_DIRECTORY:INTERNAL=${source}\nOTHER:STRING=x\n`;
const expected = { sourceDir: "C:\\work\\Retreat_Engine_3D\\engine", buildDir: "C:\\work\\Retreat_Engine_3D\\engine\\build\\native-debug" };

test("a never configured folder is not stale", () => {
  assert.equal(staleReason(null, expected), null);
});

test("the same folders in another spelling are not stale", () => {
  assert.equal(staleReason(cache("c:/work/retreat_engine_3d/engine", "C:/work/Retreat_Engine_3D/engine/build/native-debug"), expected), null);
});

test("a moved source folder names both paths", () => {
  const reason = staleReason(cache("C:/AppData/queue/old/engine", "C:/work/Retreat_Engine_3D/engine/build/native-debug"), expected);
  assert.match(reason, /configured from C:\/AppData\/queue\/old\/engine, now the source is C:\\work/);
});

test("a moved build folder is stale", () => {
  assert.match(staleReason(cache("C:/work/Retreat_Engine_3D/engine", "D:/elsewhere"), expected), /configured in D:\/elsewhere/);
});

test("cacheValue reads one entry and normalizePath one spelling", () => {
  assert.equal(cacheValue(cache("S", "B"), "OTHER"), "x");
  assert.equal(cacheValue(cache("S", "B"), "MISSING"), null);
  assert.equal(normalizePath("C:\\A\\B\\"), "c:/a/b");
});

test("a dependency on another checkout's vcpkg_installed is named, its own and system headers are not", () => {
  const own = "a.o: #deps 3, deps mtime 1 (VALID)\n    C:\\work\\repo\\engine\\build\\vcpkg_installed\\web\\include\\glm\\glm.hpp\n    C:/retreat-tools/coresdk/x/cpp/a.hpp\n    ../vcpkg_installed/web/include/b.h\n";
  assert.equal(foreignDependency(own, "C:/Work/repo/engine"), null);
  const other = "    C:/old/repo/engine/build/vcpkg_installed/web/include/glm/glm.hpp";
  assert.equal(foreignDependency(`${own}${other}\n`, "C:/work/repo/engine"), other.trim());
});
