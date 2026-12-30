enable_language(OBJCXX)
set(CMAKE_OBJCXX_STANDARD 17)
set(CMAKE_OBJCXX_STANDARD_REQUIRED ON)
# macOS 11 is the first for Apple chips.
if(NOT CMAKE_OSX_DEPLOYMENT_TARGET)
  set(CMAKE_OSX_DEPLOYMENT_TARGET 11.0)
endif()
set(system_sources main.mm window.mm platform.mm plugin_window.mm files.cpp)
set(system_kit public.sdk/source/vst/hosting/module_mac.mm public.sdk/source/common/threadchecker_mac.mm)
set_source_files_properties(${SDK}/public.sdk/source/vst/hosting/module_mac.mm src/mac/main.mm src/mac/window.mm src/mac/platform.mm
  src/mac/plugin_window.mm test/rude.cpp
  PROPERTIES COMPILE_OPTIONS -fobjc-arc)
set(system_definitions)
set(system_libraries "-framework Cocoa")
set(program_kind MACOSX_BUNDLE)
set(plugin_main public.sdk/source/main/macmain.cpp)

function(finish_program program)
  set_target_properties(${program} PROPERTIES OUTPUT_NAME "Bloodline Companion" MACOSX_BUNDLE_INFO_PLIST ${CMAKE_SOURCE_DIR}/src/mac/Info.plist.in)
endfunction()

# The companion also looks for plugins inside its own bundle, so nothing has to be installed for a test.
function(finish_plugin plugin)
  set_source_files_properties(test/rude.cpp PROPERTIES LANGUAGE OBJCXX)
  set_target_properties(${plugin} PROPERTIES SUFFIX "" BUNDLE ON BUNDLE_EXTENSION vst3 MACOSX_BUNDLE_GUI_IDENTIFIER bloodline.test.rude
    LIBRARY_OUTPUT_DIRECTORY "${CMAKE_BINARY_DIR}/Bloodline Companion.app/Contents/VST3")
endfunction()
