enable_language(OBJCXX)
set(CMAKE_OBJCXX_STANDARD 17)
set(CMAKE_OBJCXX_STANDARD_REQUIRED ON)
# macOS 11 is the first for Apple chips.
if(NOT CMAKE_OSX_DEPLOYMENT_TARGET)
  set(CMAKE_OSX_DEPLOYMENT_TARGET 11.0)
endif()
set(system_sources main.mm window.mm platform.mm plugin_window.mm files.mm clap_system.mm)
set(system_kit public.sdk/source/vst/hosting/module_mac.mm)
set_source_files_properties(${SDK}/public.sdk/source/vst/hosting/module_mac.mm src/mac/main.mm src/mac/window.mm src/mac/platform.mm
  src/mac/plugin_window.mm src/mac/files.mm src/mac/clap_system.mm test/files_mac.mm test/answer_mac.mm test/rude.cpp test/rude_clap.cpp
  PROPERTIES COMPILE_OPTIONS -fobjc-arc)
set(system_definitions)
set(system_libraries "-framework Cocoa")
set(program_kind MACOSX_BUNDLE)
set(plugin_main public.sdk/source/main/macmain.cpp)

function(finish_program program)
  set_target_properties(${program} PROPERTIES OUTPUT_NAME "Bloodline Companion" MACOSX_BUNDLE_INFO_PLIST ${CMAKE_SOURCE_DIR}/src/mac/Info.plist.in)
endfunction()

# A program for tests can be given a made-up folder of drives, so that nobody's own are searched.
if(TEST_PLUGIN)
  set_source_files_properties(src/mac/files.mm PROPERTIES COMPILE_DEFINITIONS MADE_UP_DRIVES)
endif()

# The companion also looks for plugins inside its own bundle, so nothing has to be installed for a test.
function(finish_plugin plugin clap)
  set_source_files_properties(test/rude.cpp test/rude_clap.cpp PROPERTIES LANGUAGE OBJCXX)
  set_target_properties(${plugin} PROPERTIES SUFFIX "" BUNDLE ON BUNDLE_EXTENSION vst3 MACOSX_BUNDLE_GUI_IDENTIFIER bloodline.test.rude
    LIBRARY_OUTPUT_DIRECTORY "${CMAKE_BINARY_DIR}/Bloodline Companion.app/Contents/VST3")
  set_target_properties(${clap} PROPERTIES SUFFIX "" BUNDLE ON BUNDLE_EXTENSION clap MACOSX_BUNDLE_GUI_IDENTIFIER bloodline.test.clap)
  add_library(Answer SHARED test/answer_mac.mm)
  target_link_libraries(Answer PRIVATE ${system_libraries})
  set_target_properties(Answer PROPERTIES PREFIX "" SUFFIX ".dylib")
  add_executable(FilesTest test/files_mac.mm src/mac/files.mm src/mac/platform.mm src/common.cpp)
  target_link_libraries(FilesTest PRIVATE sdk)
  target_compile_options(FilesTest PRIVATE -Wall -Wextra -Werror)
endfunction()
