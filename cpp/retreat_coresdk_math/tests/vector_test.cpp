#include <gtest/gtest.h>

#include "retreat_coresdk_math/mat3.hpp"
#include "retreat_coresdk_math/vec2.hpp"
#include "retreat_coresdk_math/vec3.hpp"

namespace {

using namespace retreat::coresdk_math;

TEST(Vec3, ArithmeticAndProducts) {
    constexpr Vec3 a{1.0F, 2.0F, 3.0F};
    constexpr Vec3 b{4.0F, -5.0F, 6.0F};
    EXPECT_EQ(a + b, Vec3(5.0F, -3.0F, 9.0F));
    EXPECT_EQ(a - b, Vec3(-3.0F, 7.0F, -3.0F));
    EXPECT_EQ(-a, Vec3(-1.0F, -2.0F, -3.0F));
    EXPECT_EQ(a * 2.0F, Vec3(2.0F, 4.0F, 6.0F));
    EXPECT_EQ(dot(a, b), 12.0F);
    EXPECT_EQ(cross(a, b), Vec3(27.0F, 6.0F, -13.0F));
    EXPECT_EQ(length_squared(a), 14.0F);
    EXPECT_EQ(length(Vec3(3.0F, 4.0F, 0.0F)), 5.0F);
    EXPECT_EQ(a[0], 1.0F);
    EXPECT_EQ(a[2], 3.0F);
}

TEST(Vec3, NormalizeOrFallsBackForTinyVectors) {
    const Vec3 fallback{0.0F, 1.0F, 0.0F};
    EXPECT_EQ(normalize_or({0.0F, 0.0F, 0.0F}, fallback), fallback);
    EXPECT_EQ(normalize_or({0.0F, 0.0F, 2.0F}, fallback), Vec3(0.0F, 0.0F, 1.0F));
}

TEST(Vec3, ComponentFunctions) {
    EXPECT_EQ(abs_of(Vec3(-1.0F, 2.0F, -3.0F)), Vec3(1.0F, 2.0F, 3.0F));
    EXPECT_EQ(min_of(Vec3(1.0F, 5.0F, 3.0F), Vec3(2.0F, 4.0F, 3.0F)), Vec3(1.0F, 4.0F, 3.0F));
    EXPECT_EQ(max_of(Vec3(1.0F, 5.0F, 3.0F), Vec3(2.0F, 4.0F, 3.0F)), Vec3(2.0F, 5.0F, 3.0F));
    EXPECT_EQ(lerp(Vec3(0.0F, 0.0F, 0.0F), Vec3(2.0F, 4.0F, 6.0F), 0.5F), Vec3(1.0F, 2.0F, 3.0F));
}

TEST(Vec2, ValuesAndEquality) {
    EXPECT_EQ(Vec2(), Vec2(0.0F, 0.0F));
    EXPECT_EQ(Vec2(1.0F, 2.0F).y, 2.0F);
    EXPECT_EQ(UVec2(3, 4), UVec2(3, 4));
    EXPECT_FALSE(UVec2(3, 4) == UVec2(4, 3));
}

TEST(Mat3, MultiplyTransposeAndDiagonal) {
    const Mat3 m{{1.0F, 2.0F, 3.0F}, {4.0F, 5.0F, 6.0F}, {7.0F, 8.0F, 9.0F}};
    EXPECT_EQ(m * Vec3(1.0F, 0.0F, -1.0F), Vec3(-2.0F, -2.0F, -2.0F));
    EXPECT_EQ(transposed(m).row0, Vec3(1.0F, 4.0F, 7.0F));
    const Mat3 diagonal = rotate_diagonal(Quat{}, {1.0F, 2.0F, 3.0F});
    EXPECT_EQ(diagonal, Mat3({1.0F, 0.0F, 0.0F}, {0.0F, 2.0F, 0.0F}, {0.0F, 0.0F, 3.0F}));
}

}  // namespace
