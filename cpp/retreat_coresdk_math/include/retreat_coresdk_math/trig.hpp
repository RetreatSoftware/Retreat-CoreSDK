// Trigonometry that gives the same bits on every target (native, wasm, every preset).
//
// The C library's sin/cos/atan differ between MSVC, glibc, musl and Emscripten's libc, so they are banned in
// simulation code (root CLAUDE.md, "C++ rules"). These functions compute in `double` with only + - * / and a
// fixed order of operations (all correctly rounded IEEE operations) and round once to float, so they are
// within 1 float ulp of the true value and equal on every target.
//
// NAMES: deliberately NOT `sin`, `cos`, `atan2`: inside a namespace an unqualified `sin(x)` can silently find
// the C library's `::sin` from <math.h>. These names exist in no standard header.
//
// Domain: angles with |angle| <= max_angle_radians. Outside it, and for any NaN or infinite input, the result is
// the fixed quiet NaN `math_nan()` (never garbage that differs by target). A caller that cannot guarantee the
// domain clamps first.
#pragma once

#include <numbers>

namespace retreat::coresdk_math {

inline constexpr float pi = std::numbers::pi_v<float>;
inline constexpr float half_pi = std::numbers::pi_v<float> / 2.0F;
inline constexpr float max_angle_radians = 1.0e6F;

// The one NaN these functions return (bits 0x7fc00000, whatever the target's default NaN is).
[[nodiscard]] float math_nan();

[[nodiscard]] float sine(float angle);
[[nodiscard]] float cosine(float angle);

struct SineCosine {
    float sine_value = 0.0F;
    float cosine_value = 0.0F;
};
[[nodiscard]] SineCosine sine_cosine(float angle);

// The angle of (x, y) in (-pi, pi]. Zeros follow the C library: atan2(+-0, +x) = +-0, atan2(+-0, -x) = +-pi,
// atan2(+-0, +0) = +-0, atan2(+-0, -0) = +-pi. Any non-finite argument gives math_nan().
[[nodiscard]] float arctangent2(float y, float x);
// Result in (-pi/2, pi/2). Non-finite input gives math_nan().
[[nodiscard]] float arctangent(float value);
// |value| must be <= 1, else math_nan() (the C library does the same; clamp first when rounding errors are possible).
[[nodiscard]] float arcsine(float value);
[[nodiscard]] float arccosine(float value);

}  // namespace retreat::coresdk_math
