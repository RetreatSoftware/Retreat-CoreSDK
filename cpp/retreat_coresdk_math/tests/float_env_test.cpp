#include "retreat_coresdk_math/float_env.hpp"

#include <gtest/gtest.h>

#include <string>

#if defined(__x86_64__) || defined(_M_X64)
#include <xmmintrin.h>
#endif

namespace {

using namespace retreat::coresdk_math;

TEST(FloatEnvironment, DefaultsAreAccepted) {
    EXPECT_TRUE(check_float_environment().has_value());
}

TEST(FloatEnvironment, EveryErrorHasAMessageSayingWhatToDo) {
    for (const MathError error :
         {MathError::FlushToZeroEnabled, MathError::DenormalsAreZeroEnabled, MathError::RoundingModeChanged}) {
        EXPECT_NE(std::string(describe(error)).find("restore"), std::string::npos);
    }
}

#if defined(__x86_64__) || defined(_M_X64)
TEST(FloatEnvironment, ChangedMxcsrIsReportedAndRestored) {
    const unsigned int saved = _mm_getcsr();
    _mm_setcsr(saved | 0x8000U);
    EXPECT_EQ(check_float_environment().error(), MathError::FlushToZeroEnabled);
    _mm_setcsr((saved & ~0x8000U) | 0x0040U);
    EXPECT_EQ(check_float_environment().error(), MathError::DenormalsAreZeroEnabled);
    _mm_setcsr((saved & ~0x0040U) | 0x2000U);
    EXPECT_EQ(check_float_environment().error(), MathError::RoundingModeChanged);
    _mm_setcsr(saved);
    EXPECT_TRUE(check_float_environment().has_value());
}
#endif

}  // namespace
