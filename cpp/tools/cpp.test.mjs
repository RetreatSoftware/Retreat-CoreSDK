import assert from "node:assert/strict";
import { test } from "node:test";

import { CONFIGURE_ARGS } from "./cpp.mjs";

// Why: cpp.mjs CONFIGURE_ARGS. Without this the link step of a parallel build fails at random again.
test("a configure switches vcpkg's applocal post-build step off", () => {
  assert.ok(CONFIGURE_ARGS.includes("-DVCPKG_APPLOCAL_DEPS=OFF"));
});
