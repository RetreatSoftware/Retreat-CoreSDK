#include "retreat_coresdk_math/quat.hpp"

#include <gtest/gtest.h>

#include "retreat_coresdk_math/mat3.hpp"

namespace {

using namespace retreat::coresdk_math;

void expect_near(Vec3 a, Vec3 b, float tolerance) {
    EXPECT_NEAR(a.x, b.x, tolerance);
    EXPECT_NEAR(a.y, b.y, tolerance);
    EXPECT_NEAR(a.z, b.z, tolerance);
}

TEST(Quat, IdentityAndAxisAngle) {
    EXPECT_EQ(rotate(Quat{}, Vec3(1.0F, 2.0F, 3.0F)), Vec3(1.0F, 2.0F, 3.0F));
    const Quat quarter = quat_from_axis_angle({0.0F, 1.0F, 0.0F}, half_pi);
    expect_near(rotate(quarter, {1.0F, 0.0F, 0.0F}), {0.0F, 0.0F, -1.0F}, 1e-6F);
    expect_near(inverse_rotate(quarter, rotate(quarter, {1.0F, 2.0F, 3.0F})), {1.0F, 2.0F, 3.0F}, 1e-5F);
}

TEST(Quat, ProductComposesRotationsRightFirst) {
    const Quat turn_y = quat_from_axis_angle({0.0F, 1.0F, 0.0F}, half_pi);
    const Quat turn_x = quat_from_axis_angle({1.0F, 0.0F, 0.0F}, half_pi);
    const Vec3 v{1.0F, 0.0F, 0.0F};
    expect_near(rotate(turn_x * turn_y, v), rotate(turn_x, rotate(turn_y, v)), 1e-6F);
}

TEST(Quat, IntegrateTurnsAtTheAngularVelocity) {
    Quat q;
    for (int i = 0; i < 64; ++i) {
        q = integrate(q, {0.0F, 1.0F, 0.0F}, 1.0F / 64.0F);
    }
    // One second at 1 rad/s about y: close to 1 rad (the linearized step undershoots slightly).
    const Quat exact = quat_from_axis_angle({0.0F, 1.0F, 0.0F}, 1.0F);
    EXPECT_NEAR(q.y, exact.y, 2e-3F);
}

TEST(Quat, NormalizeOrKeepsTheFallbackForZero) {
    EXPECT_EQ(normalize_or(Quat(0.0F, 0.0F, 0.0F, 0.0F), Quat{}), Quat{});
    EXPECT_EQ(normalize_or(Quat(0.0F, 0.0F, 0.0F, 2.0F), Quat(1.0F, 0.0F, 0.0F, 0.0F)), Quat{});
}

TEST(Quat, MatrixMatchesRotation) {
    const Quat q = normalize(Quat(0.1F, 0.7F, -0.3F, 0.6F));
    const Vec3 v{0.3F, -1.2F, 2.0F};
    expect_near(mat3_from_quat(q) * v, rotate(q, v), 1e-6F);
    const Mat3 inertia = rotate_diagonal(q, {1.0F, 2.0F, 3.0F});
    // Symmetric.
    EXPECT_NEAR(inertia.row0.y, inertia.row1.x, 1e-6F);
    EXPECT_NEAR(inertia.row1.z, inertia.row2.y, 1e-6F);
}

}  // namespace
