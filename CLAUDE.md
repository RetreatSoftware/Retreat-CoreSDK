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
  parts, with their `*.test.mjs`) and one folder per library: `retreat_coresdk_rng/` (SplitMix64, `retreat::coresdk_rng::RetreatRng`) and `retreat_coresdk_math/` (deterministic math, below).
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
  an old commit runs the tooling of its own pin. The tool is `cpp/tools/cpp.mjs`: `build|test <preset>`, `test-changed`, `format`, `format-check` (files in batches under Windows' command-line limit, `tools/batches.mjs`),
  `tidy [--no-cache]`, `check-toolchain`, `sync-config`. It serves any repository's C++ folder (`main({ root, cppDir, coresdkCpp })`; tests: `cpp/tools/*.test.mjs`).
- **Stale build folders:** a build folder configured from another source or build path (a moved queue clone) is deleted and configured again
  (`build_folder.mjs`); the stamp `retreat_toolchain.json` also holds the CoreSDK path, the presets and a hash of `cmake/{toolchains,triplets,vcpkg-ports}`,
  so a pin bump or an edit under the override deletes the preset's build folder and configures again (CMake alone never re-reads a changed chainload toolchain or triplet, and `--fresh` keeps Ninja's `.ninja_deps` with the old absolute paths, which broke the queue clone's build: measured on the first engine submission).
- **No vcpkg applocal step** (2026-12-16, after task MC): `cpp.mjs` configures with `-DVCPKG_APPLOCAL_DEPS=OFF` (`CONFIGURE_ARGS`). vcpkg's
  `z-applocal` ran `vcpkg.exe` after every exe link; under parallel builds starting it failed with a Windows sharing violation, seen as
  "The process cannot access the file because it is being used by another process" on a test link in queue runs and local builds (reproduced:
  16 parallel loops, 51 of 8622 starts failed; linking never did). Nothing needs the step: the triplets are static and the engine's CMake copies
  `dxcompiler.dll` / `dxil.dll` itself. A new runtime DLL is copied the same explicit way. No build retry: a lock that remains is a real failure.
- **No sccache direct mode** (task U3, 2026-12-13): `cpp.mjs` sets `SCCACHE_DIRECT=false`. A direct hit replays the stored dependency file, so a
  checkout got the header paths of whoever compiled first: missed rebuilds, and in the queue clone "Filename longer than 260 characters". `build`
  also fails, naming the file, when a preset depends on another checkout's `build/vcpkg_installed`.
- **Fast tidy** (task Q2, 2026-12-13; `tools/tidy.mjs`). `tidy` still checks every source, but several at once (all hardware threads;
  `RETREAT_TIDY_JOBS`), and skips a source whose inputs are unchanged since it last passed. Before, one clang-tidy process took 19-30 min
  in the queue. **There is no selection by changed files:** a source's key is the content of everything clang-tidy reads for it (the source
  and every include, from `clang-scan-deps`; its compile commands; the `.clang-tidy` files that apply; where the repository has files with
  those names, or names asked by `__has_include`, so a new header that shadows one counts; clang-tidy.exe; the pinned LLVM; `tidy.mjs`).
  So a header change re-checks its includers and a config, flag or tool change re-checks what it can affect, with no list of "wide"
  headers to keep. Only passes are recorded. Response files and `ExtraArgs*` in a config are never cached. Checkout paths are
  replaced in the key, so worktrees and queue clones share passes (`C:/retreat-tools/tidy-cache`, `RETREAT_TIDY_CACHE`; unused entries
  go after 30 days; a cache error costs time, never the result). `tidy --no-cache` checks everything again: use it if a result is ever doubted.
  CI has no cache and only gains the parallel run. **Measured** (engine, 214-230 sources, 12 threads, other sessions building): full without
  a cache 436 s; nothing changed 14 s; one source changed 57 s wall (26 s tidy); a library header (3 includers) 95 s; `world.hpp` of
  the engine api (66 includers) 93 s. Nearly all the cost is `clang-analyzer-*` on test files (`world_test.cpp`: 92 s, 3 s without it);
  it stays, as dropping a check is not this tool's decision.
  **Tests** (`tidy.test.mjs`, each within 0.1 s, task Q4a 2026-12-17): the cache rules run `runTidy` with in-process
  stand-ins for clang-scan-deps, clang-tidy and git (`tools.run`, `tools.repositoryPaths`; the defaults are the real
  ones), one rule per test; the pinned clang-scan-deps (`scanDependencies`) and clang-tidy (`tidyOneFile`) run once
  each on a tiny project. Before, one test ran the real tools seven times (about 2 s).
