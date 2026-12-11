# Retreat-CoreSDK

A shared, reusable toolbox of common utilities, mathematical functions, data structures, helper classes, and foundational abstractions used by the other Retreat projects (the engine and the gameplay modules).

This file contains project facts and rules only. Personal preferences belong in `CLAUDE.local.md`.

The root `../CLAUDE.md` also applies here. This file may narrow its scope (see "Status") but not relax its rules; its verification and infrastructure rules apply only once this repository has code that needs them.

## Status

Early stage. First crate: `retreat_rng` (Rust, frozen for the C++ migration) and its C++ port `cpp/retreat_coresdk_rng/`. CoreSDK is also
the home of the shared C++ tooling of every Retreat repository ("C++ tooling" below). Do not implement anything beyond what is
explicitly requested.

## Layout

Cargo workspace (`Cargo.toml`); one small crate per area under `crates/`:

- `crates/retreat_rng/` — `RetreatRng`, seeded deterministic random numbers (SplitMix64). Consumers: the engine's
  command-script runner and gameplay modules.

- `cpp/` — the C++ side: `CMakeLists.txt`, `CMakePresets.json`, `vcpkg.json`, `toolchain.json` (the pins of the whole PC), the canonical
  `.clang-format` and `.clang-tidy`, `cmake/` (`retreat_targets.cmake`, `toolchains/`, `triplets/`, `vcpkg-ports/`), `tools/` (`cpp.mjs` and its
  parts, with their `*.test.mjs`) and one folder per library: `retreat_coresdk_rng/` (SplitMix64, `retreat::coresdk_rng::RetreatRng`).
- `scripts/cpp/cpp.mjs` (the shim), `scripts/verify/all.mjs` (the whole check, run by the check queue), `migration/reference/` (golden output of the
  frozen Rust crate, captured by task G; `rng_sequences.json` is read by the C++ RNG test).

## C++ tooling (decided by task C1, 2026-12-11; the C++ rules are root `../CLAUDE.md`, "C++ rules")

CoreSDK cannot depend on the engine, so the shared C++ files moved here from the engine; every repository consumes them from a pinned CoreSDK
commit. **Why one pinned checkout, not FetchContent alone:** vcpkg triplets, overlay ports and the chainload toolchain are needed before CMake
runs (vcpkg installs inside the toolchain file), so a node tool must put CoreSDK on disk first; CMake's `FetchContent` then uses that same
checkout. An Opus advisor reviewed this.

- **The pin:** `<repo C++ folder>/coresdk.pin` (`url <git url>` and `commit <40 hex>`; CoreSDK itself has none). The shim fetches that commit once
  per PC into `C:/retreat-tools/coresdk/<12 hex>` (`RETREAT_CORESDK_CACHE` moves it; fetched into a temporary folder and renamed, so two sessions
  never share a half-made checkout). A commit never changes, so the folder cannot go stale, and every clone, worktree and queue clone compiles
  CoreSDK from one path (one sccache entry). `cpp.mjs` passes the folder as `RETREAT_CORESDK_CPP` (presets: triplets, overlay ports, chainload
  toolchain) and the repository's `retreat_deps.cmake` sets `FETCHCONTENT_SOURCE_DIR_RETREAT_CORESDK` to it, so the one checkout feeds both.
- **Local override:** `RETREAT_CORESDK_DIR=<a CoreSDK checkout>` replaces the pin for development (a CoreSDK edit needs no push to be tried).
  Every run prints it; `queue_submit.mjs` refuses while it is set.
- **Bumping the pin takes two queue rounds:** submit the CoreSDK change first and wait for the pass, then `git pull --ff-only` and put the new
  `origin/main` commit in the consumer's `coresdk.pin` (never a local-only commit: the queue and CI fetch from GitHub), then submit the consumer.
- **The shim** `scripts/cpp/cpp.mjs` is the same file in every repository (only `CPP_FOLDER` differs) and holds no logic besides finding CoreSDK, so
  an old commit runs the tooling of its own pin. The tool is `cpp/tools/cpp.mjs`: `build|test <preset>`, `test-changed`, `format`, `format-check`,
  `tidy`, `check-toolchain`, `sync-config`. It serves any repository's C++ folder (`main({ root, cppDir, coresdkCpp })`; tests: `cpp/tools/*.test.mjs`).
