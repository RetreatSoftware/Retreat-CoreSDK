// node --test cpp/tools/build_folder.test.mjs
import assert from "node:assert/strict";
import { test } from "node:test";

import { cacheValue, normalizePath, staleReason } from "./build_folder.mjs";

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
