cmake_minimum_required(VERSION 3.30...4.1)
project(retreat_coresdk LANGUAGES CXX)

# Off when another repository builds CoreSDK as a dependency, so it does not build CoreSDK's tests.
option(RETREAT_CORESDK_BUILD_TESTS "Build CoreSDK's test executables" ${PROJECT_IS_TOP_LEVEL})
option(RETREAT_SANITIZE "Build with AddressSanitizer and UBSan (native only)" OFF)

include(cmake/retreat_targets.cmake)

if(RETREAT_CORESDK_BUILD_TESTS)
    enable_testing()
    find_package(GTest CONFIG REQUIRED)
endif()

add_subdirectory(retreat_coresdk_rng)
add_subdirectory(retreat_coresdk_math)
