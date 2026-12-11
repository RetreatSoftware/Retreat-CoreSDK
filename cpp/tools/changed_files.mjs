// The files changed against a base: committed since the merge base, uncommitted and untracked.
// (The check runner's `timing_selection.mjs` in Retreat-Engine-3D has the same function; the runner cannot
// import from here and this tooling cannot import from the engine, so the 12 lines exist twice.)
import { spawnSync } from "node:child_process";

export const DEFAULT_BASE = "origin/main";

/** Sorted repository paths, or `{ error }` when git cannot tell. */
export function changedFiles(root, base) {
  const git = (...args) => spawnSync("git", args, { cwd: root, encoding: "utf8", maxBuffer: 64 * 1024 * 1024, windowsHide: true });
  const mergeBase = git("merge-base", "HEAD", base);
  if (mergeBase.status !== 0) return { error: `git merge-base HEAD ${base} failed: ${(mergeBase.stderr || "").trim()}` };
  const diff = git("diff", "--name-only", mergeBase.stdout.trim());
  const untracked = git("ls-files", "--others", "--exclude-standard");
  if (diff.status !== 0 || untracked.status !== 0) return { error: `git diff against ${base} failed: ${(diff.stderr || untracked.stderr || "").trim()}` };
  const lines = (text) => text.split("\n").map((line) => line.trim()).filter(Boolean);
  return [...new Set([...lines(diff.stdout), ...lines(untracked.stdout)])].sort();
}
