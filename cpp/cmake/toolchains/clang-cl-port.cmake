# Chain-loaded by the x64-windows-static-release triplet: every vcpkg dependency of a native preset is built with
# the pinned clang-cl, like our own code (task T2; mixing it with cl.exe-built libraries crashed twice).
# Keep this file self-contained: vcpkg hashes its contents into each package's ABI, not the files it includes
# (vcpkg's own windows.cmake is the one include; toolchain.test.mjs holds that).
if(NOT DEFINED ENV{RETREAT_LLVM_ROOT})
    message(FATAL_ERROR "RETREAT_LLVM_ROOT is not set. Run `node scripts/cpp/cpp.mjs build <preset>` from the "
                        "repository root instead of calling vcpkg or cmake directly.")
endif()
file(TO_CMAKE_PATH "$ENV{RETREAT_LLVM_ROOT}" retreat_llvm_root)
set(CMAKE_C_COMPILER "${retreat_llvm_root}/bin/clang-cl.exe")
set(CMAKE_CXX_COMPILER "${retreat_llvm_root}/bin/clang-cl.exe")
set(CMAKE_LINKER "${retreat_llvm_root}/bin/lld-link.exe")
set(CMAKE_AR "${retreat_llvm_root}/bin/llvm-lib.exe")
# CMake's cmcldeps wrapper passes /c65001 (vcpkg's resource flag) to clang-cl, which fails (FreeType's .rc).
set(CMAKE_NINJA_CMCLDEPS_RC OFF)
# vcpkg's Windows flags (/MT, /O2, /Z7, /utf-8, VCPKG_*_FLAGS): chain-loading this file replaces them otherwise.
# CMake's try_compile projects load this file again and need the variable too.
list(APPEND CMAKE_TRY_COMPILE_PLATFORM_VARIABLES _VCPKG_ROOT_DIR)
include("${_VCPKG_ROOT_DIR}/scripts/toolchains/windows.cmake")
