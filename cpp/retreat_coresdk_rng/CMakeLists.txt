# Seeded deterministic RNG (SplitMix64). C++ port of the Rust crate retreat_rng.
retreat_add_library(retreat_coresdk_rng src/rng.cpp)
if(RETREAT_CORESDK_BUILD_TESTS)
    find_package(nlohmann_json CONFIG REQUIRED)
    retreat_add_test(retreat_coresdk_rng tests/rng_test.cpp)
    target_link_libraries(retreat_coresdk_rng_test PRIVATE nlohmann_json::nlohmann_json)
    # The golden file captured from the frozen Rust crate (task G); the test names it.
    get_filename_component(golden_file "${CMAKE_CURRENT_SOURCE_DIR}/../../migration/reference/rng_sequences.json" ABSOLUTE)
    if(EMSCRIPTEN)
        # The wasm test has no access to the repository's files: the golden file is embedded in the program.
        target_link_options(retreat_coresdk_rng_test PRIVATE "--embed-file=${golden_file}@/rng_sequences.json")
        set_property(TARGET retreat_coresdk_rng_test APPEND PROPERTY LINK_DEPENDS "${golden_file}")
        target_compile_definitions(retreat_coresdk_rng_test PRIVATE RETREAT_RNG_GOLDEN_FILE="/rng_sequences.json")
    else()
        target_compile_definitions(retreat_coresdk_rng_test PRIVATE RETREAT_RNG_GOLDEN_FILE="${golden_file}")
    endif()
endif()
