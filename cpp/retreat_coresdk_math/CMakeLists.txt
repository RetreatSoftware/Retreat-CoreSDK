# Deterministic math for simulation and gameplay: vectors, quaternions, own trig, scalar rules, float-environment check.
retreat_add_library(retreat_coresdk_math src/trig.cpp src/float_env.cpp)
if(RETREAT_CORESDK_BUILD_TESTS)
    retreat_add_test(retreat_coresdk_math
        tests/scalar_test.cpp tests/vector_test.cpp tests/quat_test.cpp tests/trig_test.cpp tests/float_env_test.cpp)
endif()
