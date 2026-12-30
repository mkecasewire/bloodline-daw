set(system_sources main.cpp platform.cpp plugin_window.cpp hash.cpp files.cpp)
set(system_kit public.sdk/source/vst/hosting/module_linux.cpp public.sdk/source/common/threadchecker_linux.cpp base/source/timer.cpp)
set(system_definitions)
find_package(Threads REQUIRED)
find_package(X11 REQUIRED)
set(system_libraries Threads::Threads X11::X11 ${CMAKE_DL_LIBS})
set(program_kind)
set(plugin_main public.sdk/source/main/linuxmain.cpp)
# The kit is also part of the test plugin, which is a shared library.
set(CMAKE_POSITION_INDEPENDENT_CODE ON)

function(finish_program program)
endfunction()

function(finish_plugin plugin)
endfunction()
