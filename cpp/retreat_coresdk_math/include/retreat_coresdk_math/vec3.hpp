// Three-component float vector. Only + - * / and sqrt are used (correctly rounded on every target); the
// operation order inside each function is fixed, so results are bit-identical natively and in wasm.
#pragma once

#include <cmath>

#include "retreat_coresdk_math/scalar.hpp"

namespace retreat::coresdk_math {

struct Vec3 {
    float x = 0.0F;
    float y = 0.0F;
    float z = 0.0F;

    constexpr Vec3() = default;
    constexpr Vec3(float x_value, float y_value, float z_value) : x(x_value), y(y_value), z(z_value) {}

    // Component by axis number (0 x, 1 y, 2 z). Any other axis returns z: callers loop over 0..2.
    [[nodiscard]] constexpr float operator[](int axis) const {
        return axis == 0 ? x : (axis == 1 ? y : z);
    }

    // Component equality (-0 equals +0, NaN equals nothing). Bit equality is `bits_equal` in physics hashes.
    [[nodiscard]] constexpr bool operator==(const Vec3&) const = default;
};

[[nodiscard]] constexpr Vec3 operator+(Vec3 a, Vec3 b) {
    return {a.x + b.x, a.y + b.y, a.z + b.z};
}
[[nodiscard]] constexpr Vec3 operator-(Vec3 a, Vec3 b) {
    return {a.x - b.x, a.y - b.y, a.z - b.z};
}
[[nodiscard]] constexpr Vec3 operator-(Vec3 a) {
    return {-a.x, -a.y, -a.z};
}
[[nodiscard]] constexpr Vec3 operator*(Vec3 a, float s) {
    return {a.x * s, a.y * s, a.z * s};
}
[[nodiscard]] constexpr Vec3 operator*(float s, Vec3 a) {
    return a * s;
}
constexpr Vec3& operator+=(Vec3& a, Vec3 b) {
    a = a + b;
    return a;
}
constexpr Vec3& operator-=(Vec3& a, Vec3 b) {
    a = a - b;
    return a;
}

// (x*x + y*y) + z*z, left to right, no fused multiply-add.
[[nodiscard]] constexpr float dot(Vec3 a, Vec3 b) {
    return (a.x * b.x) + (a.y * b.y) + (a.z * b.z);
}
[[nodiscard]] constexpr Vec3 cross(Vec3 a, Vec3 b) {
    return {(a.y * b.z) - (a.z * b.y), (a.z * b.x) - (a.x * b.z), (a.x * b.y) - (a.y * b.x)};
}
[[nodiscard]] constexpr float length_squared(Vec3 a) {
    return dot(a, a);
}
[[nodiscard]] inline float length(Vec3 a) {
    return std::sqrt(dot(a, a));
}
// The unit vector of `a`, or `fallback` when its length is not above 1e-9.
[[nodiscard]] inline Vec3 normalize_or(Vec3 a, Vec3 fallback) {
    const float len = length(a);
    return len > 1e-9F ? a * (1.0F / len) : fallback;
}
// a + (b - a) * t. Exact at t = 0; at t = 1 it can differ from b by rounding.
[[nodiscard]] constexpr Vec3 lerp(Vec3 a, Vec3 b, float t) {
    return a + ((b - a) * t);
}
// Per-component |v|, by sign bit (see abs_of).
[[nodiscard]] constexpr Vec3 abs_of(Vec3 a) {
    return {abs_of(a.x), abs_of(a.y), abs_of(a.z)};
}
[[nodiscard]] constexpr Vec3 min_of(Vec3 a, Vec3 b) {
    return {min_of(a.x, b.x), min_of(a.y, b.y), min_of(a.z, b.z)};
}
[[nodiscard]] constexpr Vec3 max_of(Vec3 a, Vec3 b) {
    return {max_of(a.x, b.x), max_of(a.y, b.y), max_of(a.z, b.z)};
}

}  // namespace retreat::coresdk_math
