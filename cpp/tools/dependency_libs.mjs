// The guard for task T2: every static library vcpkg installed for the native presets was compiled by clang-cl with
// string pooling off. A port that calls `cl` by name or through MSBuild would mix compilers again without any error
// at build time; the programs then crash at start-up (engine CLAUDE.md, "C++ toolchain").
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export const NATIVE_TRIPLET = "x64-windows-static-release";

// Raise when a rule below changes, so a remembered pass of unchanged libraries is checked again.
const RULES_VERSION = 1;

/**
 * What is wrong with one library, from its `llvm-nm -a` listing (one block per member, headed `name:`). cl.exe and
 * ml64 mark every object with `@comp.id`; clang and nasm never do.
 */
export function libraryProblems(listing) {
  const members = listing.replaceAll("\r\n", "\n").split(/\n\n+/);
  // A DLL's import library (DXC's prebuilt dxcompiler.lib) holds no compiled code, only Microsoft's import tables:
  // those members define only import symbols, `.idata` sections and the tools' marks.
  const isImportMember = (member) => /_IMPORT_DESCRIPTOR|_NULL_THUNK_DATA| [Tt] __imp_/.test(member) && !/ [Tt] \.text/m.test(member);
  const problems = [];
  if (members.some((member) => / @comp\.id$/m.test(member) && !isImportMember(member))) {
    problems.push("holds objects compiled by MSVC (cl.exe or ml64; assemble with llvm-ml or nasm), not clang-cl");
  }
  if (members.some((member) => / \?\?_C@/.test(member))) problems.push("pools string literals (`??_C@`): /GF- did not reach the port");
  return problems;
}

/** Every `.lib` under a folder, `manual-link/` included (gtest_main is there), as sorted relative paths. */
export function librariesUnder(folder) {
  return readdirSync(folder, { recursive: true }).map((name) => name.replaceAll("\\", "/")).filter((name) => name.toLowerCase().endsWith(".lib")).sort();
}

/**
 * Checks `<installedDir>/x64-windows-static-release/lib`; returns one message per bad library. A passing folder is
 * remembered by the name, size and time of its libraries, so an unchanged one costs a directory listing.
 */
export function checkDependencyLibs(installedDir, llvmBin) {
  const libDir = join(installedDir, NATIVE_TRIPLET, "lib");
  if (!existsSync(libDir)) return [];
  const libraries = librariesUnder(libDir);
  const key = JSON.stringify([RULES_VERSION, ...libraries.map((name) => {
    const { size, mtimeMs } = statSync(join(libDir, name));
    return [name, size, Math.round(mtimeMs)];
  })]);
  const passFile = join(installedDir, "retreat_clang_libs.json");
  if (existsSync(passFile) && readFileSync(passFile, "utf8") === key) return [];

  const problems = [];
  for (const name of libraries) {
    const result = spawnSync(join(llvmBin, "llvm-nm.exe"), ["-a", join(libDir, name)], { encoding: "utf8", maxBuffer: 2 ** 30, windowsHide: true });
    if (result.status !== 0) problems.push(`${name}: llvm-nm failed (${result.error?.message ?? result.stderr.slice(0, 200)})`);
    else problems.push(...libraryProblems(result.stdout).map((problem) => `${name}: ${problem}`));
  }
  if (problems.length === 0) writeFileSync(passFile, key);
  return problems;
}
