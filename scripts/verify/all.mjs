#!/usr/bin/env node
// The whole check of Retreat-CoreSDK (made from the engine's `scripts/checks/template/all.mjs` by task C1) (the check queue runs exactly `node scripts/verify/all.mjs`). Options and lanes: the
// engine's `scripts/checks/run_checks.mjs`; gate fields: `scripts/checks/gate_list.mjs`.
//
//   node scripts/verify/all.mjs [--risk low|medium]     finished-task check
//   node scripts/verify/all.mjs --fast                  formats and the tests of what changed
//
// Its C++ gates use `scripts/cpp/cpp.mjs` (the shim; CoreSDK is its own CoreSDK) building in `cpp/build/`; the
// node tests of the tooling are the `node_tests` gate. Check logs land in the gitignored `target/checks/`.
// Release tests also run at low risk when the RNG, the shared CMake or the toolchain pins change (`simulationMath`).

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

/** Where a change can alter the bits a simulation computes: the RNG, the compile flags, the pinned toolchain. */
const SIMULATION_MATH = ["cpp/retreat_coresdk_rng/**", "cpp/retreat_coresdk_math/**", "cpp/cmake/**", "cpp/toolchain.json", "cpp/CMakePresets.json", "cpp/tools/toolchain.mjs", "migration/reference/rng_sequences.json"];

/** The gates of the frozen Rust crate: skipped when no Rust input changed (engine `scripts/checks/rust_inputs.mjs`). */
export const RUST_GATES = ["test", "clippy", "wasm32"];

export const GATES = [
  // No `cargo fmt` gate: the frozen Rust crate was never rustfmt-formatted (its CI never ran fmt) and Rust is frozen for
  // the C++ migration (root CLAUDE.md), so formatting it would be an edit. CI runs `cargo test` and the wasm32 check only.
  { name: "test", pool: "cargo", mode: "both", uses: ["target-debug"], run: ["cargo", "test", "--workspace"], fastArgs: ["--workspace"] },
  { name: "clippy", pool: "cargo", uses: ["target-debug"], run: ["cargo", "clippy", "--workspace", "--all-targets", "--", "-D", "warnings"] },
  { name: "wasm32", pool: "cargo", mode: "both", uses: ["target-wasm32-debug"], run: ["cargo", "check", "--workspace", "--target", "wasm32-unknown-unknown"] },
  { name: "node_tests", pool: "tool", mode: "both", run: ["node", "--test", "cpp/tools/*.test.mjs"] },
  ...cppGates({ simulationMath: SIMULATION_MATH, simulationFolders: ["cpp/retreat_coresdk_math"] }),
];

if (process.argv[1] && resolve(process.argv[1]) === SELF) {
  const { runChecks } = await load("run_checks.mjs");
  process.exit(await runChecks({ root: ROOT, entries: GATES, frozenRust: RUST_GATES, argv: process.argv.slice(2), title: "checks" }));
}