- **`.clang-format` / `.clang-tidy`:** canonical in `cpp/`; every other repository keeps a copy at its root (tools search only upwards).
  `format-check` fails when a copy differs; `cpp.mjs sync-config` rewrites the copies.
- **Line endings** (task Q3, 2026-12-14; `tools/line_endings.mjs`). The rule is root `../CLAUDE.md`, "C++ rules".
  `.gitattributes` does not rewrite a file already checked out, so `format-check` passes each CRLF `.cpp`/`.hpp` to clang-format
  as LF text on stdin (nothing is written: the check runs beside builds that read the files), and `format` rewrites it to LF.
  Why not only the attributes: the queue's clones and older worktrees keep CRLF until a file changes.
- **Tests that always run** (`changed_tests.mjs`): `test-changed` selects tests by the target graph, which cannot see a test
  that reads files it does not link. A repository lists such test targets in `<C++ folder>/always_tests.json` (a JSON array);
  they run on every C++ change, and a name no target has fails the run. Retreat-Modules lists its manifest check.
- **Check lanes:** a check runs only the automated tests (the user's rule, 2026-12-17; root `CLAUDE.md`, "When to run which
  checks"): `node_tests`, `cpp_native`, `cpp_web`, and the Rust `test` when a Rust input changed. The other gates of
  `scripts/verify/all.mjs` (lint, wasm32, format, tidy, ASan, release) are tools run by name (`--only <gate>`). CI runs the same tests.
- **`retreat_coresdk_rng`:** same algorithm and meaning as the Rust crate; `RetreatRng::from_seed/next_u64/next_f32/range_f32`, equality and copy (rollback
  snapshots it). Rust panics on an invalid `range_f32`; C++ returns `std::unexpected(RngError::InvalidRange)` without advancing the generator. The
  float rounding guard uses bit arithmetic for `next_down`, not libm. The test reads `migration/reference/rng_sequences.json` (embedded in the
  wasm test, which cannot see files) and every sequence matches bit for bit on `native-debug`, `native-release`, `native-asan`, `web-dev`,
  `web-release`. Rust tests replaced: listed at the top of `tests/rng_test.cpp`. The folder is `retreat_coresdk_rng/` (the naming rule), not the
  `cpp/retreat_rng/` of the task text.
- **Native dependencies are built with clang-cl** (task T2, 2026-12-13; before, cl.exe built every port and mixing the two crashed, engine
  `CLAUDE.md` "C++ toolchain"). `triplets/x64-windows-static-release.cmake` chain-loads `toolchains/clang-cl-port.cmake`: it names the pinned
  LLVM's `clang-cl`/`lld-link`/`llvm-lib`, sets `CMAKE_NINJA_CMCLDEPS_RC OFF` (FreeType's `.rc`) and then **includes vcpkg's `windows.cmake`**,
  whose `/MT /O2 /Z7` flags chain-loading would otherwise drop. It needs `_VCPKG_ROOT_DIR` in `CMAKE_TRY_COMPILE_PLATFORM_VARIABLES`. The triplet
  also sets `VCPKG_LOAD_VCVARS_ENV ON`, passes `RETREAT_LLVM_ROOT` through untracked, and builds ports with `/GF-`.
  - **What a rebuild depends on:** vcpkg hashes the triplet, the chain-loaded file (not what it includes: `toolchain.test.mjs` allows only
    `windows.cmake`) and the bytes of `clang-cl.exe`, so an LLVM bump rebuilds everything and another install path does not. Never set
    `VCPKG_DISABLE_COMPILER_TRACKING`. An MSVC patch update within toolset 14.52 no longer rebuilds (cl.exe is not hashed).
    `cpp/cmake/.gitattributes` keeps triplets, toolchains and overlay ports LF: with CRLF checkouts two clones would not share packages.
  - **Guard** (`tools/dependency_libs.mjs`, run by `cpp.mjs` after every native configure): every `vcpkg_installed` `.lib` is listed with
    `llvm-nm`; a `@comp.id` symbol (cl.exe or ml64 object) or a pooled literal `??_C@` fails the build, naming the library. Import libraries of
    prebuilt DLLs (DXC) are exempt. A port that calls `cl` by name or uses MSBuild is caught here.
  - **Measured** (12-thread PC, other sessions idle or light): cold engine dependencies about 27 min, 3.1 GB of vcpkg build trees,
    658 MB installed. The change rebuilds every native package once, and web packages once too (their host tools changed ABI).
    For a long cold build, a second vcpkg clone at the pinned commit (`VCPKG_ROOT`) has its own lock and does not block other sessions; the
    binary cache is shared.
