// Seeded, deterministic random numbers: the C++ port of the Rust crate `retreat_rng` (SplitMix64; Steele,
// Lea, Flood 2014; reference https://prng.di.unimi.it/splitmix64.c).
//
// Contract: the same seed always produces the same sequence, natively and in wasm32, in debug and release,
// and in every version of this library. Command scripts, replays and native-vs-wasm determinism checks
// rely on it. Changing the output of an existing seed is a breaking change; the golden test
// (migration/reference/rng_sequences.json, captured from the Rust crate) guards it.
// Not for security: the sequence is predictable by design.
#pragma once

#include <cstdint>
#include <expected>

namespace retreat::coresdk_rng {

enum class RngError : std::uint8_t {
    // range_f32 got a NaN or infinite bound, or min > max.
    InvalidRange,
};

class RetreatRng {
public:
    // Every seed, including 0, is valid.
    [[nodiscard]] static RetreatRng from_seed(std::uint64_t seed);

    // Next 64 random bits. Advances the generator by one step.
    [[nodiscard]] std::uint64_t next_u64();

    // Uniform float in [0, 1): never 1.0. Advances the generator by one step.
    [[nodiscard]] float next_f32();

    // Uniform float in [min, max). Advances the generator by one step. An invalid range (a bound that is not
    // finite, or min > max) returns InvalidRange and leaves the generator untouched; swap reversed arguments.
    [[nodiscard]] std::expected<float, RngError> range_f32(float min, float max);

    // Rollback snapshots the generator by copying it.
    [[nodiscard]] bool operator==(const RetreatRng&) const = default;

private:
    explicit RetreatRng(std::uint64_t seed) : state_(seed) {}

    std::uint64_t state_ = 0;
};

// Maps `unit` in [0, 1) to [min, max); when float rounding would give exactly max, the largest f32 below max.
// When min == max, returns min. Public so the rounding guard is tested directly. Preconditions: finite
// bounds, min <= max (range_f32 checks them).
[[nodiscard]] float scale_unit_to_half_open_range(float unit, float min, float max);

// The message of an error: what went wrong and what to do.
[[nodiscard]] const char* describe(RngError error);

}  // namespace retreat::coresdk_rng
