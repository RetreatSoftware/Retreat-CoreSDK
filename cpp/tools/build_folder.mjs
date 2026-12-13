// When a configured CMake build folder can no longer be reused. Pure apart from reading files, so
// `build_folder.test.mjs` checks the rules. Why: CMake keeps the source path and the toolchain it was first
// configured with; a queue clone that moved, or a changed triplet, left stale builds that failed oddly.
import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

/** One spelling of a path for comparing: forward slashes, lower case (Windows paths are case-insensitive). */
export function normalizePath(path) {
  return path.replaceAll("\\", "/").replace(/\/+$/, "").toLowerCase();
}

/**
 * The first dependency in `ninja -t deps` output that lies in another checkout's `build/vcpkg_installed`, or null.
 * Each C++ folder has its own, so such a path means the dependency file was not written by this build.
 */
export function foreignDependency(depsText, cppDir) {
  const own = `${normalizePath(cppDir)}/build/`;
  for (const line of depsText.split("\n")) {
    if (!line.startsWith(" ")) continue;
    const path = normalizePath(line.trim());
    if (path.includes("/build/vcpkg_installed/") && !path.startsWith(own)) return line.trim();
  }
  return null;
}

/** The value of `name` in the text of a CMakeCache.txt (`NAME:TYPE=value`), or null. */
export function cacheValue(cacheText, name) {
  const match = new RegExp(`^${name}:[A-Z]+=(.*)$`, "m").exec(cacheText);
  return match ? match[1].trim() : null;
}

/**
 * Why `buildDir` must be configured again from scratch, or null when it can be reused.
 * `cacheText`: its CMakeCache.txt (null when never configured). `expected`: `{ sourceDir, buildDir }`.
 * A build folder configured from another source folder (a clone that moved) is deleted by the caller,
 * not just reconfigured: CMake refuses a changed source or build path with an error otherwise.
 */
export function staleReason(cacheText, expected) {
  if (cacheText === null) return null;
  const source = cacheValue(cacheText, "CMAKE_HOME_DIRECTORY");
  if (source !== null && normalizePath(source) !== normalizePath(expected.sourceDir)) {
    return `it was configured from ${source}, now the source is ${expected.sourceDir}`;
  }
  const build = cacheValue(cacheText, "CMAKE_CACHEFILE_DIR");
  if (build !== null && normalizePath(build) !== normalizePath(expected.buildDir)) {
    return `it was configured in ${build}, now it is ${expected.buildDir}`;
  }
  return null;
}

/** A hash of every file under the folders (names and contents), for the stamp of what a configure read. */
export function hashFolders(folders) {
  const hash = createHash("sha256");
  const visit = (folder) => {
    if (!existsSync(folder)) return;
    for (const name of readdirSync(folder).sort()) {
      const path = join(folder, name);
      if (statSync(path).isDirectory()) visit(path);
      else hash.update(`${normalizePath(path)}\0`).update(readFileSync(path).toString("latin1").replaceAll("\r\n", "\n"));
    }
  };
  folders.forEach(visit);
  return hash.digest("hex");
}
