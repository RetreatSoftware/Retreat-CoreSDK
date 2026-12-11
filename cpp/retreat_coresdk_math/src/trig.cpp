#include "retreat_coresdk_math/trig.hpp"

#include <array>
#include <bit>
#include <cmath>
#include <cstddef>
#include <cstdint>
#include <numbers>

#include "retreat_coresdk_math/scalar.hpp"

namespace retreat::coresdk_math {
namespace {

// 2/pi, and pi/2 as three pieces: two with 32 significant bits (k * piece is exact in double for |k| < 2^21)
// and the remainder. Cody-Waite reduction: angle - k*pi/2 with almost no loss for |angle| up to 1e6.
constexpr double two_over_pi = 0x1.45f306dc9c883p-1;
constexpr double half_pi_piece_1 = 0x1.921fb544p+0;
constexpr double half_pi_piece_2 = 0x1.0b4611a6p-34;
constexpr double half_pi_piece_3 = 0x1.3198a2e037073p-69;
constexpr double half_pi_double = 0x1.921fb54442d18p+0;
constexpr double pi_double = std::numbers::pi;
constexpr double tan_pi_over_8 = 0.41421356237309503;
constexpr double pi_over_8 = 0.39269908169872414;

constexpr std::size_t sine_terms = 8;    // r^1 .. r^15
constexpr std::size_t cosine_terms = 8;  // r^0 .. r^16
constexpr std::size_t arctangent_terms = 24;

// Taylor coefficients, computed by division at compile time (correctly rounded, like at run time).
constexpr std::array<double, sine_terms> make_sine_coefficients() {
    std::array<double, sine_terms> out{};
    double factorial = 1.0;
    for (std::size_t i = 0; i < sine_terms; ++i) {
        const auto n = static_cast<double>((2 * i) + 1);
        if (i > 0) {
            factorial = factorial * (n - 1.0) * n;
        }
        out[i] = ((i % 2 == 0) ? 1.0 : -1.0) / factorial;
    }
    return out;
}
constexpr std::array<double, cosine_terms> make_cosine_coefficients() {
    std::array<double, cosine_terms> out{};
    double factorial = 1.0;
    for (std::size_t i = 0; i < cosine_terms; ++i) {
        const auto n = static_cast<double>(2 * i);
        if (i > 0) {
            factorial = factorial * (n - 1.0) * n;
        }
        out[i] = ((i % 2 == 0) ? 1.0 : -1.0) / factorial;
    }
    return out;
}
constexpr std::array<double, arctangent_terms> make_arctangent_coefficients() {
    std::array<double, arctangent_terms> out{};
    for (std::size_t i = 0; i < arctangent_terms; ++i) {
        out[i] = ((i % 2 == 0) ? 1.0 : -1.0) / static_cast<double>((2 * i) + 1);
    }
    return out;
}
constexpr auto sine_coefficients = make_sine_coefficients();
constexpr auto cosine_coefficients = make_cosine_coefficients();
constexpr auto arctangent_coefficients = make_arctangent_coefficients();

// sin(r) and cos(r) for |r| <= pi/4 + a little.
double sine_kernel(double r) {
    const double r2 = r * r;
    double sum = sine_coefficients[sine_terms - 1];
    for (std::size_t i = sine_terms - 1; i-- > 0;) {
        sum = sine_coefficients[i] + (r2 * sum);
    }
    return r * sum;
}
double cosine_kernel(double r) {
    const double r2 = r * r;
    double sum = cosine_coefficients[cosine_terms - 1];
    for (std::size_t i = cosine_terms - 1; i-- > 0;) {
        sum = cosine_coefficients[i] + (r2 * sum);
    }
    return sum;
}

struct Reduced {
    double remainder = 0.0;
    std::uint32_t quadrant = 0;
};

// Precondition: |angle| <= max_angle_radians.
Reduced reduce(float angle) {
    const auto d = static_cast<double>(angle);
    const double scaled = d * two_over_pi;
    // |scaled| <= 6.4e5, so the conversion is defined; nearest integer (ties do not matter here).
    const auto k = static_cast<std::int32_t>(scaled + (scaled >= 0.0 ? 0.5 : -0.5));
    const auto kd = static_cast<double>(k);
    const double r = ((d - (kd * half_pi_piece_1)) - (kd * half_pi_piece_2)) - (kd * half_pi_piece_3);
    return {.remainder = r, .quadrant = static_cast<std::uint32_t>(k) & 3U};
}

bool in_domain(float angle) {
    return abs_of(angle) <= max_angle_radians;  // false for NaN
}

double sine_of_quadrant(double r, std::uint32_t quadrant) {
    switch (quadrant & 3U) {
        case 0U:
            return sine_kernel(r);
        case 1U:
            return cosine_kernel(r);
        case 2U:
            return -sine_kernel(r);
        default:
            return -cosine_kernel(r);
    }
}

double arctangent_series(double u) {
    const double u2 = u * u;
    double sum = arctangent_coefficients[arctangent_terms - 1];
    for (std::size_t i = arctangent_terms - 1; i-- > 0;) {
        sum = arctangent_coefficients[i] + (u2 * sum);
    }
    return u * sum;
}

// atan on [0, 1], in double.
double arctangent_unit(double t) {
    if (t <= tan_pi_over_8) {
        return arctangent_series(t);  // direct: keeps the relative accuracy for tiny t
    }
    // atan(t) = pi/8 + atan((t - c) / (1 + t c)), c = tan(pi/8): the series argument stays below 0.42.
    const double u = (t - tan_pi_over_8) / (1.0 + (t * tan_pi_over_8));
    return pi_over_8 + arctangent_series(u);
}

bool sign_bit(double v) {
    return (std::bit_cast<std::uint64_t>(v) >> 63U) != 0U;
}

// atan2 in double; arguments finite.
double arctangent2_double(double y, double x) {
    const double ax = sign_bit(x) ? -x : x;
    const double ay = sign_bit(y) ? -y : y;
    double angle = 0.0;
    if (ax == 0.0 && ay == 0.0) {
        angle = sign_bit(x) ? pi_double : 0.0;
    } else if (ax >= ay) {
        angle = arctangent_unit(ay / ax);
        if (sign_bit(x)) {
            angle = pi_double - angle;
        }
    } else {
        angle = half_pi_double - arctangent_unit(ax / ay);
        if (sign_bit(x)) {
            angle = pi_double - angle;
        }
    }
    return sign_bit(y) ? -angle : angle;
}

bool finite_float(float v) {
    return abs_of(v) <= 3.4028234663852886e38F;  // false for NaN and infinity
}

}  // namespace

float math_nan() {
    return std::bit_cast<float>(std::uint32_t{0x7fc00000U});
}

float sine(float angle) {
    if (!in_domain(angle)) {
        return math_nan();
    }
    const Reduced reduced = reduce(angle);
    return static_cast<float>(sine_of_quadrant(reduced.remainder, reduced.quadrant));
}

float cosine(float angle) {
    if (!in_domain(angle)) {
        return math_nan();
    }
    const Reduced reduced = reduce(angle);
    return static_cast<float>(sine_of_quadrant(reduced.remainder, reduced.quadrant + 1U));
}

SineCosine sine_cosine(float angle) {
    if (!in_domain(angle)) {
        return {.sine_value = math_nan(), .cosine_value = math_nan()};
    }
    const Reduced reduced = reduce(angle);
    return {.sine_value = static_cast<float>(sine_of_quadrant(reduced.remainder, reduced.quadrant)),
            .cosine_value = static_cast<float>(sine_of_quadrant(reduced.remainder, reduced.quadrant + 1U))};
}

float arctangent2(float y, float x) {
    if (!finite_float(y) || !finite_float(x)) {
        return math_nan();
    }
    return static_cast<float>(arctangent2_double(static_cast<double>(y), static_cast<double>(x)));
}

float arctangent(float value) {
    return arctangent2(value, 1.0F);
}

float arcsine(float value) {
    if (!(abs_of(value) <= 1.0F)) {
        return math_nan();
    }
    const auto v = static_cast<double>(value);
    return static_cast<float>(arctangent2_double(v, std::sqrt((1.0 - v) * (1.0 + v))));
}

float arccosine(float value) {
    if (!(abs_of(value) <= 1.0F)) {
        return math_nan();
    }
    const auto v = static_cast<double>(value);
    return static_cast<float>(arctangent2_double(std::sqrt((1.0 - v) * (1.0 + v)), v));
}

}  // namespace retreat::coresdk_math
