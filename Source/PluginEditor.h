#pragma once

#include <juce_audio_processors/juce_audio_processors.h>
#include <juce_gui_extra/juce_gui_extra.h>

#include "ExportBar.h"
#include "PluginProcessor.h"

#include <map>
#include <memory>
#include <optional>
#include <vector>

/**
    The plugin window: the Lowdown page in a web view, with a native strip along the bottom for the two
    files you drag into the host.

    The page talks to this class through a handful of native functions (all named ld...), see makeOptions().
*/
class LowdownEditor final : public juce::AudioProcessorEditor,
                            private juce::Timer
{
public:
    /** extraUserScript runs in the page before anything else (the tests use it to reach inside the page). */
    explicit LowdownEditor (LowdownProcessor&, const juce::String& extraUserScript = {});
    ~LowdownEditor() override;

    void paint (juce::Graphics&) override;
    void resized() override;

    /** Sends a message to the page's toast. */
    void sendToast (const juce::String& text);

    /** Reads a file the user chose and makes it available to the page. Returns what the page's ldPickFile call receives:
        {ok, name, token, size} or {ok: false, error}. */
    juce::var registerPickedFile (const juce::File& file);

    juce::WebBrowserComponent& getWebView() noexcept;
    ExportBar& getExportBar() noexcept               { return bar; }
    bool isPageLoaded() const noexcept               { return pageLoaded; }

    static constexpr int defaultWidth = 1120, defaultHeight = 760;

private:
    class Page;
    struct FileStore;
    using Args = const juce::Array<juce::var>&;

    juce::WebBrowserComponent::Options makeOptions (const juce::String& extraUserScript);
    std::optional<juce::WebBrowserComponent::Resource> provideResource (const juce::String& path);
    void timerCallback() override;
    void pickFile (const juce::String& kind, juce::WebBrowserComponent::NativeFunctionCompletion done);

    juce::var fnSetLayer (Args);
    juce::var fnSetMix (Args);
    juce::var fnPlay (Args);
    juce::var fnAudition (Args);
    juce::var fnSetExport (Args);
    juce::var fnSetPalette (Args);
    juce::var fnSetState (Args);

    LowdownProcessor& proc;
    ExportBar bar;
    std::unique_ptr<FileStore> files;
    std::map<juce::String, std::vector<float>> auditionCache;
    std::unique_ptr<juce::FileChooser> chooser;
    juce::File lastFolder;
    bool pickActive = false, pageLoaded = false;

    // watches that the host is really running the plugin while the page says PLAY
    juce::uint64 lastRenderCount = 0;
    int stalledTicks = 0;
    bool warnedAboutHost = false, wasPlaying = false;

    std::unique_ptr<Page> web;   // declared last: it is destroyed first, so no callback can reach a destroyed member

    JUCE_DECLARE_NON_COPYABLE_WITH_LEAK_DETECTOR (LowdownEditor)
};
