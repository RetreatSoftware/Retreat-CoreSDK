# usrsctp overlay port

The pinned vcpkg's usrsctp port (0.9.5.0, port-version 4) plus `900-data-chunk-validation.patch`.

**Patch:** upstream [sctplab/usrsctp](https://github.com/sctplab/usrsctp) commit 1330843, "Improve input validation of data chunks"
(Michael Tuexen, 2024-08-03; its issue 597), unchanged, BSD-3-Clause like the library.

**Why:** 0.9.5.0 rejects a valid fragmented, partly abandoned message sequence ("Illegal message sequence, missing end for MID") and aborts
the whole association. Under packet loss a browser (partial reliability, `maxPacketLifeTime`) sends such sequences, so the game server dropped
the client: 4 of 40 runs of the engine's `cpp_net` browser case at 10% loss.

**Drop it** when the pinned vcpkg's usrsctp is a release or commit that contains 1330843: delete this folder and its test in
`cpp/tools/toolchain.test.mjs`. Raising the vcpkg pin before that means copying the new port here and adding the patch again (an overlay
silently wins over the baseline; the test fails until they match).
