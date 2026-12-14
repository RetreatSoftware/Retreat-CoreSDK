# The one way a Retreat C++ library and its test are declared. Flags are set per target here, never
# per directory, so they cannot leak into fetched dependencies. Lives in Retreat-CoreSDK (moved from the
# engine by task C1); every repository includes it from its pinned CoreSDK checkout.
include_guard(GLOBAL)

# Root of the repository being built (the parent of the top-level C++ folder), used to keep absolute build
# paths out of __FILE__ and debug info. Not relative to this file: CoreSDK's files are compiled in other
# repositories' builds too.
# A cache variable: CoreSDK includes this file from its own directory scope, and the including repository's
# targets read the variable from theirs.
get_filename_component(retreat_source_root "${CMAKE_SOURCE_DIR}/.." ABSOLUTE)
set(RETREAT_SOURCE_ROOT "${retreat_source_root}" CACHE INTERNAL "Root of the repository being built")

# The folder of clang's sanitizer runtime libraries and DLLs (native sanitizer builds only).
if(RETREAT_SANITIZE)
    execute_process(COMMAND "${CMAKE_CXX_COMPILER}" /clang:-print-resource-dir
                    OUTPUT_VARIABLE retreat_resource_dir OUTPUT_STRIP_TRAILING_WHITESPACE
                    COMMAND_ERROR_IS_FATAL ANY)
    file(TO_CMAKE_PATH "${retreat_resource_dir}/lib/windows" retreat_sanitizer_dir)
    set(RETREAT_SANITIZER_DIR "${retreat_sanitizer_dir}" CACHE INTERNAL "Folder of clang's sanitizer runtimes")
endif()

function(retreat_apply_options target)
    target_compile_features(${target} PUBLIC cxx_std_23)
    set_target_properties(${target} PROPERTIES CXX_EXTENSIONS OFF)
    if(EMSCRIPTEN)
        target_compile_options(${target} PRIVATE
            -Wall -Wextra -Werror
            -ffp-contract=off
            -fwasm-exceptions
            "-ffile-prefix-map=${RETREAT_SOURCE_ROOT}=.")
        target_compile_definitions(${target} PRIVATE
            $<$<CONFIG:Debug>:_LIBCPP_HARDENING_MODE=_LIBCPP_HARDENING_MODE_FAST>)
        target_link_options(${target} PUBLIC
            -fwasm-exceptions -sALLOW_MEMORY_GROWTH=1 -sSTACK_SIZE=1048576)
    else()
        # /GF- (no string pooling): the MSVC CRT and STL libraries are built by cl.exe, and they and clang-cl
        # code would emit an equal string literal as one COMDAT; lld-link may keep cl.exe's less aligned copy,
        # which clang reads with movaps (found with cl.exe-built dependencies, spike N). The vcpkg
        # dependencies are built with clang-cl and /GF- too (triplets/x64-windows-static-release.cmake).
        # clang-cl: /W4 is -Wall -Wextra (its -Wall means -Weverything). /clang: options come after
        # any /fp: option, so contraction stays off. -gline-tables-only keeps build/ small and is
        # embedded in the object, which sccache can cache (a shared .pdb it cannot).
        target_compile_options(${target} PRIVATE
            /W4 /WX /EHsc /utf-8 /GF-
            /clang:-ffp-contract=off
            "/clang:-ffile-prefix-map=${RETREAT_SOURCE_ROOT}=."
            $<$<CONFIG:Debug>:-gline-tables-only>)
        target_compile_definitions(${target} PRIVATE $<$<CONFIG:Debug>:_MSVC_STL_HARDENING=1>)
        target_link_options(${target} PUBLIC $<$<CONFIG:Debug>:/INCREMENTAL:NO>)
        if(RETREAT_SANITIZE)
            target_compile_options(${target} PRIVATE
                -fsanitize=address,undefined -fno-sanitize=vptr,function -fno-sanitize-recover=all)
            # The dependencies are built without ASan; without these the MSVC STL's annotation
            # check fails the link.
            target_compile_definitions(${target} PUBLIC
                _DISABLE_VECTOR_ANNOTATION _DISABLE_STRING_ANNOTATION _DISABLE_OPTIONAL_ANNOTATION)
            # CMake calls lld-link itself, so the runtimes clang's driver would add are named here
            # (static CRT: the shared ASan DLL plus its static thunk).
            target_link_options(${target} PUBLIC
                "/LIBPATH:${RETREAT_SANITIZER_DIR}"
                clang_rt.asan_dynamic-x86_64.lib
                /WHOLEARCHIVE:clang_rt.asan_static_runtime_thunk-x86_64.lib
                clang_rt.ubsan_standalone-x86_64.lib
                clang_rt.ubsan_standalone_cxx-x86_64.lib)
        endif()
    endif()
endfunction()

# retreat_add_library(<name> <sources...>): a static library with public headers in include/.
function(retreat_add_library name)
    add_library(${name} STATIC ${ARGN})
    target_include_directories(${name} PUBLIC "${CMAKE_CURRENT_SOURCE_DIR}/include")
    retreat_apply_options(${name})
endfunction()

# retreat_add_test(<library> <sources...>): the library's one test executable, <library>_test.
function(retreat_add_test library)
    set(test_name ${library}_test)
    add_executable(${test_name} ${ARGN})
    target_link_libraries(${test_name} PRIVATE ${library} GTest::gtest_main)
    retreat_apply_options(${test_name})
    if(EMSCRIPTEN)
        # Runs under node (CTest uses the Emscripten toolchain's emulator). EXIT_RUNTIME makes a
        # failing test's exit code reach CTest. A test that reads a repository file embeds it with
        # --embed-file (NODERAWFS breaks getcwd on Windows paths, which GoogleTest needs).
        target_link_options(${test_name} PRIVATE -sENVIRONMENT=node -sEXIT_RUNTIME=1)
    endif()
    add_test(NAME ${test_name} COMMAND ${test_name} --gtest_brief=1)
    if(RETREAT_SANITIZE)
        set_tests_properties(${test_name} PROPERTIES
            ENVIRONMENT_MODIFICATION "PATH=path_list_prepend:${RETREAT_SANITIZER_DIR}")
    endif()
endfunction()
