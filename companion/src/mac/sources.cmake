# Nobody has built this on a Mac yet.
enable_language(OBJCXX)
set(system_sources main.cpp platform.cpp files.cpp)
set(system_kit public.sdk/source/vst/hosting/module_mac.mm public.sdk/source/common/threadchecker_mac.mm)
set_source_files_properties(${SDK}/public.sdk/source/vst/hosting/module_mac.mm PROPERTIES COMPILE_OPTIONS -fobjc-arc)
set(system_definitions)
set(system_libraries "-framework Cocoa")
set(program_kind MACOSX_BUNDLE)
set(plugin_main public.sdk/source/main/macmain.cpp)

function(finish_program program)
endfunction()

function(finish_plugin plugin)
endfunction()
