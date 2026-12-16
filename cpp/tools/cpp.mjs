// The one way to build, test, format and lint a repository's C++ code, shared by every repository (decided by
// task C1, 2026-12-11). Not run directly: each repository's `scripts/cpp/cpp.mjs` is a fixed shim that finds
// the pinned Retreat-CoreSDK checkout (`<cpp folder>/coresdk.pin`, or RETREAT_CORESDK_DIR) and calls `main`.
//
//   node scripts/cpp/cpp.mjs build <preset>         configure and build (<cpp folder>/CMakePresets.json)
//   node scripts/cpp/cpp.mjs test <preset>          configure, build, ctest
//   node scripts/cpp/cpp.mjs test-changed [<base>]  native-debug: only the tests a change since <base>
//                                                   (default origin/main) can reach; nothing without C++ changes
//   node scripts/cpp/cpp.mjs format | format-check  clang-format (check also compares the config copies)
//   node scripts/cpp/cpp.mjs tidy [--no-cache]      clang-tidy over every C++ source (configures native-debug), at full
//                                                   width; unchanged sources that passed are not re-checked (tidy.mjs)
//   node scripts/cpp/cpp.mjs check-toolchain        says what to install; changes nothing
//   node scripts/cpp/cpp.mjs sync-config            copies CoreSDK's .clang-format/.clang-tidy to the repository root
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";

import { batchesByLength } from "./batches.mjs";
import { checkDependencyLibs } from "./dependency_libs.mjs";
import { rewriteWithLf, splitByLineEnding, unformattedAsLf } from "./line_endings.mjs";
import { foreignDependency, hashFolders, staleReason } from "./build_folder.mjs";
import { DEFAULT_BASE, changedFiles } from "./changed_files.mjs";
import { addAlwaysTests, cppChanges, readAlwaysTests, readTargets, requestTargetGraph, selectTests } from "./changed_tests.mjs";
import { runTidy } from "./tidy.mjs";
import { buildEnvironment, probeToolchain, readPins, toolchainProblems } from "./toolchain.mjs";

export const PRESETS = ["native-debug", "native-release", "native-asan", "web-dev", "web-release"];
// vcpkg's post-build step (`vcpkg.exe z-applocal`, once per linked exe) is off. The triplets are static, and the few
// DLLs there are (dxcompiler) are copied by the engine's CMake. Under parallel builds starting vcpkg.exe failed with a
// Windows sharing violation and failed the link step ("being used by another process"; 51 of 8622 starts, 2026-12-16).
export const CONFIGURE_ARGS = ["-DVCPKG_APPLOCAL_DEPS=OFF"];
const CONFIG_FILES = [".clang-format", ".clang-tidy"];
const USAGE = `usage: cpp.mjs build|test <${PRESETS.join("|")}> | test-changed [<base>] | format | format-check | tidy [--no-cache] | check-toolchain | sync-config`;

/**
 * `root`: the repository root; `cppDir`: its C++ folder (absolute: engine/, cpp/, modules/, ...);
 * `coresdkCpp`: the `cpp/` folder of the CoreSDK checkout in use (this repository's own when it is CoreSDK);
 * `argv`: the arguments after the script name. Returns the process exit code.
 */