- **Stale build folders:** a build folder configured from another source or build path (a moved queue clone) is deleted and configured again
  (`build_folder.mjs`); the stamp `retreat_toolchain.json` also holds the CoreSDK path, the presets and a hash of `cmake/{toolchains,triplets,vcpkg-ports}`,
  so a pin bump or an edit under the override deletes the preset's build folder and configures again (CMake alone never re-reads a changed chainload toolchain or triplet, and `--fresh` keeps Ninja's `.ninja_deps` with the old absolute paths, which broke the queue clone's build: measured on the first engine submission).
- **`.clang-format` / `.clang-tidy`:** canonical in `cpp/`; every other repository keeps a copy at its root (tools search only upwards).
  `format-check` fails when a copy differs; `cpp.mjs sync-config` rewrites the copies.
- **Check lanes:** `scripts/verify/all.mjs` = the Rust gates (test, clippy, wasm32; no `cargo fmt` gate: the frozen crate is not rustfmt-clean and CI never ran it), `node_tests` and `cppGates` (engine `scripts/checks/cpp_gates.mjs`), including
  `cpp_release_native` and `cpp_release_web` (`test native-release` / `web-release`): from risk medium, and at **low** when a changed file is under a
  `simulationMath` path (here `cpp/retreat_coresdk_rng/**`, `cpp/cmake/**`, `cpp/toolchain.json`). CoreSDK's changes to tooling are risk **high**
  (every repository depends on them). CI job `cpp` runs the same checks as the engine's, plus both release builds.
- **`retreat_coresdk_rng`:** same algorithm and meaning as the Rust crate; `RetreatRng::from_seed/next_u64/next_f32/range_f32`, equality and copy (rollback
  snapshots it). Rust panics on an invalid `range_f32`; C++ returns `std::unexpected(RngError::InvalidRange)` without advancing the generator. The
  float rounding guard uses bit arithmetic for `next_down`, not libm. The test reads `migration/reference/rng_sequences.json` (embedded in the
  wasm test, which cannot see files) and every sequence matches bit for bit on `native-debug`, `native-release`, `native-asan`, `web-dev`,
  `web-release`. Rust tests replaced: listed at the top of `tests/rng_test.cpp`. The folder is `retreat_coresdk_rng/` (the naming rule), not the
  `cpp/retreat_rng/` of the task text.
- **The engine's `retreat_engine_probe`** (toolchain proof: contraction, `/GF-`) stays in the engine; it is not CoreSDK code.

## Decisions

- **`retreat_rng` implements its algorithm itself (SplitMix64) and has no dependencies.** A seed must produce the same
  sequence on every platform and in every version (scripts, replays and native-vs-WASM checks depend on it); with our
  own algorithm, no dependency update can change it. Changing an existing seed's output is a breaking change; the
  reference-vector test guards it. Not for security (predictable by design). Revisit if a better-quality generator
  is needed (e.g. xoshiro256**), as a new type, not by changing `RetreatRng`.

## What belongs here

CoreSDK holds generic building blocks that are shared across modules and the engine, and that carry no game meaning: math, geometry, random numbers, timers, collections, curves, error types, and similar.

**Test:** would this make sense in a non-game Rust program? If yes, it can belong here. If it only makes sense inside a game, it does not.

**Does not belong here:**
- Shared gameplay concepts (an item, a damage event, health). They define how modules cooperate and live in the engine's public API / contract crates.
- Code that depends on engine types. It is not generic.
- Code used by only one module or only the engine. It stays where it is used.

## How things get added

- **Promote on second use.** A helper starts inside the first module (or the engine) that needs it. When a second consumer needs it, move it here. Do not add code speculatively.
- Everything shared across modules that is generic goes here; never duplicate it between modules and never put it in the engine.

## Constraints

- Depends on nothing else in Retreat. Dependency direction is: CoreSDK, then contract crates, then engine and modules, then a game. Never reverse it.
- Must build for both native and `wasm32-unknown-unknown`. No threads, filesystem, or sockets unless gated and not required by consumers.
- Split by area into small crates, so a consumer only pulls in what it uses.
- This is the repository most sensitive to change: a change reaches every module and the engine. Keep the public surface small, test it thoroughly, and version it carefully. Breaking changes need a deliberate decision.

## Working rules

- Keep the initial implementation as simple as reasonably possible.
- Do not modify sibling repositories from this one without being asked.
- Write documentation and code comments in English.
