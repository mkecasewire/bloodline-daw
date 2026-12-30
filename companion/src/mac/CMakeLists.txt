# Builds the trial of VST3 plugins on a Mac. What it found is in docs/design/companion-mac.md.
#   cmake -S companion/src/mac -B out/trial && cmake --build out/trial
cmake_minimum_required(VERSION 3.20)
# macOS 11 is the first for Apple chips.
set(CMAKE_OSX_DEPLOYMENT_TARGET 11.0 CACHE STRING "Oldest macOS it runs on")
project(BloodlineTrial CXX OBJCXX)
if(NOT APPLE)
  message(FATAL_ERROR "This runs on a Mac only")
endif()

set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(CMAKE_OBJCXX_STANDARD 17)
set(CMAKE_OBJCXX_STANDARD_REQUIRED ON)
if(NOT CMAKE_BUILD_TYPE)
  set(CMAKE_BUILD_TYPE Release)
endif()

# The same parts of Steinberg's VST3 kit, at the same commits, as companion/CMakeLists.txt.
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
  ${hosting}/module.cpp ${hosting}/module_mac.mm ${hosting}/connectionproxy.cpp ${hosting}/eventlist.cpp
  ${hosting}/hostclasses.cpp ${hosting}/parameterchanges.cpp ${hosting}/plugprovider.cpp
  ${hosting}/pluginterfacesupport.cpp ${hosting}/processdata.cpp
  public.sdk/source/vst/vstinitiids.cpp public.sdk/source/vst/utility/stringconvert.cpp
  public.sdk/source/common/commoniids.cpp
  public.sdk/source/common/commonstringconvert.cpp public.sdk/source/common/memorystream.cpp
  public.sdk/source/common/threadchecker_mac.mm
  pluginterfaces/base/coreiids.cpp pluginterfaces/base/conststringtable.cpp pluginterfaces/base/funknown.cpp
  pluginterfaces/base/ustring.cpp
  base/source/baseiids.cpp base/source/fobject.cpp base/source/fdebug.cpp base/source/fstring.cpp
  base/source/fbuffer.cpp base/source/updatehandler.cpp base/thread/source/flock.cpp)
list(TRANSFORM sdk_sources PREPEND ${SDK}/)
add_library(sdk STATIC ${sdk_sources})
target_include_directories(sdk SYSTEM PUBLIC ${SDK})
target_compile_definitions(sdk PUBLIC $<IF:$<CONFIG:Debug>,DEVELOPMENT=1,RELEASE=1>)
# module_mac.mm does not compile without automatic reference counting. Nothing else in the kit minds it.
target_compile_options(sdk PRIVATE -w $<$<COMPILE_LANGUAGE:OBJCXX>:-fobjc-arc>)
target_link_libraries(sdk PUBLIC "-framework Cocoa")

add_executable(trial trial.mm)
target_compile_options(trial PRIVATE -Wall -Wextra -Werror -fobjc-arc)
target_link_libraries(trial PRIVATE sdk)

# Plugins that differ in what matters, to try the trial without anybody's.
set(plugin_sources
  public.sdk/source/main/macmain.cpp public.sdk/source/main/pluginfactory.cpp public.sdk/source/main/moduleinit.cpp
  public.sdk/source/common/pluginview.cpp public.sdk/source/vst/vstsinglecomponenteffect.cpp public.sdk/source/vst/vstbus.cpp
  public.sdk/source/vst/vstcomponentbase.cpp public.sdk/source/vst/vstparameters.cpp)
list(TRANSFORM plugin_sources PREPEND ${SDK}/)
add_library(plugin_parts OBJECT ${plugin_sources})
target_compile_options(plugin_parts PRIVATE -w)
target_link_libraries(plugin_parts PUBLIC sdk)
foreach(mood sized fixed bare keys crash hang crash-loading hang-loading)
  add_library(${mood} MODULE trial_plugin.mm)
  target_compile_options(${mood} PRIVATE -Wall -Wextra -Wno-unused-parameter -Werror -fobjc-arc)
  target_compile_definitions(${mood} PRIVATE MOOD="${mood}")
  target_link_libraries(${mood} PRIVATE plugin_parts)
  set_target_properties(${mood} PROPERTIES BUNDLE ON BUNDLE_EXTENSION vst3 MACOSX_BUNDLE_GUI_IDENTIFIER bloodline.trial.${mood}
    LIBRARY_OUTPUT_DIRECTORY plugins)
endforeach()
