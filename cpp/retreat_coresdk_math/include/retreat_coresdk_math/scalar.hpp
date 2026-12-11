// Scalar rules of deterministic code: min, max, clamp, abs and float-to-int conversion.
//
// Why these exist instead of std::min / std::fmin / (int) casts: the standard versions differ in what they
// return for NaN and signed zeros, and a float-to-int cast out of range (or NaN) is undefined and differs
// between x86 and wasm. Simulation code uses only the functions here, so native and wasm agree bit for bit.
#pragma once

#include <bit>
#include <cstdint>

namespace retreat::coresdk_math {

// b if b < a, else a. For a NaN b or a, returns a. Never reorders -0 and +0 (they compare equal: returns a).
[[nodiscard]] constexpr float min_of(float a, float b) {
    return b < a ? b : a;
}

// b if a < b, else a. NaN handling as min_of.
[[nodiscard]] constexpr float max_of(float a, float b) {
    return a < b ? b : a;
}

// low if v < low, high if v > high, else v (so a NaN v stays NaN). Precondition: low <= high.
[[nodiscard]] constexpr float clamp(float v, float low, float high) {
    return v < low ? low : (v > high ? high : v);
}

// |v| by clearing the sign bit: exact, also for -0 and NaN.
[[nodiscard]] constexpr float abs_of(float v) {
    return std::bit_cast<float>(std::bit_cast<std::uint32_t>(v) & 0x7fffffffU);
}

// The conversions below clamp to the int range and turn NaN into 0, on every target.

// Rounds toward zero. 2.9 -> 2, -2.9 -> -2.
[[nodiscard]] constexpr std::int32_t to_i32_truncated(float v) {
    if (v >= 2147483648.0F) {
        return INT32_MAX;
    }
    if (v > -2147483648.0F) {
        return static_cast<std::int32_t>(v);
    }
    return v <= -2147483648.0F ? INT32_MIN : 0;  // not (v > low) and not (v <= low): NaN
}

// Rounds to the nearest integer, halves away from zero. 2.5 -> 3, -2.5 -> -3.
[[nodiscard]] constexpr std::int32_t to_i32_rounded(float v) {
    const std::int32_t truncated = to_i32_truncated(v);
    // At 2^23 and above every float is an integer; below, v - truncated is exact.
    if (abs_of(v) >= 8388608.0F) {
        return truncated;
    }
    const float fraction = v - static_cast<float>(truncated);
    if (fraction >= 0.5F) {
        return truncated + 1;
    }
    if (fraction <= -0.5F) {
        return truncated - 1;
    }
    return truncated;
}

// Rounds toward negative infinity. 2.9 -> 2, -2.1 -> -3.
[[nodiscard]] constexpr std::int32_t to_i32_floor(float v) {
    const std::int32_t truncated = to_i32_truncated(v);
    if (abs_of(v) >= 8388608.0F) {
        return truncated;
    }
    return v < static_cast<float>(truncated) ? truncated - 1 : truncated;
}

}  // namespace retreat::coresdk_math
