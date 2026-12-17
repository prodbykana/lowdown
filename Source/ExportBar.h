#pragma once

#include <juce_gui_basics/juce_gui_basics.h>

#include <functional>

/** The colours of the page, pushed to the native bar so that both always match. */
struct Palette
{
    juce::Colour bg, panel, line, ink, dim, acc, accInk;

    /** The dark theme of the page (used until the page sends its own colours). */
    static Palette defaults();

    /** Reads {bg, panel, line, ink, dim, acc, accink} as "#rrggbb" strings. Returns false if one is missing or malformed. */
    static bool fromVar (const juce::var& object, Palette& result);
};

/** Where dragged files are written: Music/Lowdown (or the folder in the LOWDOWN_EXPORT_DIR variable). */
juce::File lowdownExportFolder();

/**
    One file the user can take out of the plugin: a tile that is dragged into FL Studio's playlist or channel
    rack (or clicked to show the file in Finder).

    A web view inside a plugin window cannot start a drag to the host, so the drag tiles are native
    components. The page renders the file; it is written to disk only when it is picked up.
*/
class DragTile final : public juce::Component
{
public:
    enum class State { empty, working, ready, unavailable };

    DragTile (juce::String title, juce::String extension);

    void setPalette (const Palette* palette);
    void setEmpty();
    void setWorking();
    void setUnavailable (const juce::String& why);
    void setReady (const juce::String& fileName, const juce::String& label, juce::MemoryBlock&& bytes);

    State getState() const noexcept                   { return state; }
    const juce::String& getFileName() const noexcept  { return fileName; }
    const juce::String& getLabel() const noexcept     { return label; }

    /** Writes the file if it is not there yet and returns it (an existing file with the same name and other
        content is never overwritten, because a project may already use it). */
    juce::File ensureFile();

    std::function<void (const juce::String&)> onMessage;

    void paint (juce::Graphics&) override;
    void mouseDown (const juce::MouseEvent&) override;
    void mouseDrag (const juce::MouseEvent&) override;
    void mouseUp (const juce::MouseEvent&) override;
    void mouseEnter (const juce::MouseEvent&) override;
    void mouseExit (const juce::MouseEvent&) override;

private:
    void changed();

    juce::String title, extension, fileName, label;
    juce::MemoryBlock data;
    juce::File writtenFile;
    State state = State::empty;
    const Palette* palette = nullptr;
    bool hover = false, dragStarted = false;

    JUCE_DECLARE_NON_COPYABLE_WITH_LEAK_DETECTOR (DragTile)
};

/** The strip along the bottom of the plugin window with the two drag tiles. */
class ExportBar final : public juce::Component
{
public:
    ExportBar();

    void setPalette (const Palette& newPalette);
    const Palette& getPalette() const noexcept { return palette; }

    /** kind is "mid" or "wav". An empty file name with a label means "not available, and here is why". */
    void setExport (const juce::String& kind, const juce::String& fileName, const juce::String& label, juce::MemoryBlock&& bytes);
    void markDirty();
    void clearAll();

    void setMessageHandler (std::function<void (const juce::String&)> handler);

    DragTile& getMidiTile() noexcept { return midi; }
    DragTile& getWavTile() noexcept  { return wav; }

    void paint (juce::Graphics&) override;
    void resized() override;

    static constexpr int preferredHeight = 68;

private:
    Palette palette = Palette::defaults();
    DragTile midi { "MIDI", ".mid" }, wav { "808 AUDIO", ".wav" };

    JUCE_DECLARE_NON_COPYABLE_WITH_LEAK_DETECTOR (ExportBar)
};
