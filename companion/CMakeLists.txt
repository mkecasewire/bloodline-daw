# Builds BloodlineCompanion.exe. See README.md.
cmake_minimum_required(VERSION 3.20)
project(BloodlineCompanion CXX)
if(NOT WIN32)
  message(FATAL_ERROR "The companion runs on Windows. To build it elsewhere, pass -DCMAKE_TOOLCHAIN_FILE=mingw.cmake")
endif()

set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
if(NOT CMAKE_BUILD_TYPE AND NOT CMAKE_CONFIGURATION_TYPES)
  set(CMAKE_BUILD_TYPE Release)
endif()
set(CMAKE_MSVC_RUNTIME_LIBRARY "MultiThreaded")

# Steinberg's VST3 kit 3.8.0 build 66, MIT licence. Only these three parts of it are needed.
set(SDK ${CMAKE_BINARY_DIR}/vst3sdk CACHE PATH "Folder that holds base, pluginterfaces and public.sdk")
include(FetchContent)
function(sdk_part folder repository commit)
  if(NOT EXISTS ${SDK}/${folder})
    FetchContent_Declare(${repository} GIT_REPOSITORY https://github.com/steinbergmedia/${repository} GIT_TAG ${commit}
      SOURCE_DIR ${SDK}/${folder} SOURCE_SUBDIR none)
    FetchContent_MakeAvailable(${repository})
  endif()
endfunction()
sdk_part(base vst3_base 3d2e82f8e6bff59c1d8b7a27491a29c2286b5206)
sdk_part(pluginterfaces vst3_pluginterfaces 31d6eeba6daaa3e2a8bfbe3e7a90ca0b7fbfbc1c)
sdk_part(public.sdk vst3_public_sdk a3911a4615dabbfdfd9d181ee26b05c70c289a95)

set(hosting public.sdk/source/vst/hosting)
set(sdk_sources
  ${hosting}/module.cpp ${hosting}/module_win32.cpp ${hosting}/connectionproxy.cpp ${hosting}/eventlist.cpp
  ${hosting}/hostclasses.cpp ${hosting}/parameterchanges.cpp ${hosting}/plugprovider.cpp
  ${hosting}/pluginterfacesupport.cpp ${hosting}/processdata.cpp
  public.sdk/source/vst/vstinitiids.cpp public.sdk/source/vst/utility/stringconvert.cpp
  public.sdk/source/vst/utility/vst2persistence.cpp public.sdk/source/common/commoniids.cpp
  public.sdk/source/common/commonstringconvert.cpp public.sdk/source/common/memorystream.cpp
  public.sdk/source/common/threadchecker_win32.cpp
  pluginterfaces/base/coreiids.cpp pluginterfaces/base/conststringtable.cpp pluginterfaces/base/funknown.cpp
  pluginterfaces/base/ustring.cpp
  base/source/baseiids.cpp base/source/fobject.cpp base/source/fdebug.cpp base/source/fstring.cpp
  base/source/fbuffer.cpp base/source/updatehandler.cpp base/thread/source/flock.cpp)
list(TRANSFORM sdk_sources PREPEND ${SDK}/)
add_library(sdk STATIC ${sdk_sources})
target_include_directories(sdk SYSTEM PUBLIC ${SDK})
target_compile_definitions(sdk PUBLIC $<IF:$<CONFIG:Debug>,DEVELOPMENT=1,RELEASE=1> UNICODE _UNICODE NOMINMAX
  _WIN32_WINNT=0x0A00)
target_link_libraries(sdk PUBLIC ole32 oleaut32 uuid shell32)

add_executable(BloodlineCompanion WIN32 src/main.cpp src/server.cpp src/children.cpp src/plugin.cpp src/files.cpp)
target_link_libraries(BloodlineCompanion PRIVATE sdk ws2_32 bcrypt gdi32 user32)
if(MINGW)
  target_compile_options(sdk PRIVATE -w)
  target_compile_options(BloodlineCompanion PRIVATE -Wall -Wextra -Werror)
  target_link_options(BloodlineCompanion PRIVATE -municode -static -s)
elseif(MSVC)
  target_compile_options(sdk PRIVATE /w)
  target_compile_options(BloodlineCompanion PRIVATE /W4 /utf-8 /EHsc)
endif()

# A plugin that crashes and hangs on request, and a program that answers questions, for check.mjs.
option(TEST_PLUGIN "Build test/rude.cpp" OFF)
if(TEST_PLUGIN)
  set(plugin_sources
    public.sdk/source/main/dllmain.cpp public.sdk/source/main/pluginfactory.cpp public.sdk/source/main/moduleinit.cpp
    public.sdk/source/common/pluginview.cpp public.sdk/source/vst/vstsinglecomponenteffect.cpp public.sdk/source/vst/vstbus.cpp
    public.sdk/source/vst/vstcomponentbase.cpp
    public.sdk/source/vst/vstparameters.cpp)
  list(TRANSFORM plugin_sources PREPEND ${SDK}/)
  add_library(Rude MODULE test/rude.cpp ${plugin_sources})
  target_link_libraries(Rude PRIVATE sdk user32)
  set_target_properties(Rude PROPERTIES PREFIX "" SUFFIX ".vst3")
  if(MINGW)
    target_compile_options(Rude PRIVATE -w)
    target_link_options(Rude PRIVATE -static -s)
  endif()
  # Presses the buttons of the companion's window.
  add_executable(Answer WIN32 test/answer.cpp)
  target_compile_definitions(Answer PRIVATE UNICODE _UNICODE)
  target_link_libraries(Answer PRIVATE user32)
  if(MINGW)
    target_link_options(Answer PRIVATE -municode -static -s)
  endif()
endif()
