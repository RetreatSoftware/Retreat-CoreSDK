// Two-component vectors: a float point (Vec2) and an unsigned grid cell (UVec2). Plain values; add arithmetic
// with its first user (same rules as vec3.hpp: only + - * / and sqrt).
#pragma once

#include <cstdint>

namespace retreat::coresdk_math {

struct Vec2 {
    float x = 0.0F;
    float y = 0.0F;

    constexpr Vec2() = default;
    constexpr Vec2(float x_value, float y_value) : x(x_value), y(y_value) {}

    // Component equality (-0 equals +0, NaN equals nothing).
    [[nodiscard]] constexpr bool operator==(const Vec2&) const = default;
};

// A cell of a grid: column (x) and row (y).
struct UVec2 {
    std::uint32_t x = 0;
    std::uint32_t y = 0;

    constexpr UVec2() = default;
    constexpr UVec2(std::uint32_t x_value, std::uint32_t y_value) : x(x_value), y(y_value) {}

    [[nodiscard]] constexpr bool operator==(const UVec2&) const = default;
};

}  // namespace retreat::coresdk_math
