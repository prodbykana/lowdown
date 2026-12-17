#include "ExportBar.h"

namespace
{
bool parseHex (const juce::var& v, juce::Colour& out)
{
    auto s = v.toString().trim();
    if (s.startsWithChar ('#')) s = s.substring (1);
    if (s.length() != 6 || ! s.containsOnly ("0123456789abcdefABCDEF")) return false;
    out = juce::Colour (0xff000000u | (juce::uint32) s.getHexValue32());
    return true;
}

juce::Font uiFont (float height, bool bold = false)
{
    return juce::Font (juce::FontOptions (height, bold ? juce::Font::bold : juce::Font::plain));
}
} // namespace

//==============================================================================
Palette Palette::defaults()
{
    Palette p;
    p.bg     = juce::Colour (0xff06121b);
    p.panel  = juce::Colour (0xff0d202e);
    p.line   = juce::Colour (0xff1c3a4d);
    p.ink    = juce::Colour (0xffdbe9f2);
    p.dim    = juce::Colour (0xff8aa8ba);
    p.acc    = juce::Colour (0xffff7a30);
    p.accInk = juce::Colour (0xff1c0a02);
    return p;
}

bool Palette::fromVar (const juce::var& o, Palette& r)
{
    if (! o.isObject()) return false;
    Palette p;
    if (! parseHex (o.getProperty ("bg", {}), p.bg) || ! parseHex (o.getProperty ("panel", {}), p.panel)
        || ! parseHex (o.getProperty ("line", {}), p.line) || ! parseHex (o.getProperty ("ink", {}), p.ink)
        || ! parseHex (o.getProperty ("dim", {}), p.dim) || ! parseHex (o.getProperty ("acc", {}), p.acc)
        || ! parseHex (o.getProperty ("accink", {}), p.accInk))
        return false;
    r = p;
    return true;
}

juce::File lowdownExportFolder()
{
    const auto custom = juce::SystemStats::getEnvironmentVariable ("LOWDOWN_EXPORT_DIR", {});
    if (custom.isNotEmpty()) return juce::File (custom);
    return juce::File::getSpecialLocation (juce::File::userMusicDirectory).getChildFile ("Lowdown");
}

//==============================================================================
DragTile::DragTile (juce::String t, juce::String ext) : title (std::move (t)), extension (std::move (ext))
{
    setRepaintsOnMouseActivity (false);
}

void DragTile::setPalette (const Palette* p) { palette = p; repaint(); }

void DragTile::changed()
{
    setMouseCursor (state == State::ready ? juce::MouseCursor::DraggingHandCursor : juce::MouseCursor::NormalCursor);
    repaint();
}

void DragTile::setEmpty()
{
    state = State::empty; fileName.clear(); label.clear(); data.reset(); writtenFile = juce::File();
    changed();
}

void DragTile::setWorking()
{
    if (state == State::working) return;
    state = State::working; label = "updating...";
    changed();
}

void DragTile::setUnavailable (const juce::String& why)
{
    state = State::unavailable; fileName.clear(); label = why; data.reset(); writtenFile = juce::File();
    changed();
}

void DragTile::setReady (const juce::String& name, const juce::String& lab, juce::MemoryBlock&& bytes)
{
    state = State::ready; fileName = name; label = lab; data = std::move (bytes); writtenFile = juce::File();
    changed();
}

juce::File DragTile::ensureFile()
{
    if (state != State::ready) return {};
    if (writtenFile != juce::File() && writtenFile.existsAsFile() && writtenFile.getSize() == (juce::int64) data.getSize())
        return writtenFile;

    const auto dir = lowdownExportFolder();
    if (! dir.createDirectory().wasOk()) return {};

    auto legal = juce::File::createLegalFileName (fileName).trim();
    if (legal.isEmpty()) legal = "Lowdown" + extension;
    const auto probe = juce::File (legal);
    const auto stem = probe.getFileNameWithoutExtension();
    const auto ext = probe.getFileExtension().isEmpty() ? extension : probe.getFileExtension();

    for (int i = 1; i < 1000; ++i)
    {
        const auto f = dir.getChildFile (stem + (i > 1 ? " " + juce::String (i) : juce::String()) + ext);

        if (! f.exists())
        {
            if (! f.replaceWithData (data.getData(), data.getSize())) return {};
            return writtenFile = f;
        }

        juce::MemoryBlock existing;
        if (f.getSize() == (juce::int64) data.getSize() && f.loadFileAsData (existing) && existing == data)
            return writtenFile = f;   // the same file is already there
    }
    return {};
}

void DragTile::mouseEnter (const juce::MouseEvent&) { hover = true;  repaint(); }
void DragTile::mouseExit (const juce::MouseEvent&)  { hover = false; repaint(); }

void DragTile::mouseDown (const juce::MouseEvent&)
{
    dragStarted = false;
}

void DragTile::mouseDrag (const juce::MouseEvent& e)
{
    if (dragStarted || state != State::ready || e.getDistanceFromDragStart() < 6) return;
    dragStarted = true;

    const auto f = ensureFile();
    if (f == juce::File())
    {
        if (onMessage) onMessage ("Could not write the file to " + lowdownExportFolder().getFullPathName());
        return;
    }
    juce::DragAndDropContainer::performExternalDragDropOfFiles (juce::StringArray (f.getFullPathName()), false, this);
}

