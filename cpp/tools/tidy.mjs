// `cpp.mjs tidy`: every source is checked, several at once, and a source whose inputs are all unchanged since it
// last passed is not checked again (decided by task Q2, 2026-12-13; before it one clang-tidy process analyzed
// every file in turn, 19 to 30 minutes).
//
// There is no selection by changed files. Each source's key holds everything clang-tidy reads for it: the source
// and every file it includes (asked from clang-scan-deps, by content), its compile commands, every `.clang-tidy`
// clang-tidy consults for any of those files, where the repository has files named like them (a new header can
// shadow an old one), clang-tidy itself, the arguments and this file. So a changed header re-checks every source
// that includes it, and a changed config, flag or tool re-checks everything it can affect. Only passes are
// recorded; what cannot be keyed (a response file, `ExtraArgs` in a config) is checked every time. A cache that
// cannot be read or written costs time, never the result.
import { spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, utimesSync, writeFileSync } from "node:fs";
import { availableParallelism, tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const DEFAULT_CACHE = "C:/retreat-tools/tidy-cache";
const TIDY_ARGS = ["--quiet"];
const UNUSED_ENTRY_DAYS = 30;

const sha256 = (data) => createHash("sha256").update(data).digest("hex");

/** One spelling of a path for comparisons (Windows: case and slashes do not matter). */
export function pathKey(path) {
  return resolve(path).replaceAll("\\", "/").toLowerCase();
}

/** `text` with every mention of the repository root replaced, so two checkouts of one commit get equal keys. */
export function withoutRoot(text, root) {
  const parts = resolve(root).split(/[\\/]+/).map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  return text.replace(new RegExp(`${parts.join("[\\\\/]+")}(?![A-Za-z0-9._-])`, "gi"), "<root>");
}

/** The compile command with a define added right after the compiler (clang-tidy defines it; includes may depend on it). */
export function asTidyCompiles(entry) {
  const define = "-D__clang_analyzer__";
  if (entry.arguments) return { ...entry, arguments: [entry.arguments[0], define, ...entry.arguments.slice(1)] };
  return { ...entry, command: entry.command.replace(/^\s*("[^"]*"|\S+)/, `$1 ${define}`) };
}

/**
 * The prerequisite lists of make-format dependency output, one array per rule. The first prerequisite of a rule
 * is the source it compiles. A space or `#` in a path is written with a backslash, `$` doubled.
 */
export function parseMakeDependencies(text) {
  const rules = [];
  for (const line of text.replace(/\\\r?\n/g, " ").split(/\r?\n/)) {
    const colon = line.search(/:(\s|$)/);
    if (colon < 0) continue;
    const words = line.slice(colon + 1).match(/(?:\\[ #]|[^\s])+/g) ?? [];
    rules.push(words.map((word) => word.replace(/\\([ #])/g, "$1").replaceAll("$$", "$")));
  }
  return rules;
}

/** Content hashes of files, re-read only when the size or time changed. */
export function fileHasher() {
  const known = new Map();
  return (path) => {
    const { size, mtimeMs } = statSync(path);
    const stamp = `${size}:${mtimeMs}`;
    const found = known.get(path);
    if (found?.stamp === stamp) return found.hash;
    const hash = sha256(readFileSync(path));
    known.set(path, { stamp, hash });
    return hash;
  };
}

/**
 * The `.clang-tidy` files clang-tidy can consult for a file in `folder`: the nearest one and, while it says
 * `InheritParentConfig: true`, the next one up. `[{ path, text }]`.
 */
function configsFor(folder, seen) {
  let found = seen.get(folder);
  if (found) return found;
  const path = join(folder, ".clang-tidy");
  const text = existsSync(path) ? readFileSync(path, "utf8") : null;
  const ends = dirname(folder) === folder || (text !== null && !/^InheritParentConfig:\s*true\b/m.test(text));
  found = [...(text === null ? [] : [{ path, text }]), ...(ends ? [] : configsFor(dirname(folder), seen))];
  seen.set(folder, found);
  return found;
}

/** `file name (lower case) -> paths` of every tracked and new file of the repository. */
export function filesByName(paths) {
  const names = new Map();
  for (const path of paths) {
    const name = basename(path).toLowerCase();
    names.set(name, [...(names.get(name) ?? []), path.toLowerCase()]);
  }
  return names;
}

/** The names a source asks `__has_include` about: a file that appears later changes what it compiles. */
function askedNames(text) {
  return [...text.matchAll(/__has_include(?:_next)?\s*\(\s*["<]([^">]+)[">]/g)].map((match) => basename(match[1]).toLowerCase());
}

/**
 * The cache key of one source, or null when it cannot be keyed. `dependencies` includes the source itself;
 * `repositoryFiles` is `filesByName` of the repository. Throws when an input cannot be read.
 */
export function cacheKey({ root, version, entries, dependencies, repositoryFiles, hashFile }) {
  const commands = entries.map((entry) => JSON.stringify([entry.directory, entry.file, entry.command ?? entry.arguments]));
  // A response file's content is not in the command.
  if (commands.some((command) => /(^|[\s",])@/.test(command))) return null;
  const inputs = new Set(dependencies.map((path) => resolve(path)));
  const names = new Set();
  const configFolders = new Map();
  const inRepository = `${pathKey(root)}/`;
  for (const path of [...inputs]) {
    names.add(basename(path).toLowerCase());
    if (pathKey(path).startsWith(inRepository)) for (const name of askedNames(readFileSync(path, "utf8"))) names.add(name);
    for (const config of configsFor(dirname(path), configFolders)) {
      // Extra arguments can include files the dependency scan never saw.
      if (/ExtraArgs/.test(config.text)) return null;
      inputs.add(config.path);
    }
  }
  const files = [...inputs].map((path) => `${withoutRoot(path.replaceAll("\\", "/"), root).toLowerCase()} ${hashFile(path)}`).sort();
  const namesakes = [...names].flatMap((name) => repositoryFiles.get(name) ?? []).sort();
  return sha256(JSON.stringify({ version, commands: commands.map((command) => withoutRoot(command, root)).sort(), files, namesakes }));
}

function capture(executable, args, { cwd, env }) {
  return new Promise((done) => {
    const child = spawn(executable, args, { cwd, env, windowsHide: true });
    const out = [];
    const errors = [];
    child.stdout.on("data", (chunk) => out.push(chunk));
    child.stderr.on("data", (chunk) => errors.push(chunk));
    const finish = (status, extra = "") =>
      done({ status, stdout: Buffer.concat(out).toString(), stderr: Buffer.concat(errors).toString() + extra });
    child.on("error", (error) => finish(1, error.message));
    child.on("close", (status) => finish(status ?? 1));
  });
}

/**
 * `source path key -> every file its compile commands read`. A source clang-scan-deps fails on is left out.
 * `run` starts a program (`capture`; tests pass an in-process stand-in).
 */
export async function scanDependencies({ scanDeps, entries, jobs, env, run = capture }) {
  const folder = mkdtempSync(join(tmpdir(), "retreat-tidy-"));
  try {
    const database = join(folder, "compile_commands.json");
    writeFileSync(database, JSON.stringify(entries.map(asTidyCompiles)));
    const result = await run(scanDeps, [`-compilation-database=${database}`, "-format=make", "-j", String(jobs)], { cwd: folder, env });
    const dependencies = new Map();
    // Relative paths are relative to the compile command's folder; CMake writes one folder per database.
    const base = entries[0]?.directory ?? folder;
    for (const rule of parseMakeDependencies(result.stdout)) {
      if (rule.length === 0) continue;
      const read = rule.map((path) => resolve(base, path));
      const source = pathKey(read[0]);
      dependencies.set(source, [...(dependencies.get(source) ?? []), ...read]);
    }
    if (result.status !== 0) console.log(`cpp: clang-scan-deps failed on some file; what it could not scan is checked without the cache\n${result.stderr.slice(0, 2000)}`);
    return dependencies;
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

/** Runs a cache file operation; a failure (another session, antivirus, a full disk) only loses the cache. */
function tryCache(what, operation) {
  try {
    return operation();
  } catch (error) {
    if (error.code !== "ENOENT") console.log(`cpp: tidy cache: cannot ${what}: ${error.message}`);
    return undefined;
  }
}

/** Deletes passes not used for `UNUSED_ENTRY_DAYS`. */
function prune(cache) {
  const oldest = Date.now() - UNUSED_ENTRY_DAYS * 86_400_000;
  for (const name of tryCache("list", () => readdirSync(cache)) ?? []) {
    const path = join(cache, name);
    tryCache("prune", () => {
      if (statSync(path).mtimeMs < oldest) rmSync(path);
    });
  }
}

/** Every tracked and new file of the repository; null when git cannot tell (then nothing is cached). */
function repositoryPaths(root) {
  const result = spawnSync("git", ["ls-files", "--cached", "--others", "--exclude-standard"], { cwd: root, encoding: "utf8", maxBuffer: 1 << 28, windowsHide: true });
  if (result.status === 0) return result.stdout.split("\n").filter(Boolean);
  console.log(`cpp: tidy runs without the cache: git ls-files failed: ${(result.stderr || result.error?.message || "").trim()}`);
  return null;
}

/**
 * Runs clang-tidy (`clangTidy`, a command prefix) on one source of the database. `status` is its exit status;
 * `found` is true when it failed or printed a warning or error (`output`).
 */
export async function tidyOneFile({ clangTidy, database, file, root, env, run = capture }) {
  const result = await run(clangTidy[0], [...clangTidy.slice(1), "-p", database, ...TIDY_ARGS, file], { cwd: root, env });
  const output = `${result.stdout}${result.stderr}`;
  return { status: result.status, found: result.status !== 0 || /\b(warning|error):/.test(output), output };
}

async function inParallel(items, width, run) {
  let next = 0;
  const worker = async () => {
    while (next < items.length) await run(items[next++]);
  };
  await Promise.all(Array.from({ length: Math.min(width, items.length) }, worker));
}

/**
 * Checks `files` (paths relative to `root`, each compiled by the database in `database`). Returns the files that
 * failed, after printing their findings. `useCache: false` checks every file and still records the passes.
 * RETREAT_TIDY_CACHE moves the cache, RETREAT_TIDY_JOBS sets how many files are checked at once.
 * `tools` replaces parts for tests: `clangTidy` (command prefix), `scanDeps` (executable), `run(executable, args,
 * { cwd, env })` (starts a program and resolves `{ status, stdout, stderr }`) and `repositoryPaths(root)` (the
 * repository's files, null when unknown). The defaults are the pinned tools, real processes and git.
 */
export async function runTidy({ root, database, files, llvmBin, llvmVersion, env, useCache = true, tools = {} }) {
  const clangTidy = tools.clangTidy ?? [join(llvmBin, "clang-tidy.exe")];
  const scanDeps = tools.scanDeps ?? join(llvmBin, "clang-scan-deps.exe");
  const run = tools.run ?? capture;
  const listRepository = tools.repositoryPaths ?? repositoryPaths;
  const cache = env.RETREAT_TIDY_CACHE || DEFAULT_CACHE;
  const jobs = Math.max(1, Number(env.RETREAT_TIDY_JOBS) || availableParallelism());
  const started = Date.now();

  const wanted = new Set(files.map((file) => pathKey(join(root, file))));
  const entries = JSON.parse(readFileSync(join(database, "compile_commands.json"), "utf8"))
    .filter((entry) => wanted.has(pathKey(resolve(entry.directory, entry.file))));
  const entriesOf = Map.groupBy(entries, (entry) => pathKey(resolve(entry.directory, entry.file)));
  const dependencies = await scanDependencies({ scanDeps, entries, jobs, env, run });

  const hashFile = fileHasher();
  const version = [llvmVersion, TIDY_ARGS, clangTidy.map((part) => (existsSync(part) ? hashFile(part) : part)), hashFile(fileURLToPath(import.meta.url))];
  const paths = listRepository(root);
  const repositoryFiles = paths && filesByName(paths);
  const keyOf = (file) => {
    const source = pathKey(join(root, file));
    const read = dependencies.get(source);
    if (!read || !repositoryFiles) return null;
    try {
      return cacheKey({ root, version, entries: entriesOf.get(source), dependencies: read, repositoryFiles, hashFile });
    } catch (error) {
      console.log(`cpp: tidy does not cache ${file}: ${error.message}`);
      return null;
    }
  };

  tryCache("create", () => mkdirSync(cache, { recursive: true }));
  const toCheck = [];
  for (const file of files) {
    const key = keyOf(file);
    const entry = key && join(cache, key);
    if (useCache && entry && existsSync(entry)) {
      tryCache("mark as used", () => utimesSync(entry, new Date(), new Date()));
      continue;
    }
    toCheck.push({ file, key, size: dependencies.get(pathKey(join(root, file)))?.length ?? Infinity });
  }
  // The longest first (most includes), so no big file runs alone at the end.
  toCheck.sort((left, right) => right.size - left.size);
  console.log(`cpp: tidy checks ${toCheck.length} of ${files.length} files (${files.length - toCheck.length} unchanged since they passed), ${jobs} at once`);

  const failed = [];
  await inParallel(toCheck, jobs, async ({ file, key }) => {
    const fileStarted = Date.now();
    const { status, found, output } = await tidyOneFile({ clangTidy, database, file, root, env, run });
    if (found) console.log(output.trimEnd());
    if (status !== 0) failed.push(file);
    // Recorded only if nothing it reads changed while it was being checked.
    else if (!found && key && keyOf(file) === key) tryCache("record a pass", () => writeFileSync(join(cache, key), `${file}\n`));
    console.log(`cpp: tidy ${status === 0 ? "ok  " : "FAIL"} ${((Date.now() - fileStarted) / 1000).toFixed(1)} s ${file}`);
  });
  prune(cache);
  console.log(`cpp: tidy finished in ${((Date.now() - started) / 1000).toFixed(1)} s${failed.length > 0 ? `, ${failed.length} file(s) failed: ${failed.sort().join(", ")}` : ""}`);
  return failed;
}
