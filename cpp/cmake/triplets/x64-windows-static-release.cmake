# Dependencies of every native preset (native-debug included): static CRT, release only.
# Why release only: one runtime library (/MT) everywhere, which ASan needs, halves dependency build
# time and disk, and keeps a debug game playable.
# Built with the pinned LLVM's clang-cl (toolchain file below) against the STL and CRT of the pinned MSVC
# toolset. vcpkg hashes clang-cl.exe itself into each package, so an LLVM bump rebuilds every dependency
# and a different install path does not; never set VCPKG_DISABLE_COMPILER_TRACKING.
# LLVM 22.1.8
set(VCPKG_TARGET_ARCHITECTURE x64)
set(VCPKG_CRT_LINKAGE static)
set(VCPKG_LIBRARY_LINKAGE static)
set(VCPKG_BUILD_TYPE release)
# The same MSVC toolset as engine/toolchain.json (toolchain.test.mjs keeps them equal).
set(VCPKG_PLATFORM_TOOLSET v145)
set(VCPKG_PLATFORM_TOOLSET_VERSION 14.52)
set(VCPKG_CHAINLOAD_TOOLCHAIN_FILE "${CMAKE_CURRENT_LIST_DIR}/../toolchains/clang-cl-port.cmake")
# A chain-loaded toolchain turns vcvars off; clang-cl needs INCLUDE and LIB of the pinned toolset.
set(VCPKG_LOAD_VCVARS_ENV ON)
# Ports build in a clean environment. Untracked: a machine path must not change a package's ABI.
set(VCPKG_ENV_PASSTHROUGH_UNTRACKED RETREAT_LLVM_ROOT)
# No string pooling, as in our own targets (retreat_targets.cmake says why).
set(VCPKG_C_FLAGS "/GF-")
set(VCPKG_CXX_FLAGS "/GF-")
