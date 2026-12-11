// Row-major 3x3 matrix (inertia tensors, basis changes).
#pragma once

#include "retreat_coresdk_math/quat.hpp"
#include "retreat_coresdk_math/vec3.hpp"

namespace retreat::coresdk_math {

struct Mat3 {
    Vec3 row0;
    Vec3 row1;
    Vec3 row2;

    constexpr Mat3() = default;
    constexpr Mat3(Vec3 first, Vec3 second, Vec3 third) : row0(first), row1(second), row2(third) {}

    [[nodiscard]] constexpr bool operator==(const Mat3&) const = default;
};

[[nodiscard]] constexpr Vec3 operator*(const Mat3& m, Vec3 v) {
    return {dot(m.row0, v), dot(m.row1, v), dot(m.row2, v)};
}
[[nodiscard]] constexpr Mat3 transposed(const Mat3& m) {
    return {{m.row0.x, m.row1.x, m.row2.x}, {m.row0.y, m.row1.y, m.row2.y}, {m.row0.z, m.row1.z, m.row2.z}};
}
// The rotation matrix of a unit quaternion.
[[nodiscard]] constexpr Mat3 mat3_from_quat(Quat q) {
    const Axes a = axes_of(q);
    return {{a.x.x, a.y.x, a.z.x}, {a.x.y, a.y.y, a.z.y}, {a.x.z, a.y.z, a.z.z}};
}
// R * diag(d) * R^T: a diagonal inertia (or inverse inertia) tensor turned into world space.
[[nodiscard]] constexpr Mat3 rotate_diagonal(Quat q, Vec3 d) {
    const Axes a = axes_of(q);
    const auto row = [&](float rx, float ry, float rz) {
        return (a.x * (d.x * rx)) + (a.y * (d.y * ry)) + (a.z * (d.z * rz));
    };
    return {row(a.x.x, a.y.x, a.z.x), row(a.x.y, a.y.y, a.z.y), row(a.x.z, a.y.z, a.z.z)};
}

}  // namespace retreat::coresdk_math
