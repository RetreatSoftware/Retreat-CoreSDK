// clang-format's answer depends on line endings (a raw string literal that is correct with LF is a violation with
// CRLF), and a checkout older than the repository's `.gitattributes` (`eol=lf`, task Q3) still holds CRLF files.
// Git stores LF, so LF is what gets checked: `format-check` and `format` must answer as a fresh checkout would.
import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

// latin1 keeps every byte as it is (a BOM or an invalid UTF-8 byte survives the rewrite).
const read = (root, file) => readFileSync(resolve(root, file), "latin1");

/** `{ lf, crlf }`: the files whose working copy is free of CRLF, and the others. */
export function splitByLineEnding(root, files) {
  const lf = [];
  const crlf = [];
  for (const file of files) (read(root, file).includes("\r\n") ? crlf : lf).push(file);
  return { lf, crlf };
}

/** Rewrites each file with LF (git sees no change: it stores LF). */
export function rewriteWithLf(root, files) {
  for (const file of files) writeFileSync(resolve(root, file), read(root, file).replaceAll("\r\n", "\n"), "latin1");
}

/**
 * Checks each file as LF text through clang-format's stdin, writing nothing (a build may be reading the files).
 * Returns the files that are not formatted; clang-format's own messages go to stderr.
 */
export function unformattedAsLf({ root, files, clangFormat, env }) {
  return files.filter((file) => {
    const result = spawnSync(clangFormat, ["--dry-run", "--Werror", `--assume-filename=${resolve(root, file)}`], {
      cwd: root,
      env,
      input: Buffer.from(read(root, file).replaceAll("\r\n", "\n"), "latin1"),
      stdio: ["pipe", "inherit", "inherit"],
      windowsHide: true,
    });
    if (result.status === null) throw new Error(`could not run ${clangFormat}: ${result.error?.message ?? result.signal}`);
    return result.status !== 0;
  });
}
