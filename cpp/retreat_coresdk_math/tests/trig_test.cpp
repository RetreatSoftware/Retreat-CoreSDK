#include "retreat_coresdk_math/trig.hpp"

#include <gtest/gtest.h>

#include <bit>
#include <cmath>
#include <cstdint>
#include <limits>

namespace {

using namespace retreat::coresdk_math;

constexpr float inf = std::numeric_limits<float>::infinity();

// The distance between `value` and the next float, as a double.
double ulp_of(double value) {
    const auto f = static_cast<float>(value);
    return std::fabs(static_cast<double>(std::nextafter(f, inf)) - static_cast<double>(f));
}

// Stated accuracy: within one float ulp of the exact value (computed in double by the C library, which is
// within 1e-15 of exact here, far finer than a float ulp).
void expect_within_one_ulp(float actual, double reference, double context) {
    EXPECT_LE(std::fabs(static_cast<double>(actual) - reference), ulp_of(reference)) << context << " ref " << reference;
}

TEST(Trig, SineAndCosineAreWithinOneUlp) {
    for (int i = -20000; i <= 20000; ++i) {
        const float angle = static_cast<float>(i) * 0.0173F;
        expect_within_one_ulp(sine(angle), std::sin(static_cast<double>(angle)), angle);
        expect_within_one_ulp(cosine(angle), std::cos(static_cast<double>(angle)), angle);
    }
}

TEST(Trig, LargeAnglesStayAccurateToTheDomainEdge) {
    for (const float angle : {1000.0F, 12345.678F, 99999.9F, 500000.0F, 999999.0F, -999999.0F, max_angle_radians}) {
        expect_within_one_ulp(sine(angle), std::sin(static_cast<double>(angle)), angle);
        expect_within_one_ulp(cosine(angle), std::cos(static_cast<double>(angle)), angle);
    }
}

TEST(Trig, NearMultiplesOfHalfPiKeepRelativeAccuracy) {
    for (int k = -600000; k <= 600000; k += 37773) {
        const auto angle = static_cast<float>(static_cast<double>(k) * 1.5707963267948966);
        expect_within_one_ulp(sine(angle), std::sin(static_cast<double>(angle)), angle);
        expect_within_one_ulp(cosine(angle), std::cos(static_cast<double>(angle)), angle);
    }
}

TEST(Trig, SpecialValues) {
    EXPECT_EQ(std::bit_cast<std::uint32_t>(sine(0.0F)), 0U);
    EXPECT_EQ(std::bit_cast<std::uint32_t>(sine(-0.0F)), 0x80000000U);
    EXPECT_EQ(cosine(0.0F), 1.0F);
    const SineCosine both = sine_cosine(1.25F);
    EXPECT_EQ(both.sine_value, sine(1.25F));
    EXPECT_EQ(both.cosine_value, cosine(1.25F));
}

TEST(Trig, OutOfDomainAndNonFiniteGiveTheFixedNaN) {
    const std::uint32_t nan_bits = 0x7fc00000U;
    for (const float bad : {inf, -inf, std::numeric_limits<float>::quiet_NaN(),
                            -std::numeric_limits<float>::quiet_NaN(), 1.0000001e6F, -3e9F}) {
        EXPECT_EQ(std::bit_cast<std::uint32_t>(sine(bad)), nan_bits) << bad;
        EXPECT_EQ(std::bit_cast<std::uint32_t>(cosine(bad)), nan_bits) << bad;
    }
    for (const float bad : {inf, -inf, std::numeric_limits<float>::quiet_NaN()}) {
        EXPECT_EQ(std::bit_cast<std::uint32_t>(arctangent2(bad, 1.0F)), nan_bits) << bad;
        EXPECT_EQ(std::bit_cast<std::uint32_t>(arctangent2(1.0F, bad)), nan_bits) << bad;
        EXPECT_EQ(std::bit_cast<std::uint32_t>(arctangent(bad)), nan_bits) << bad;
    }
    EXPECT_EQ(std::bit_cast<std::uint32_t>(arcsine(1.5F)), nan_bits);
    EXPECT_EQ(std::bit_cast<std::uint32_t>(arccosine(-1.0001F)), nan_bits);
    EXPECT_EQ(std::bit_cast<std::uint32_t>(arcsine(std::numeric_limits<float>::quiet_NaN())), nan_bits);
}

TEST(Trig, ArctangentIsWithinOneUlp) {
    for (int i = -300; i <= 300; ++i) {
        for (int j = -300; j <= 300; j += 7) {
            if (i == 0 && j == 0) {
                continue;
            }
            const float y = static_cast<float>(i) * 0.37F;
            const float x = static_cast<float>(j) * 0.11F;
            expect_within_one_ulp(arctangent2(y, x), std::atan2(static_cast<double>(y), static_cast<double>(x)), y);
        }
    }
    for (const float v : {-1e30F, -3.0F, -0.5F, 0.0F, 1e-20F, 0.7F, 1.0F, 2.0F, 1e30F}) {
        expect_within_one_ulp(arctangent(v), std::atan(static_cast<double>(v)), v);
    }
}

TEST(Trig, ArctangentZerosFollowTheCLibrary) {
    EXPECT_EQ(std::bit_cast<std::uint32_t>(arctangent2(0.0F, 1.0F)), 0U);
    EXPECT_EQ(std::bit_cast<std::uint32_t>(arctangent2(-0.0F, 1.0F)), 0x80000000U);
    EXPECT_EQ(arctangent2(0.0F, -1.0F), pi);
    EXPECT_EQ(arctangent2(-0.0F, -1.0F), -pi);
    EXPECT_EQ(arctangent2(0.0F, -0.0F), pi);
    EXPECT_EQ(arctangent2(0.0F, 0.0F), 0.0F);
    EXPECT_EQ(arctangent2(1.0F, -0.0F), half_pi);
}

TEST(Trig, ArcsineAndArccosineAreWithinOneUlpAndHitTheEnds) {
    for (int i = -1000; i <= 1000; ++i) {
        const float v = static_cast<float>(i) * 0.001F;
        expect_within_one_ulp(arcsine(v), std::asin(static_cast<double>(v)), v);
        expect_within_one_ulp(arccosine(v), std::acos(static_cast<double>(v)), v);
    }
    EXPECT_EQ(arccosine(1.0F), 0.0F);
    EXPECT_EQ(arccosine(-1.0F), pi);
    EXPECT_EQ(arcsine(1.0F), half_pi);
    EXPECT_EQ(arcsine(-1.0F), -half_pi);
}

// The same bits on every preset: native and wasm computing different bits changes this number.
// Hash of all results, NaN-free inputs only; re-record only for an intended change (with the reason).
TEST(Trig, ResultsAreBitIdenticalOnEveryTarget) {
    std::uint64_t hash = 0xcbf29ce484222325ULL;
    const auto mix = [&hash](float value) {
        hash = (hash ^ std::bit_cast<std::uint32_t>(value)) * 0x00000100000001b3ULL;
    };
    const volatile float step = 0.0137F;
    float angle = -300.0F;
    for (int i = 0; i < 40000; ++i) {
        angle += step;
        mix(sine(angle));
        mix(cosine(angle));
        mix(arctangent2(angle, 1.5F - angle));
        mix(arctangent(angle));
        const float unit = sine(angle * 0.5F);
        mix(arcsine(unit));
        mix(arccosine(unit));
    }
    EXPECT_EQ(hash, 11984109742497799203ULL);
}

}  // namespace
