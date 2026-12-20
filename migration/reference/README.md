# Reference output from the deleted Rust `retreat_rng`

Rust commit: `c0baf38`. Used by task C1 (and E2 for `seed`-dependent behavior).

| File | Proves |
|---|---|
| `rng_sequences.json` | For 9 seeds: the first 64 `next_u64` values (hex), the first 64 `next_f32` values from a fresh generator (f32 bits, hex), `next_u64` after 10 000 draws, and 16 `range_f32` values (bits) for 6 ranges. Seeds are decimal strings (u64 does not fit a double). |

Produced by `cargo run -- <out>` of a throwaway Cargo project outside the repository; its source is
`Retreat-Engine-3D/migration/reference/values/dump_source/` (functions `rng`). The engine's derived streams
(`SimulationSeed::stream`) are in `Retreat-Engine-3D/migration/reference/values/derived_streams.json`.
