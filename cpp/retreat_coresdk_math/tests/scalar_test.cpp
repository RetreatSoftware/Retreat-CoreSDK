#include "retreat_coresdk_math/scalar.hpp"

#include <gtest/gtest.h>

#include <bit>
#include <cmath>
#include <cstdint>
#include <limits>

namespace {

using namespace retreat::coresdk_math;

constexpr float nan = std::numeric_limits<float>::quiet_NaN();
constexpr float inf = std::numeric_limits<float>::infinity();

TEST(Scalar, MinMaxClampReturnTheFirstArgumentForNaN) {
    EXPECT_EQ(min_of(1.0F, 2.0F), 1.0F);
    EXPECT_EQ(max_of(1.0F, 2.0F), 2.0F);
    EXPECT_TRUE(std::isnan(min_of(nan, 2.0F)));
    EXPECT_EQ(min_of(1.0F, nan), 1.0F);
    EXPECT_EQ(max_of(1.0F, nan), 1.0F);
    EXPECT_EQ(clamp(5.0F, 0.0F, 3.0F), 3.0F);
    EXPECT_EQ(clamp(-5.0F, 0.0F, 3.0F), 0.0F);
    EXPECT_TRUE(std::isnan(clamp(nan, 0.0F, 3.0F)));
}

TEST(Scalar, AbsClearsTheSignBit) {
    EXPECT_EQ(std::bit_cast<std::uint32_t>(abs_of(-0.0F)), 0U);
    EXPECT_EQ(abs_of(-3.5F), 3.5F);
    EXPECT_EQ(abs_of(-inf), inf);
}

TEST(Scalar, TruncationClampsAndMapsNaNToZero) {
    EXPECT_EQ(to_i32_truncated(2.9F), 2);
    EXPECT_EQ(to_i32_truncated(-2.9F), -2);
    EXPECT_EQ(to_i32_truncated(nan), 0);
    EXPECT_EQ(to_i32_truncated(inf), INT32_MAX);
    EXPECT_EQ(to_i32_truncated(-inf), INT32_MIN);
    EXPECT_EQ(to_i32_truncated(2147483648.0F), INT32_MAX);
    EXPECT_EQ(to_i32_truncated(-2147483648.0F), INT32_MIN);
    EXPECT_EQ(to_i32_truncated(2147483520.0F), 2147483520);
    EXPECT_EQ(to_i32_truncated(1e20F), INT32_MAX);
}

TEST(Scalar, RoundingBreaksTiesAwayFromZero) {
    EXPECT_EQ(to_i32_rounded(2.5F), 3);
    EXPECT_EQ(to_i32_rounded(-2.5F), -3);
    EXPECT_EQ(to_i32_rounded(2.4999998F), 2);
    EXPECT_EQ(to_i32_rounded(-2.4999998F), -2);
    EXPECT_EQ(to_i32_rounded(0.49999997F), 0);  // adding 0.5 first would give 1
    EXPECT_EQ(to_i32_rounded(0.5F), 1);
    EXPECT_EQ(to_i32_rounded(8388609.0F), 8388609);
    EXPECT_EQ(to_i32_rounded(nan), 0);
    EXPECT_EQ(to_i32_rounded(inf), INT32_MAX);
    EXPECT_EQ(to_i32_rounded(-inf), INT32_MIN);
}

TEST(Scalar, FloorGoesTowardNegativeInfinity) {
    EXPECT_EQ(to_i32_floor(2.9F), 2);
    EXPECT_EQ(to_i32_floor(-2.1F), -3);
    EXPECT_EQ(to_i32_floor(-3.0F), -3);
    EXPECT_EQ(to_i32_floor(-0.0F), 0);
    EXPECT_EQ(to_i32_floor(-1e-30F), -1);
    EXPECT_EQ(to_i32_floor(nan), 0);
    EXPECT_EQ(to_i32_floor(-inf), INT32_MIN);
    EXPECT_EQ(to_i32_floor(-2147483648.0F), INT32_MIN);
    EXPECT_EQ(to_i32_floor(-3e9F), INT32_MIN);
}

TEST(Scalar, ConstexprEvaluationAgreesWithRunTime) {
    static_assert(to_i32_rounded(-2.5F) == -3);
    static_assert(to_i32_floor(-0.5F) == -1);
    static_assert(min_of(2.0F, 1.0F) == 1.0F);
    SUCCEED();
}

}  // namespace
