set(system_sources main.cpp platform.cpp window.cpp plugin_window.cpp hash.cpp files.cpp clap_system.cpp)
# Loads CLAP plugins too. Another system needs its own clap_system.cpp first, and its folders in plugin_paths.
set(WITH_CLAP ON)
set(system_kit public.sdk/source/vst/hosting/module_linux.cpp base/source/timer.cpp)
set(system_definitions)
find_package(Threads REQUIRED)
find_package(X11 REQUIRED)
set(system_libraries Threads::Threads X11::X11 ${CMAKE_DL_LIBS})
set(program_kind)
set(plugin_main public.sdk/source/main/linuxmain.cpp)
# The kit is also part of the test plugin, which is a shared library.
set(CMAKE_POSITION_INDEPENDENT_CODE ON)

# Only its headers. The program opens GTK itself: see window.cpp.
find_package(PkgConfig REQUIRED)
pkg_check_modules(GTK REQUIRED gtk+-3.0 gio-unix-2.0)

function(finish_program program)
  target_include_directories(${program} SYSTEM PRIVATE ${GTK_INCLUDE_DIRS})
endfunction()

function(finish_plugin plugin)
endfunction()
