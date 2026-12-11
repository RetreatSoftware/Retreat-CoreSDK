#include "retreat_coresdk_rng/rng.hpp"

#include <bit>
#include <cmath>

namespace retreat::coresdk_rng {

namespace {

// Added to the state on every step (the "golden gamma" of SplitMix64).
constexpr std::uint64_t golden_gamma = 0x9E3779B97F4A7C15ULL;
constexpr std::uint64_t mix_multiplier_1 = 0xBF58476D1CE4E5B9ULL;
constexpr std::uint64_t mix_multiplier_2 = 0x94D049BB133111EBULL;

// next_f32 keeps this many high bits: an f32 has a 24-bit significand, so every value k / 2^24 is exact
// and the result is uniform in [0, 1).
constexpr unsigned f32_random_bits = 24;
constexpr float f32_unit_divisor = static_cast<float>(1U << f32_random_bits);

// The largest f32 below `value` (finite). Bit arithmetic, not std::nextafter: simulation code owns its
// float math (root CLAUDE.md, "Determinism"). Rust: f32::next_down.
float next_down(float value) {
    const auto bits = std::bit_cast<std::uint32_t>(value);
    constexpr std::uint32_t sign_bit = 0x80000000U;
    if ((bits & ~sign_bit) == 0) {
        return std::bit_cast<float>(sign_bit | 1U);  // +-0 -> -(smallest subnormal)
    }
    return std::bit_cast<float>((bits & sign_bit) == 0 ? bits - 1U : bits + 1U);
}

}  // namespace

// Maps `unit` in [0, 1) to [min, max). Float rounding can turn min + (max - min) * unit into exactly max
// (for example [100, 101) with the largest unit below 1). That result is replaced by the largest f32 below
// max, so the upper bound stays exclusive. When min == max, returns min.
float scale_unit_to_half_open_range(float unit, float min, float max) {
    const float value = min + ((max - min) * unit);
    if (value >= max && min < max) {
        return next_down(max);
    }
    return value;
}

RetreatRng RetreatRng::from_seed(std::uint64_t seed) {
    return RetreatRng(seed);
}

std::uint64_t RetreatRng::next_u64() {
    // Unsigned overflow wraps by definition: it is part of the algorithm.
    state_ += golden_gamma;
    std::uint64_t z = state_;
    z = (z ^ (z >> 30)) * mix_multiplier_1;
    z = (z ^ (z >> 27)) * mix_multiplier_2;
    return z ^ (z >> 31);
}

float RetreatRng::next_f32() {
    const std::uint64_t high_bits = next_u64() >> (64 - f32_random_bits);
    return static_cast<float>(high_bits) / f32_unit_divisor;
}

std::expected<float, RngError> RetreatRng::range_f32(float min, float max) {
    if (!std::isfinite(min) || !std::isfinite(max) || min > max) {
        return std::unexpected(RngError::InvalidRange);
    }
    return scale_unit_to_half_open_range(next_f32(), min, max);
}

const char* describe(RngError error) {
    switch (error) {
        case RngError::InvalidRange:
            return "RetreatRng::range_f32: invalid range; both bounds must be finite and min <= max "
                   "(swap the arguments if they are reversed)";
    }
    return "unknown RngError";
}

}  // namespace retreat::coresdk_rng
