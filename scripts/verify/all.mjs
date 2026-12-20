#!/usr/bin/env node
// The whole check of Retreat-CoreSDK (made from the engine's `scripts/checks/template/all.mjs` by task C1) (the check queue runs exactly `node scripts/verify/all.mjs`). Options and lanes: the
// engine's `scripts/checks/run_checks.mjs`; gate fields: `scripts/checks/gate_list.mjs`.
//
//   node scripts/verify/all.mjs                         the automated tests
//   node scripts/verify/all.mjs --fast                  the tests of what changed
//
// Its C++ gates use `scripts/cpp/cpp.mjs` (the shim; CoreSDK is its own CoreSDK) building in `cpp/build/`; the
// node tests of the tooling are the `node_tests` gate. Check logs land in the gitignored `target/checks/`.

import { existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const SELF = fileURLToPath(import.meta.url);
const ROOT = resolve(SELF, "..", "..", "..");

/**
 * The shared runner's folder: `RETREAT_CHECKS_DIR` (the check queue sets it), else the engine checkout
 * beside this repository or beside a parent of it (a session worktree is a few folders down).
 */
function checksFolder() {
  const set = process.env.RETREAT_CHECKS_DIR;
  if (set && existsSync(join(set, "run_checks.mjs"))) return set;
  for (let folder = ROOT; folder !== dirname(folder); folder = dirname(folder)) {
    const found = join(folder, "Retreat-Engine-3D", "scripts", "checks");
    if (existsSync(join(found, "run_checks.mjs"))) return found;
  }
  throw new Error(`no check runner: clone Retreat-Engine-3D beside ${ROOT} or set RETREAT_CHECKS_DIR to its scripts/checks`);
}

const load = (file) => import(pathToFileURL(join(checksFolder(), file)).href);
const { cppGates } = await load("cpp_gates.mjs");

export const GATES = [
  { name: "node_tests", pool: "tool", mode: "both", run: ["node", "--test", "cpp/tools/*.test.mjs"] },
  ...cppGates({ simulationFolders: ["cpp/retreat_coresdk_math"] }),
];

if (process.argv[1] && resolve(process.argv[1]) === SELF) {
  const { runChecks } = await load("run_checks.mjs");
  process.exit(await runChecks({ root: ROOT, entries: GATES, argv: process.argv.slice(2), title: "checks" }));
}
