// Tests of retreat_coresdk_rng. They replace the Rust tests of crates/retreat_rng (same names, snake_case):
//   matches_splitmix64_reference_output, same_seed_gives_same_sequence, different_seeds_give_different_sequences,
//   next_f32_stays_in_zero_to_one, range_f32_stays_in_range, range_f32_with_equal_bounds_returns_that_bound,
//   scaling_never_rounds_up_to_max, scaling_zero_returns_min, range_f32_panics_when_min_is_greater_than_max
//   (here: returns InvalidRange).
// The golden test reads migration/reference/rng_sequences.json, captured from the Rust crate (commit c0baf38):
// every sequence must match bit for bit, natively and in wasm, in debug and release.
#include "retreat_coresdk_rng/rng.hpp"

#include <gtest/gtest.h>

#include <array>
#include <bit>
#include <charconv>
#include <cmath>
#include <cstdint>
#include <fstream>
#include <limits>
#include <nlohmann/json.hpp>
#include <string>
#include <vector>

namespace {

using retreat::coresdk_rng::RetreatRng;
using retreat::coresdk_rng::RngError;

constexpr int sample_count = 10'000;

std::uint64_t parse_u64(const std::string& text, int base) {
    std::uint64_t value = 0;
    const auto result = std::from_chars(text.data(), text.data() + text.size(), value, base);
    EXPECT_EQ(result.ec, std::errc()) << "not a number in base " << base << ": " << text;
    return value;
}

nlohmann::json read_golden() {
    std::ifstream file(RETREAT_RNG_GOLDEN_FILE);
    EXPECT_TRUE(file.good()) << "cannot open the golden file " << RETREAT_RNG_GOLDEN_FILE
                             << ": run the test from a checkout that has migration/reference/";
    return nlohmann::json::parse(file);
}

TEST(RetreatRng, matches_splitmix64_reference_output) {
    // First outputs of the reference C implementation for seed 1234567.
    const std::array<std::uint64_t, 5> expected = {6457827717110365317ULL, 3203168211198807973ULL,
                                                   9817491932198370423ULL, 4593380528125082431ULL,
                                                   16408922859458223821ULL};
    RetreatRng rng = RetreatRng::from_seed(1234567);
    for (std::size_t index = 0; index < expected.size(); ++index) {
        EXPECT_EQ(rng.next_u64(), expected[index]) << "output #" << index << " differs from reference";
    }
}

TEST(RetreatRng, matches_the_rust_golden_sequences) {
    const nlohmann::json golden = read_golden();
    ASSERT_EQ(golden.size(), 9U);
    for (const auto& entry : golden) {
        const std::uint64_t seed = parse_u64(entry.at("seed").get<std::string>(), 10);
        SCOPED_TRACE("seed " + entry.at("seed").get<std::string>());

        RetreatRng u64_rng = RetreatRng::from_seed(seed);
        for (const auto& expected : entry.at("next_u64_hex")) {
            EXPECT_EQ(u64_rng.next_u64(), parse_u64(expected.get<std::string>(), 16));
        }

        RetreatRng f32_rng = RetreatRng::from_seed(seed);
        for (const auto& expected : entry.at("next_f32_bits")) {
            EXPECT_EQ(std::bit_cast<std::uint32_t>(f32_rng.next_f32()),
                      static_cast<std::uint32_t>(parse_u64(expected.get<std::string>(), 16)));
        }

        RetreatRng long_rng = RetreatRng::from_seed(seed);
        for (int draw = 0; draw < sample_count; ++draw) {
            static_cast<void>(long_rng.next_u64());
        }
        EXPECT_EQ(long_rng.next_u64(), parse_u64(entry.at("next_u64_after_10000_hex").get<std::string>(), 16));

        for (const auto& range : entry.at("range_f32")) {
            const auto min = static_cast<float>(range.at("min").get<double>());
            const auto max = static_cast<float>(range.at("max").get<double>());
            RetreatRng range_rng = RetreatRng::from_seed(seed);
            for (const auto& expected : range.at("bits")) {
                const auto value = range_rng.range_f32(min, max);
                ASSERT_TRUE(value.has_value());
                EXPECT_EQ(std::bit_cast<std::uint32_t>(*value),
                          static_cast<std::uint32_t>(parse_u64(expected.get<std::string>(), 16)))
                    << "range [" << min << ", " << max << ")";
            }
        }
    }
}

TEST(RetreatRng, same_seed_gives_same_sequence) {
    RetreatRng a = RetreatRng::from_seed(7);
    RetreatRng b = RetreatRng::from_seed(7);
    EXPECT_EQ(a, b);
    for (int draw = 0; draw < sample_count; ++draw) {
        EXPECT_EQ(a.next_u64(), b.next_u64());
    }
}

TEST(RetreatRng, a_copy_continues_the_same_sequence) {
    RetreatRng original = RetreatRng::from_seed(11);
    static_cast<void>(original.next_u64());
    RetreatRng snapshot = original;
    EXPECT_EQ(original.next_u64(), snapshot.next_u64());
    EXPECT_EQ(original, snapshot);
}

TEST(RetreatRng, different_seeds_give_different_sequences) {
    RetreatRng a = RetreatRng::from_seed(1);
    RetreatRng b = RetreatRng::from_seed(2);
    std::vector<std::uint64_t> a_values;
    std::vector<std::uint64_t> b_values;
    for (int draw = 0; draw < 8; ++draw) {
        a_values.push_back(a.next_u64());
        b_values.push_back(b.next_u64());
    }
    EXPECT_NE(a_values, b_values);
}

TEST(RetreatRng, next_f32_stays_in_zero_to_one) {
    RetreatRng rng = RetreatRng::from_seed(3);
    for (int draw = 0; draw < sample_count; ++draw) {
        const float value = rng.next_f32();
        EXPECT_GE(value, 0.0F);
        EXPECT_LT(value, 1.0F);
    }
}

TEST(RetreatRng, range_f32_stays_in_range) {
    RetreatRng rng = RetreatRng::from_seed(4);
    for (int draw = 0; draw < sample_count; ++draw) {
        const auto value = rng.range_f32(-5.0F, 5.0F);
        ASSERT_TRUE(value.has_value());
        EXPECT_GE(*value, -5.0F);
        EXPECT_LT(*value, 5.0F);
    }
}

TEST(RetreatRng, range_f32_with_equal_bounds_returns_that_bound) {
    RetreatRng rng = RetreatRng::from_seed(5);
    EXPECT_EQ(rng.range_f32(2.5F, 2.5F), 2.5F);
}

TEST(RetreatRng, scaling_never_rounds_up_to_max) {
    // The largest unit value is (2^24 - 1) / 2^24. Each pair rounds up to max without the guard.
    constexpr float largest_unit = 1.0F - (1.0F / 16777216.0F);
    const std::array<std::array<float, 2>, 3> ranges = {{{100.0F, 101.0F}, {0.1F, 0.3F}, {1.0e6F, 1.0e6F + 1.0F}}};
    for (const auto& range : ranges) {
        const float value = retreat::coresdk_rng::scale_unit_to_half_open_range(largest_unit, range[0], range[1]);
        EXPECT_LT(value, range[1]) << "[" << range[0] << ", " << range[1] << ")";
        EXPECT_GE(value, range[0]);
    }
}

TEST(RetreatRng, scaling_zero_returns_min) {
    EXPECT_EQ(retreat::coresdk_rng::scale_unit_to_half_open_range(0.0F, -3.0F, 7.0F), -3.0F);
}

TEST(RetreatRng, range_f32_returns_invalid_range_and_keeps_the_state) {
    RetreatRng rng = RetreatRng::from_seed(6);
    const RetreatRng before = rng;
    const float nan = std::numeric_limits<float>::quiet_NaN();
    const float inf = std::numeric_limits<float>::infinity();
    for (const auto& range :
         std::vector<std::array<float, 2>>{{1.0F, 0.0F}, {nan, 1.0F}, {0.0F, nan}, {0.0F, inf}, {-inf, 0.0F}}) {
        const auto value = rng.range_f32(range[0], range[1]);
        ASSERT_FALSE(value.has_value());
        EXPECT_EQ(value.error(), RngError::InvalidRange);
    }
    EXPECT_EQ(rng, before);
    EXPECT_NE(std::string(retreat::coresdk_rng::describe(RngError::InvalidRange)).find("invalid range"),
              std::string::npos);
}

}  // namespace
