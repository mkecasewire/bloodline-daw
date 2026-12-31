# Builds the companion. What only one system needs is in src/<system>/sources.cmake. See README.md.
cmake_minimum_required(VERSION 3.20)
project(BloodlineCompanion CXX)
if(WIN32)
  set(SYSTEM windows)
elseif(APPLE)
  set(SYSTEM mac)
else()
  set(SYSTEM linux)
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

# The headers of CLAP 1.2.9, MIT licence. It has nothing to compile.
set(CLAP ${CMAKE_BINARY_DIR}/clap CACHE PATH "Folder that holds include/clap")
if(NOT EXISTS ${CLAP}/include/clap)
  FetchContent_Declare(clap GIT_REPOSITORY https://github.com/free-audio/clap GIT_TAG cd94482ba5941ae410809b6fbaed3bc851044270
    SOURCE_DIR ${CLAP} SOURCE_SUBDIR none)
  FetchContent_MakeAvailable(clap)
endif()

# It sets `system_sources`, `system_kit`, `system_definitions`, `system_libraries`, `program_kind` for add_executable and `plugin_main`,
# and has the functions `finish_program` and `finish_plugin`.
include(src/${SYSTEM}/sources.cmake)

set(hosting public.sdk/source/vst/hosting)
set(sdk_sources
  ${hosting}/module.cpp ${hosting}/connectionproxy.cpp ${hosting}/eventlist.cpp
  ${hosting}/hostclasses.cpp ${hosting}/parameterchanges.cpp ${hosting}/plugprovider.cpp
  ${hosting}/pluginterfacesupport.cpp ${hosting}/processdata.cpp
  public.sdk/source/vst/moduleinfo/moduleinfoparser.cpp
  public.sdk/source/vst/vstinitiids.cpp public.sdk/source/vst/utility/stringconvert.cpp
  public.sdk/source/vst/utility/vst2persistence.cpp public.sdk/source/common/commoniids.cpp
  public.sdk/source/common/commonstringconvert.cpp public.sdk/source/common/memorystream.cpp
  pluginterfaces/base/coreiids.cpp pluginterfaces/base/conststringtable.cpp pluginterfaces/base/funknown.cpp
  pluginterfaces/base/ustring.cpp
  base/source/baseiids.cpp base/source/fobject.cpp base/source/fdebug.cpp base/source/fstring.cpp
  base/source/fbuffer.cpp base/source/updatehandler.cpp base/thread/source/flock.cpp ${system_kit})
list(TRANSFORM sdk_sources PREPEND ${SDK}/)
add_library(sdk STATIC ${sdk_sources})
target_include_directories(sdk SYSTEM PUBLIC ${SDK})
target_compile_definitions(sdk PUBLIC $<IF:$<CONFIG:Debug>,DEVELOPMENT=1,RELEASE=1> ${system_definitions})
target_link_libraries(sdk PUBLIC ${system_libraries})

# An interface that is only a timer takes the place of the system's drivers, for check.mjs. Not for a release.
option(TIMER_DRIVER "Build test/timer_driver.cpp into the companion" OFF)
if(TIMER_DRIVER)
  list(REMOVE_ITEM system_sources driver.cpp)
  set(drivers test/timer_driver.cpp)
elseif(NOT has_drivers)
  set(drivers src/no_driver.cpp)
endif()
list(TRANSFORM system_sources PREPEND src/${SYSTEM}/)
add_executable(BloodlineCompanion ${program_kind} src/companion.cpp src/server.cpp src/children.cpp src/plugin.cpp src/clap.cpp src/sound.cpp src/common.cpp
  src/driver.cpp src/driver_page.cpp ${drivers} ${system_sources})
target_link_libraries(BloodlineCompanion PRIVATE sdk)
target_include_directories(BloodlineCompanion SYSTEM PRIVATE ${CLAP}/include)
if(MSVC)
  target_compile_options(sdk PRIVATE /w)
  target_compile_options(BloodlineCompanion PRIVATE /W4 /utf-8 /EHsc)
else()
  target_compile_options(sdk PRIVATE -w)
  target_compile_options(BloodlineCompanion PRIVATE -Wall -Wextra -Werror)
endif()
finish_program(BloodlineCompanion)

# A plugin that crashes and hangs on request, for check.mjs.
option(TEST_PLUGIN "Build test/rude.cpp" OFF)
if(TEST_PLUGIN)
  set(plugin_sources
    ${plugin_main} public.sdk/source/main/pluginfactory.cpp public.sdk/source/main/moduleinit.cpp
    public.sdk/source/common/pluginview.cpp public.sdk/source/vst/vstsinglecomponenteffect.cpp public.sdk/source/vst/vstbus.cpp
    public.sdk/source/vst/vstcomponentbase.cpp
    public.sdk/source/vst/vstparameters.cpp)
  list(TRANSFORM plugin_sources PREPEND ${SDK}/)
  add_library(Rude MODULE test/rude.cpp ${plugin_sources})
  target_link_libraries(Rude PRIVATE sdk)
  set_target_properties(Rude PROPERTIES PREFIX "" SUFFIX ".vst3")
  if(NOT MSVC)
    target_compile_options(Rude PRIVATE -w)
  endif()
  add_library(RudeClap MODULE test/rude_clap.cpp)
  target_include_directories(RudeClap SYSTEM PRIVATE ${CLAP}/include)
  target_link_libraries(RudeClap PRIVATE ${system_libraries})
  set_target_properties(RudeClap PROPERTIES PREFIX "" SUFFIX ".clap")
  if(NOT MSVC)
    target_compile_options(RudeClap PRIVATE -Wall -Wextra -Werror)
  endif()
  finish_plugin(Rude RudeClap)
endif()
