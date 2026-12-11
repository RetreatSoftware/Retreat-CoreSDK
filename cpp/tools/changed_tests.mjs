// Which C++ unit tests a change can reach (`cpp.mjs test-changed`, the `--fast` check). Pure apart
// from reading CMake's File API reply, so `changed_tests.test.mjs` checks the rule.
//
// A changed file belongs to the targets of the nearest folder above it that declares targets; its tests
// are the test executables of those targets and of every target that links them. A C++ file outside
// every such folder (the root CMakeLists, the presets, `coresdk.pin`) runs all. `.md` files and `*.test.mjs` tests cannot change what C++ builds, so they
// select nothing; the other `.mjs` tools (toolchain setup) are outside every library, so they run all.

import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

const TEST_SUFFIX = "_test";

/** The changed repository paths under `cppName` (the repository's C++ folder name) that can change what C++ builds or does. */
export function cppChanges(changed, cppName) {
  return changed.filter((path) => path.startsWith(`${cppName}/`) && !path.endsWith(".md") && !isToolTestOrShim(path));
}

/** A `.mjs` test or a tool of a repository that does not set up compiles (`.mjs` elsewhere under the C++ folder can: tools). */
function isToolTestOrShim(path) {
  return path.endsWith(".test.mjs");
}

/**
 * `targets`: `{ id, name, dir, dependencies: [id] }`, `dir` relative to the C++ folder ("." for its root).
 * Returns `{ all: true }` or `{ all: false, tests: [names] }`.
 */
export function selectTests(changed, targets, cppName) {
  const seeds = new Set();
  for (const path of cppChanges(changed, cppName)) {
    const inCpp = path.slice(cppName.length + 1);
    const above = targets.filter((target) => target.dir !== "." && inCpp.startsWith(`${target.dir}/`));
    if (above.length === 0) return { all: true };
    const nearest = Math.max(...above.map((target) => target.dir.length));
    above.filter((target) => target.dir.length === nearest).forEach((target) => seeds.add(target.id));
  }
  // Everything that links a seed, however indirectly.
  for (let grew = true; grew; ) {
    grew = false;
    for (const target of targets) {
      if (!seeds.has(target.id) && target.dependencies.some((id) => seeds.has(id))) {
        seeds.add(target.id);
        grew = true;
      }
    }
  }
  const tests = targets.filter((target) => seeds.has(target.id) && target.name.endsWith(TEST_SUFFIX));
  return { all: false, tests: tests.map((target) => target.name).sort() };
}

/** The file that asks CMake to write the target graph at its next configure. */
export function requestTargetGraph(buildDir) {
  return join(buildDir, ".cmake", "api", "v1", "query", "codemodel-v2");
}

/** The targets of a configured build folder, or `null` when CMake wrote no reply there. */
export function readTargets(buildDir) {
  const replyDir = join(buildDir, ".cmake", "api", "v1", "reply");
  if (!existsSync(replyDir)) return null;
  const read = (file) => JSON.parse(readFileSync(join(replyDir, file), "utf8"));
  const index = readdirSync(replyDir).filter((file) => file.startsWith("index-")).sort().at(-1);
  const codemodel = index && read(index).objects.find((object) => object.kind === "codemodel");
  if (!codemodel) return null;
  return read(codemodel.jsonFile).configurations[0].targets.map(({ jsonFile }) => {
    const target = read(jsonFile);
    return { id: target.id, name: target.name, dir: target.paths.source, dependencies: (target.dependencies ?? []).map((dependency) => dependency.id) };
  });
}