- **Overlay ports** (`cpp/cmake/vcpkg-ports/`): `dawn` (GLSL writer; engine `CLAUDE.md` "C++ renderer") and `usrsctp` (task U3, 2026-12-13:
  upstream patch 1330843, because 0.9.5.0 aborts a browser client's connection under packet loss; why and when to drop it: the port's
  `README.md`). Each has a test in `toolchain.test.mjs` that compares it with the pinned vcpkg's port.
- **The engine's `retreat_engine_probe`** (toolchain proof: contraction, `/GF-`) stays in the engine; it is not CoreSDK code.

## C++ math (`cpp/retreat_coresdk_math/`, task P1, 2026-12-11)

Namespace `retreat::coresdk_math`, target `retreat_coresdk_math`. The deterministic math of simulation **and** gameplay (the orchestrator put it
here, not in the engine, because gameplay needs it too). An Opus advisor reviewed the design; its changes are in.

- **Files (one job each):** `scalar.hpp` (`min_of`, `max_of`, `clamp`, `abs_of`, `to_i32_truncated|rounded|floor`), `vec3.hpp`, `quat.hpp` (with `Axes`,
  `axes_of`, `integrate`, `quat_from_axis_angle`), `mat3.hpp` (row-major; `rotate_diagonal`, `mat3_from_quat`), `trig.hpp` + `src/trig.cpp`,
  `float_env.hpp` + `src/float_env.cpp`. Value types have constructors (tidy forbids positional aggregate init). `vec2.hpp` (`Vec2`, `UVec2`: plain values, first user the navigation grid).
- **Trig names are `sine`, `cosine`, `sine_cosine`, `arctangent`, `arctangent2`, `arcsine`, `arccosine`, never `sin`/`cos`/`atan2`.** An unqualified `sin(x)`
  inside a namespace can silently find the C library's `::sin` from `<math.h>`; these names exist in no standard header. (The root `CLAUDE.md` rule that
  names `sin`/`cos`/`atan2` means these.) Simulation code never calls `std::sin|cos|tan|atan|asin|acos|exp|pow|fmin|fmax|lerp|hypot` or their `*f` forms.
- **How trig is computed:** in `double` with only `+ - * / ` (correctly rounded everywhere), fixed operation order, rounded once to float: Cody-Waite
  reduction with pi/2 in three pieces (two 32-bit pieces, so `k * piece` is exact for |k| < 2^21), Taylor kernels (sin to r^15, cos to r^16), atan by a
  pi/8 reduction and a 24-term series. **Domain:** `|angle| <= max_angle_radians` (1e6). Outside it, and for NaN/infinite input, the result is the one
  constant NaN `math_nan()` (bits `0x7fc00000`; x86's own NaN has the sign bit set, wasm's does not, so a computed NaN would differ by target).
  `arcsine`/`arccosine` of |x| > 1 are NaN as in libm (clamp before, when rounding can push a dot product past 1). `arctangent2` zeros follow libm
  (`atan2(+0, -x) = pi`). Non-finite `arctangent2` input gives NaN.
- **Accuracy (tested against the C library in double):** within 1 float ulp of the exact value, for sine/cosine over |angle| up to 1e6, near multiples of
  pi/2, for atan/atan2/asin/acos on grids. **Rust differences:** the Rust build called `bevy::math::ops` (libm: within 1 ulp too, but not always the same
  float), so a gameplay value can differ from a Rust golden in the last bit. Compare golden values with a tolerance of a few ulp; never record a C++ value
  as the Rust one. Not provided (add with a user): `exp`, `pow`, `tan`, `hypot`.
- **Float to int** clamps to the int range and maps NaN to 0 (`to_i32_*`); `to_i32_rounded` breaks ties away from zero; `to_i32_floor` is the grid-cell function.
  `min_of(a, b)` is `b < a ? b : a`, `max_of` is `a < b ? b : a`, `clamp` keeps a NaN `v`.
- **Float environment:** `check_float_environment()` reads MXCSR (x86-64) and fails on flush-to-zero, denormals-are-zero or a changed rounding mode, with
  a message that says what to do; it never sets the register. A simulation step calls it first. Always ok on wasm.
- **Header-only inline operators compile with the consumer's flags:** `-ffp-contract=off` (set by `retreat_apply_options`) must stay on and `-mfma` off in
  every consumer, or `a * b + c` fuses and bits differ from wasm.
- **Tests:** `retreat_coresdk_math_test` (scalar, vector, quaternion, trig, float environment). `Trig.ResultsAreBitIdenticalOnEveryTarget` hashes 240000 results
  and is equal on `native-debug`, `native-release`, `native-asan`, `web-dev` and `web-release` (checked by running all five, 2026-12-11); re-record the
  constant only for an intended change, with the reason in the commit. Not done: a grep gate that bans the C library calls above in simulation folders
  (a review rule until then).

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