export async function main({ root, cppDir, coresdkCpp, argv }) {
  const cppName = relative(root, cppDir).replaceAll("\\", "/");
  const [command, preset] = argv;
  const fail = (message) => {
    console.error(`cpp: ${message}`);
    process.exit(1);
  };

  // Decided before the toolchain is touched: a Rust-only --fast check must not configure anything (a
  // configure runs vcpkg, which waits for the PC's one install lock).
  let changed = null;
  if (command === "test-changed") {
    const found = changedFiles(root, preset ?? DEFAULT_BASE);
    if (Array.isArray(found)) {
      changed = found;
      if (cppChanges(changed, cppName).length === 0) {
        console.log("cpp: no C++ change, no C++ test to run");
        return 0;
      }
    } else console.log(`cpp: ${found.error}; running every test`);
  }

  const pins = readPins(coresdkCpp);
  const problems = toolchainProblems(pins, probeToolchain(pins));
  if (command === "check-toolchain") {
    for (const problem of problems) console.error(`check_toolchain: ${problem}`);
    if (problems.length > 0) return 1;
    console.log(`check_toolchain: OK (LLVM ${pins.llvm}, MSVC ${pins.msvc_toolset}, CMake ${pins.cmake}, ` +
      `Ninja ${pins.ninja}, emsdk ${pins.emsdk}, sccache ${pins.sccache}, vcpkg ${pins.vcpkg_commit.slice(0, 12)})`);
    return 0;
  }
  if (problems.length > 0) fail(problems.join("\ncpp: "));
  const { env } = buildEnvironment(pins);
  // The presets read this for the triplets, the chainload toolchain and the overlay ports.
  env.RETREAT_CORESDK_CPP = coresdkCpp.replaceAll("\\", "/");
  // sccache's direct mode replays the dependency file of whoever compiled first: after a hit from another checkout
  // (SCCACHE_BASEDIRS) Ninja watched that checkout's headers, and failed once its path was too long. With it off
  // sccache preprocesses here, which writes this checkout's paths.
  env.SCCACHE_DIRECT = "false";

  const run = (executable, args, cwd = cppDir) => {
    const result = spawnSync(executable, args, { cwd, env, stdio: "inherit", windowsHide: true });
    if (result.status !== 0) fail(`${executable} ${args.slice(0, 4).join(" ")} failed (exit ${result.status ?? result.error?.message})`);
  };

  /** The manifest's baseline must be the pinned vcpkg commit: one pin for the whole PC. */
  const manifestProblem = () => {
    const manifest = JSON.parse(readFileSync(join(cppDir, "vcpkg.json"), "utf8"));
    return manifest["builtin-baseline"] === pins.vcpkg_commit
      ? null
      : `${cppName}/vcpkg.json: builtin-baseline must be ${pins.vcpkg_commit} (CoreSDK cpp/toolchain.json vcpkg_commit), found ${manifest["builtin-baseline"]}`;
  };
  const manifest = manifestProblem();
  if (manifest) fail(manifest);

  /** Configures a preset when needed; from scratch when the toolchain, presets, CoreSDK or source path changed. */
  const configure = (presetName) => {
    const buildDir = join(cppDir, "build", presetName);
    const stampFile = join(buildDir, "retreat_toolchain.json");
    const presetsHash = createHash("sha256").update(readFileSync(join(cppDir, "CMakePresets.json"))).digest("hex");
    // What a configure reads from CoreSDK before CMake itself runs: a change there is not seen by CMake.
    const coresdkHash = hashFolders([join(coresdkCpp, "cmake", "toolchains"), join(coresdkCpp, "cmake", "triplets"), join(coresdkCpp, "cmake", "vcpkg-ports")]);
    const stamp = JSON.stringify({ ...pins, llvm_root: env.RETREAT_LLVM_ROOT, presets: presetsHash, coresdk_cpp: env.RETREAT_CORESDK_CPP, coresdk_files: coresdkHash, args: CONFIGURE_ARGS });
    const cachePath = join(buildDir, "CMakeCache.txt");
    const cacheText = existsSync(cachePath) ? readFileSync(cachePath, "utf8") : null;
    const stale = staleReason(cacheText, { sourceDir: cppDir, buildDir });
    if (stale) {
      console.log(`cpp: ${presetName} build folder is stale (${stale}); deleting it`);
      rmSync(buildDir, { recursive: true, force: true });
    }
    const configured = existsSync(join(buildDir, "build.ninja"));
    const current = existsSync(stampFile) && readFileSync(stampFile, "utf8") === stamp;
    if (configured && current) return;
    // A changed stamp deletes the folder instead of `--fresh`: `--fresh` keeps Ninja's `.ninja_deps` and `.ninja_log`, whose
    // absolute paths of an old checkout or CoreSDK location made the next build fail (found in the check queue's clone).
    // The objects come back from sccache; `vcpkg_installed` is outside this folder and kept.
    if (configured) {
      console.log(`cpp: ${presetName} was configured with other tools or paths; deleting its build folder`);
      rmSync(buildDir, { recursive: true, force: true });
    }
    const query = requestTargetGraph(buildDir);
    mkdirSync(dirname(query), { recursive: true });
    writeFileSync(query, "");
    console.log(`cpp: configuring ${presetName} (vcpkg installs here; it waits while another session's install holds the PC's lock)`);
    run("cmake", ["--preset", presetName, ...CONFIGURE_ARGS]);
    mkdirSync(buildDir, { recursive: true });
    writeFileSync(stampFile, stamp);
  };

  /** Fails when the preset's recorded dependencies name another checkout's build folder: Ninja would watch that. */
  const checkDependencies = (presetName) => {
    const buildDir = join(cppDir, "build", presetName);
    if (!existsSync(join(buildDir, ".ninja_deps"))) return;
    const result = spawnSync("ninja", ["-t", "deps"], { cwd: buildDir, env, encoding: "utf8", maxBuffer: 1 << 28, windowsHide: true });
    if (result.status !== 0) fail(`ninja -t deps failed in ${buildDir}: ${result.stderr || result.error?.message}`);
    const foreign = foreignDependency(result.stdout, cppDir);
    if (foreign) {
      fail(`${presetName} depends on a file of another checkout: ${foreign}. A compile cache replayed its dependency file. ` +
        `Delete ${buildDir} and build again (engine CLAUDE.md "C++ verification").`);
    }
  };

  /** Native dependencies are installed by the configure; fails before anything links a cl.exe-built one. */
  const checkDependencyCompiler = (presetName) => {
    if (!presetName.startsWith("native-")) return;
    const problems = checkDependencyLibs(join(cppDir, "build", "vcpkg_installed", "native"), join(env.RETREAT_LLVM_ROOT, "bin"));
    if (problems.length > 0) {
      fail([...problems, "every native dependency must be built by clang-cl (CoreSDK cpp/cmake/triplets and toolchains/clang-cl-port.cmake)"].join("\ncpp: "));
    }
  };

  const build = (presetName) => {
    configure(presetName);
    checkDependencyCompiler(presetName);
    checkDependencies(presetName);
    run("cmake", ["--build", "--preset", presetName]);
    checkDependencies(presetName);
  };

  /** Tracked and new C++ files with one of these extensions under the C++ folder (build/ is ignored by git). */
  const sources = (extensions) => {
    const patterns = extensions.map((extension) => `:(glob)${cppName}/**/*.${extension}`);
    const result = spawnSync("git", ["ls-files", "--cached", "--others", "--exclude-standard", "--", ...patterns], { cwd: root, encoding: "utf8", windowsHide: true });
    if (result.status !== 0) fail("git ls-files failed");
    return result.stdout.split("\n").filter((file) => file && existsSync(join(root, file)));
  };

  /** The files native-debug compiles, as lower-case absolute paths. */
  const compiledSources = (databaseFile) =>
    new Set(JSON.parse(readFileSync(databaseFile, "utf8")).map((entry) => resolve(entry.directory, entry.file).toLowerCase()));

  /** Where this repository keeps its copies of the canonical config files (none in CoreSDK: they are in `cpp/`). */
  const configCopies = () =>
    resolve(coresdkCpp) === resolve(cppDir) ? [] : CONFIG_FILES.map((name) => ({ name, copy: join(dirname(cppDir), name), canonical: join(coresdkCpp, name) }));
  const configProblems = () =>
    configCopies().flatMap(({ name, copy, canonical }) => {
      const same = existsSync(copy) && readFileSync(copy, "utf8").replaceAll("\r\n", "\n") === readFileSync(canonical, "utf8").replaceAll("\r\n", "\n");
      return same ? [] : [`${name} at the repository root differs from CoreSDK's canonical copy: run \`node scripts/cpp/cpp.mjs sync-config\``];
    });

  const llvmBin = join(env.RETREAT_LLVM_ROOT, "bin");
  if (command === "tidy" && preset !== undefined && preset !== "--no-cache") fail(USAGE);
  if (command === "build" || command === "test") {
    if (!PRESETS.includes(preset)) fail(USAGE);
    build(preset);
    if (command === "test") run("ctest", ["--preset", preset]);
  } else if (command === "test-changed") {
    configure("native-debug");
    checkDependencyCompiler("native-debug");
    const targets = readTargets(join(cppDir, "build", "native-debug"));
    const selected = changed && targets ? addAlwaysTests(selectTests(changed, targets, cppName), readAlwaysTests(cppDir), targets) : { all: true };
    if (selected.all) {
      run("cmake", ["--build", "--preset", "native-debug"]);
      run("ctest", ["--preset", "native-debug"]);
    } else if (selected.tests.length === 0) {
      console.log("cpp: no test links the changed files");
    } else {
      console.log(`cpp: testing ${selected.tests.join(", ")}`);
      run("cmake", ["--build", "--preset", "native-debug", "--target", ...selected.tests]);
      run("ctest", ["--preset", "native-debug", "-R", `^(${selected.tests.join("|")})$`]);
    }
  } else if (command === "format" || command === "format-check") {
    if (command === "format-check") {
      const configProblem = configProblems();
      if (configProblem.length > 0) fail(configProblem.join("\ncpp: "));
    }
    const clangFormat = join(llvmBin, "clang-format.exe");
    const { lf, crlf } = splitByLineEnding(root, sources(["cpp", "hpp"]));
    if (command === "format") rewriteWithLf(root, crlf);
    const mode = command === "format" ? ["-i"] : ["--dry-run", "--Werror"];
    for (const files of batchesByLength(command === "format" ? [...lf, ...crlf] : lf)) {
      run(clangFormat, [...mode, ...files], root);
    }
    if (command === "format-check") {
      const unformatted = unformattedAsLf({ root, files: crlf, clangFormat, env });
      if (unformatted.length > 0) fail(`not formatted (checked as LF; clang-format calls it <stdin>): ${unformatted.join(", ")}`);
    }
  } else if (command === "tidy") {
    // The compile database and the GoogleTest headers exist once native-debug is configured.
    configure("native-debug");
    const database = join(cppDir, "build", "native-debug");
    const compiled = compiledSources(join(database, "compile_commands.json"));
    const all = sources(["cpp"]);
    const files = all.filter((file) => compiled.has(resolve(root, file).toLowerCase()));
    // Web-only files (Emscripten headers) have no native compile entry. Named, so none is skipped silently.
    for (const file of all) if (!files.includes(file)) console.log(`cpp: tidy skips ${file} (not compiled natively)`);
    const failed = await runTidy({ root, database, files, llvmBin, llvmVersion: pins.llvm, env, useCache: preset !== "--no-cache" });
    if (failed.length > 0) fail(`clang-tidy failed on ${failed.length} file(s)`);
  } else if (command === "sync-config") {
    for (const { copy, canonical } of configCopies()) copyFileSync(canonical, copy);
    console.log(`cpp: ${configCopies().length} config file(s) copied from ${coresdkCpp}`);
  } else {
    fail(USAGE);
  }
  return 0;
}
