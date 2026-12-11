#include "retreat_coresdk_math/float_env.hpp"

#if defined(__x86_64__) || defined(_M_X64)
#include <xmmintrin.h>
#endif

namespace retreat::coresdk_math {

std::expected<void, MathError> check_float_environment() {
#if defined(__x86_64__) || defined(_M_X64)
    constexpr unsigned int denormals_are_zero = 0x0040U;
    constexpr unsigned int rounding_mask = 0x6000U;
    constexpr unsigned int flush_to_zero = 0x8000U;
    const unsigned int csr = _mm_getcsr();
    if ((csr & flush_to_zero) != 0U) {
        return std::unexpected(MathError::FlushToZeroEnabled);
    }
    if ((csr & denormals_are_zero) != 0U) {
        return std::unexpected(MathError::DenormalsAreZeroEnabled);
    }
    if ((csr & rounding_mask) != 0U) {
        return std::unexpected(MathError::RoundingModeChanged);
    }
#endif
    return {};
}

const char* describe(MathError error) {
    switch (error) {
        case MathError::FlushToZeroEnabled:
            return "MXCSR flush-to-zero is on for this thread: denormal results become 0 and differ from wasm. "
                   "Find the library or call that set it (_MM_SET_FLUSH_ZERO_MODE, _controlfp, a graphics or audio "
                   "driver) and restore the default before the simulation step.";
        case MathError::DenormalsAreZeroEnabled:
            return "MXCSR denormals-are-zero is on for this thread: denormal inputs read as 0 and differ from wasm. "
                   "Find the library or call that set it (_MM_SET_DENORMALS_ZERO_MODE, a driver) and restore the "
                   "default before the simulation step.";
        case MathError::RoundingModeChanged:
            return "The MXCSR rounding mode of this thread is not round-to-nearest: every inexact result differs "
                   "from wasm. Find the library or call that changed it (_MM_SET_ROUNDING_MODE, fesetround) and "
                   "restore it before the simulation step.";
    }
    return "unknown MathError";
}

}  // namespace retreat::coresdk_math
