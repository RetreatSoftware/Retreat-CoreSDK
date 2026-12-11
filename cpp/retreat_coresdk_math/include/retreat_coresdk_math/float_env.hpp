// Check of the floating-point environment of the calling thread (native x86-64; wasm has nothing to check).
//
// A dependency (a driver, an audio library) can set flush-to-zero or denormals-are-zero in the thread's MXCSR
// register, or change the rounding mode; every denormal result then differs from wasm's, and the simulation
// diverges. A simulation step calls this first and stops with the message when it fails. It only reads the
// register, never sets it: whoever changed it must be found and fixed.
#pragma once

#include <cstdint>
#include <expected>

namespace retreat::coresdk_math {

enum class MathError : std::uint8_t {
    FlushToZeroEnabled,
    DenormalsAreZeroEnabled,
    RoundingModeChanged,
};

// Ok when the thread uses IEEE defaults: no flush-to-zero, no denormals-are-zero, round to nearest.
[[nodiscard]] std::expected<void, MathError> check_float_environment();

// What went wrong and what to do.
[[nodiscard]] const char* describe(MathError error);

}  // namespace retreat::coresdk_math
