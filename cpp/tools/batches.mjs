// Splits a file list into command lines that fit Windows' 32 767 character limit (found 2026-12-14: the engine's C++
// file list outgrew it and `format-check` failed with ENAMETOOLONG).

/** Characters of file names (plus one separator each) per process; well under the limit with the flags. */
export const MAX_COMMAND_CHARS = 20000;

/** `files` in order, in batches whose names add up to at most `maxChars` (a longer single name is its own batch). */
export function batchesByLength(files, maxChars = MAX_COMMAND_CHARS) {
  const batches = [];
  let batch = [];
  let length = 0;
  for (const file of files) {
    if (batch.length > 0 && length + file.length + 1 > maxChars) {
      batches.push(batch);
      batch = [];
      length = 0;
    }
    batch.push(file);
    length += file.length + 1;
  }
  if (batch.length > 0) batches.push(batch);
  return batches;
}
