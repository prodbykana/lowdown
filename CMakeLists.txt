cmake_minimum_required (VERSION 3.22)

# A universal build (Intel x86_64 + Apple Silicon arm64) runs on both kinds of Mac. These must be set before project().
if (APPLE)
    set (CMAKE_OSX_DEPLOYMENT_TARGET "10.15" CACHE STRING "Oldest macOS the plugin supports")
    set (CMAKE_OSX_ARCHITECTURES "x86_64;arm64" CACHE STRING "Processor types to build for")
endif()

project (Lowdown VERSION 1.0.0 LANGUAGES C CXX)

set (CMAKE_CXX_STANDARD 17)
set (CMAKE_CXX_STANDARD_REQUIRED ON)
set (CMAKE_CXX_EXTENSIONS OFF)

option (LOWDOWN_BUILD_TESTS "Also build the test programs" OFF)
set (LOWDOWN_JUCE_DIR "" CACHE PATH "Use this JUCE folder instead of downloading JUCE")

# ---------------------------------------------------------------- JUCE
if (LOWDOWN_JUCE_DIR)
    add_subdirectory ("${LOWDOWN_JUCE_DIR}" "${CMAKE_BINARY_DIR}/juce")
else()
    include (FetchContent)
    FetchContent_Declare (juce
        GIT_REPOSITORY https://github.com/juce-framework/JUCE.git
        GIT_TAG        8.0.18-security
        GIT_SHALLOW    ON)
    FetchContent_MakeAvailable (juce)
endif()

# ---------------------------------------------------------------- the page that fills the plugin window
juce_add_binary_data (LowdownUI SOURCES ui/lowdown-plugin.html)
set_target_properties (LowdownUI PROPERTIES POSITION_INDEPENDENT_CODE ON)

# ---------------------------------------------------------------- the plugin
juce_add_plugin (Lowdown
    VERSION                     ${PROJECT_VERSION}
    COMPANY_NAME                "Lowdown"
    BUNDLE_ID                   com.lowdown.lowdown
    PRODUCT_NAME                "Lowdown"
    FORMATS                     VST3 Standalone
    IS_SYNTH                    TRUE
    NEEDS_MIDI_INPUT            TRUE
    NEEDS_MIDI_OUTPUT           FALSE
    IS_MIDI_EFFECT              FALSE
    EDITOR_WANTS_KEYBOARD_FOCUS TRUE
    COPY_PLUGIN_AFTER_BUILD     FALSE
    NEEDS_WEB_BROWSER           TRUE
    PLUGIN_MANUFACTURER_CODE    Ldwn
    PLUGIN_CODE                 Ld8f
    VST3_CATEGORIES             Instrument Synth)

set (LOWDOWN_SOURCES
    Source/ExportBar.cpp
    Source/PluginEditor.cpp
    Source/PluginProcessor.cpp
    Source/PreviewPlayer.cpp)

target_sources (Lowdown PRIVATE ${LOWDOWN_SOURCES})
target_include_directories (Lowdown PRIVATE Source)

target_compile_definitions (Lowdown PUBLIC
    JUCE_WEB_BROWSER=1
    JUCE_USE_CURL=0
    JUCE_VST3_CAN_REPLACE_VST2=0)

target_link_libraries (Lowdown
    PRIVATE
        LowdownUI
        juce::juce_audio_utils
        juce::juce_gui_extra
    PUBLIC
        juce::juce_recommended_config_flags
        juce::juce_recommended_warning_flags)

# ---------------------------------------------------------------- tests (optional)
if (LOWDOWN_BUILD_TESTS)
    # The audio player on its own, without JUCE
    add_executable (LowdownPlayerTests Tests/PlayerTests.cpp Source/PreviewPlayer.cpp)
    target_include_directories (LowdownPlayerTests PRIVATE Source)
    target_compile_features (LowdownPlayerTests PRIVATE cxx_std_17)

    # The plugin window in an ordinary application, driven by a script (needs a display: see scripts/run_harness_linux.sh)
    if (UNIX AND NOT APPLE)
        juce_add_gui_app (LowdownHarness PRODUCT_NAME "LowdownHarness" NEEDS_WEB_BROWSER TRUE)
        target_sources (LowdownHarness PRIVATE Tests/EditorHarness.cpp ${LOWDOWN_SOURCES})
        target_include_directories (LowdownHarness PRIVATE Source)
        target_compile_definitions (LowdownHarness PRIVATE
            JUCE_WEB_BROWSER=1
            JUCE_USE_CURL=0
            JUCE_APPLICATION_NAME_STRING="LowdownHarness"
            JUCE_APPLICATION_VERSION_STRING="1.0.0")
        target_link_libraries (LowdownHarness
            PRIVATE
                LowdownUI
                juce::juce_audio_utils
                juce::juce_gui_extra
                juce::juce_recommended_config_flags
                juce::juce_recommended_warning_flags)
    endif()
endif()