void DragTile::mouseUp (const juce::MouseEvent& e)
{
    const bool wasDrag = dragStarted;
    dragStarted = false;
    if (wasDrag || e.getDistanceFromDragStart() >= 6) return;

    if (state == State::working) { if (onMessage) onMessage ("Still updating. Try again in a second."); return; }
    if (state == State::unavailable) { if (onMessage) onMessage (label); return; }
    if (state != State::ready) { if (onMessage) onMessage ("Load a sample first."); return; }

    const auto f = ensureFile();
    if (f == juce::File()) { if (onMessage) onMessage ("Could not write the file to " + lowdownExportFolder().getFullPathName()); return; }
    f.revealToUser();
    if (onMessage) onMessage ("Saved " + f.getFileName() + " in Music/Lowdown. Drag the tile to put it straight into a project.");
}

void DragTile::paint (juce::Graphics& g)
{
    const auto& p = palette != nullptr ? *palette : Palette::defaults();
    const auto b = getLocalBounds().toFloat().reduced (0.5f);
    const bool ready = state == State::ready;

    g.setColour (p.panel);
    g.fillRoundedRectangle (b, 8.0f);
    g.setColour (ready && hover ? p.acc : p.line);
    g.drawRoundedRectangle (b, 8.0f, ready && hover ? 1.6f : 1.0f);

    // grip
    const auto gripColour = ready ? p.acc : p.line;
    g.setColour (gripColour);
    const float gx = b.getX() + 14.0f, gy = b.getCentreY() - 7.0f;
    for (int r = 0; r < 3; ++r)
        for (int c = 0; c < 2; ++c)
            g.fillEllipse (gx + (float) c * 6.0f, gy + (float) r * 6.0f, 3.0f, 3.0f);

    auto area = getLocalBounds().reduced (12, 0);
    area.removeFromLeft (28);
    auto badge = area.removeFromRight (40).withSizeKeepingCentre (38, 20);
    area.removeFromRight (8);

    g.setColour (p.line);
    g.drawRoundedRectangle (badge.toFloat(), 5.0f, 1.0f);
    g.setColour (p.dim);
    g.setFont (uiFont (10.5f));
    g.drawText (extension, badge, juce::Justification::centred, false);

    auto top = area.removeFromTop (area.getHeight() / 2 + 2).withTrimmedTop (9);
    g.setColour (ready ? p.ink : p.dim);
    g.setFont (uiFont (13.0f, true));
    g.drawText (title, top, juce::Justification::bottomLeft, false);

    g.setColour (state == State::unavailable ? p.acc : p.dim);
    g.setFont (uiFont (11.5f));
    juce::String sub = state == State::empty ? juce::String ("no notes yet") : label;
    g.drawText (sub, area.withTrimmedBottom (9), juce::Justification::topLeft, true);
}

//==============================================================================
ExportBar::ExportBar()
{
    midi.setPalette (&palette);
    wav.setPalette (&palette);
    addAndMakeVisible (midi);
    addAndMakeVisible (wav);
}

void ExportBar::setMessageHandler (std::function<void (const juce::String&)> handler)
{
    midi.onMessage = handler;
    wav.onMessage = std::move (handler);
}

void ExportBar::setPalette (const Palette& p)
{
    palette = p;
    repaint();
    midi.repaint();
    wav.repaint();
}

void ExportBar::setExport (const juce::String& kind, const juce::String& fileName, const juce::String& label, juce::MemoryBlock&& bytes)
{
    auto& tile = kind == "wav" ? wav : midi;
    if (fileName.isEmpty() || bytes.getSize() == 0) tile.setUnavailable (label.isNotEmpty() ? label : juce::String ("not available"));
    else tile.setReady (fileName, label, std::move (bytes));
}

void ExportBar::markDirty()
{
    midi.setWorking();
    wav.setWorking();
}

void ExportBar::clearAll()
{
    midi.setEmpty();
    wav.setEmpty();
}

void ExportBar::paint (juce::Graphics& g)
{
    g.fillAll (palette.bg);
    g.setColour (palette.line);
    g.fillRect (0, 0, getWidth(), 1);

    if (getWidth() >= 700)
    {
        auto r = getLocalBounds().reduced (16, 0);
        r = r.removeFromLeft (r.getWidth() - 2 * 240 - 24);
        g.setColour (palette.dim);
        g.setFont (uiFont (10.5f, true));
        g.drawText ("DRAG INTO FL STUDIO", r.removeFromTop (r.getHeight() / 2 + 2).withTrimmedTop (14), juce::Justification::bottomLeft, false);
        g.setFont (uiFont (11.5f));
        g.drawText ("Drop the tile on the playlist or a channel. Click it to show the file.", r.withTrimmedBottom (14), juce::Justification::topLeft, true);
    }
}

void ExportBar::resized()
{
    auto r = getLocalBounds().reduced (16, 10);
    const int w = juce::jlimit (150, 240, (r.getWidth() - 12) / 2);
    wav.setBounds (r.removeFromRight (w));
    r.removeFromRight (12);
    midi.setBounds (r.removeFromRight (w));
}
