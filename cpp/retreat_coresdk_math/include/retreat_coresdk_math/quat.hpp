// Unit quaternion (x, y, z, w) for rotations. Same formulas and operation order as the spike and glam's scalar
// path; no fused multiply-add, so bits are equal on every target.
#pragma once

#include <cmath>

#include "retreat_coresdk_math/trig.hpp"
#include "retreat_coresdk_math/vec3.hpp"

namespace retreat::coresdk_math {

struct Quat {
    float x = 0.0F;
    float y = 0.0F;
    float z = 0.0F;
    float w = 1.0F;  // the default value is the identity rotation

    constexpr Quat() = default;
    constexpr Quat(float x_value, float y_value, float z_value, float w_value)
        : x(x_value), y(y_value), z(z_value), w(w_value) {}

    [[nodiscard]] constexpr bool operator==(const Quat&) const = default;
};

// Hamilton product: the rotation b first, then a.
[[nodiscard]] constexpr Quat operator*(Quat a, Quat b) {
    return {
        (a.w * b.x) + (a.x * b.w) + (a.y * b.z) - (a.z * b.y), (a.w * b.y) - (a.x * b.z) + (a.y * b.w) + (a.z * b.x),
        (a.w * b.z) + (a.x * b.y) - (a.y * b.x) + (a.z * b.w), (a.w * b.w) - (a.x * b.x) - (a.y * b.y) - (a.z * b.z)};
}
[[nodiscard]] constexpr Quat conjugate(Quat q) {
    return {-q.x, -q.y, -q.z, q.w};
}
// Divides by the length. A zero quaternion gives NaN: use normalize_or when that can happen.
[[nodiscard]] inline Quat normalize(Quat q) {
    const float len = std::sqrt((q.x * q.x) + (q.y * q.y) + (q.z * q.z) + (q.w * q.w));
    const float inv = 1.0F / len;
    return {q.x * inv, q.y * inv, q.z * inv, q.w * inv};
}
[[nodiscard]] inline Quat normalize_or(Quat q, Quat fallback) {
    const float squared = (q.x * q.x) + (q.y * q.y) + (q.z * q.z) + (q.w * q.w);
    return squared > 1e-18F ? normalize(q) : fallback;
}
// Turns v by q (q must be a unit quaternion).
[[nodiscard]] constexpr Vec3 rotate(Quat q, Vec3 v) {
    const Vec3 u{q.x, q.y, q.z};
    const Vec3 t = cross(u, v) * 2.0F;
    return v + (t * q.w) + cross(u, t);
}
[[nodiscard]] constexpr Vec3 inverse_rotate(Quat q, Vec3 v) {
    return rotate(conjugate(q), v);
}
// `q` after turning for `dt` seconds at angular velocity `w` (linearized, renormalized).
[[nodiscard]] inline Quat integrate(Quat q, Vec3 w, float dt) {
    const float half = 0.5F * dt;
    const Quat spin{w.x * half, w.y * half, w.z * half, 0.0F};
    const Quat delta = spin * q;
    return normalize({q.x + delta.x, q.y + delta.y, q.z + delta.z, q.w + delta.w});
}
// The rotation of `radians` about the unit vector `axis`.
[[nodiscard]] inline Quat quat_from_axis_angle(Vec3 axis, float radians) {
    const SineCosine half = sine_cosine(0.5F * radians);
    return {axis.x * half.sine_value, axis.y * half.sine_value, axis.z * half.sine_value, half.cosine_value};
}

// The local axes of a rotation in world space (the columns of its rotation matrix).
struct Axes {
    Vec3 x;
    Vec3 y;
    Vec3 z;

    [[nodiscard]] constexpr Vec3 operator[](int axis) const {
        return axis == 0 ? x : (axis == 1 ? y : z);
    }
};
[[nodiscard]] constexpr Axes axes_of(Quat q) {
    return {.x = rotate(q, {1.0F, 0.0F, 0.0F}), .y = rotate(q, {0.0F, 1.0F, 0.0F}), .z = rotate(q, {0.0F, 0.0F, 1.0F})};
}

}  // namespace retreat::coresdk_math
