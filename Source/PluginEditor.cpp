#include "PluginEditor.h"
#include "Base64.h"

#include <BinaryData.h>

#include <cstring>

namespace
{
using Web = juce::WebBrowserComponent;

constexpr juce::int64 maxPickedFileBytes = 300ll * 1024 * 1024;
constexpr size_t maxLayerBytes = 96u * 1024u * 1024u;       // audio sent by the page, as 16-bit samples
constexpr size_t maxExportBytes = 64u * 1024u * 1024u;

juce::var resultObject (bool ok, const juce::String& error = {})
{
    auto* o = new juce::DynamicObject();
    o->setProperty ("ok", ok);
    if (error.isNotEmpty()) o->setProperty ("error", error);
    return juce::var (o);
}

bool decode (const juce::String& text, size_t limit, std::vector<uint8_t>& bytes)
{
    const auto len = text.getNumBytesAsUTF8();
    if (len / 4 * 3 > limit + 8) return false;
    return lowdown::decodeBase64 (text.toRawUTF8(), len, bytes) && bytes.size() <= limit;
}
} // namespace

//==============================================================================
/** Files the user picked, waiting for the page to fetch them (one fetch each). */
struct LowdownEditor::FileStore
{
    using Data = std::shared_ptr<const std::vector<std::byte>>;

    juce::String add (std::vector<std::byte>&& bytes)
    {
        const juce::ScopedLock sl (lock);
        const auto token = juce::String::toHexString (juce::Random::getSystemRandom().nextInt64())
                         + juce::String::toHexString (++counter);
        items.emplace_back (token, std::make_shared<const std::vector<std::byte>> (std::move (bytes)));
        while (items.size() > 2) items.erase (items.begin());
        return token;
    }

    Data find (const juce::String& token) const
    {
        const juce::ScopedLock sl (lock);
        for (auto& i : items)
            if (i.first == token) return i.second;
        return {};
    }

    mutable juce::CriticalSection lock;
    std::vector<std::pair<juce::String, Data>> items;
    juce::int64 counter = 0;
};

//==============================================================================
/** The web view. It can only show the page that is built into the plugin. */
class LowdownEditor::Page final : public juce::WebBrowserComponent
{
public:
    Page (const Options& o, LowdownEditor& e) : WebBrowserComponent (o), owner (e) {}

    bool pageAboutToLoad (const juce::String& url) override
    {
        return url == "about:blank" || url.startsWith (getResourceProviderRoot());
    }

    void pageFinishedLoading (const juce::String& url) override
    {
        if (url.startsWith (getResourceProviderRoot())) owner.pageLoaded = true;
    }

    void newWindowAttemptingToLoad (const juce::String&) override {}
    void windowCloseRequest() override {}

private:
    LowdownEditor& owner;
};

//==============================================================================
LowdownEditor::LowdownEditor (LowdownProcessor& p, const juce::String& extraUserScript)
    : AudioProcessorEditor (&p),
      proc (p),
      files (std::make_unique<FileStore>()),
      lastFolder (juce::File::getSpecialLocation (juce::File::userMusicDirectory))
{
    bar.setMessageHandler ([this] (const juce::String& text) { sendToast (text); });

    web = std::make_unique<Page> (makeOptions (extraUserScript), *this);
    addAndMakeVisible (*web);
    addAndMakeVisible (bar);

    setResizable (true, true);
    setResizeLimits (820, 560, 2600, 1800);
    setSize (defaultWidth, defaultHeight);

    web->goToURL (Web::getResourceProviderRoot());
    startTimerHz (30);
}

LowdownEditor::~LowdownEditor()
{
    stopTimer();
    proc.player.setPlaying (false);   // closing the window ends the trial playback
    proc.player.collectGarbage();
}

juce::WebBrowserComponent& LowdownEditor::getWebView() noexcept
{
    return *web;
}

void LowdownEditor::paint (juce::Graphics& g)
{
    g.fillAll (bar.getPalette().bg);
}

void LowdownEditor::resized()
{
    auto r = getLocalBounds();
    bar.setBounds (r.removeFromBottom (ExportBar::preferredHeight));
    if (web != nullptr) web->setBounds (r);
}

//==============================================================================
Web::Options LowdownEditor::makeOptions (const juce::String& extraUserScript)
{
    auto o = Web::Options{}
        .withNativeIntegrationEnabled()
        .withKeepPageLoadedWhenBrowserIsHidden()
        .withInitialisationData ("ldPlugin", true)
        .withResourceProvider ([this] (const juce::String& path) { return provideResource (path); });

    if (const auto saved = proc.getUiState(); saved.isNotEmpty())
        o = o.withInitialisationData ("ldState", saved);

    if (extraUserScript.isNotEmpty())
        o = o.withUserScript (extraUserScript);

    const auto simple = [this] (juce::var (LowdownEditor::*fn) (Args))
    {
        return [this, fn] (Args a, Web::NativeFunctionCompletion done) { done ((this->*fn) (a)); };
    };

    o = o.withNativeFunction ("ldSetLayer",    simple (&LowdownEditor::fnSetLayer))
         .withNativeFunction ("ldSetMix",      simple (&LowdownEditor::fnSetMix))
         .withNativeFunction ("ldPlay",        simple (&LowdownEditor::fnPlay))
         .withNativeFunction ("ldAudition",    simple (&LowdownEditor::fnAudition))
         .withNativeFunction ("ldSetExport",   simple (&LowdownEditor::fnSetExport))
         .withNativeFunction ("ldSetPalette",  simple (&LowdownEditor::fnSetPalette))
         .withNativeFunction ("ldSetState",    simple (&LowdownEditor::fnSetState))
         .withNativeFunction ("ldExportDirty", [this] (Args, Web::NativeFunctionCompletion done) { bar.markDirty(); done (true); })
         .withNativeFunction ("ldClearExport", [this] (Args, Web::NativeFunctionCompletion done) { bar.clearAll(); done (true); })
         .withNativeFunction ("ldPickFile",    [this] (Args a, Web::NativeFunctionCompletion done)
                                               { pickFile (a.size() > 0 ? a[0].toString() : juce::String(), std::move (done)); });
    return o;
}

std::optional<Web::Resource> LowdownEditor::provideResource (const juce::String& rawPath)
{
    const auto path = rawPath.upToFirstOccurrenceOf ("?", false, false).upToFirstOccurrenceOf ("#", false, false);

    if (path.isEmpty() || path == "/" || path == "/index.html")
    {
        Web::Resource r;
        r.mimeType = "text/html; charset=utf-8";   // without the charset, some web views read the page as Latin-1
        r.data.resize ((size_t) BinaryData::lowdownplugin_htmlSize);
        std::memcpy (r.data.data(), BinaryData::lowdownplugin_html, (size_t) BinaryData::lowdownplugin_htmlSize);
        return r;
    }

    if (path.startsWith ("/file/"))
    {
        if (const auto data = files->find (path.fromFirstOccurrenceOf ("/file/", false, false)))
        {
            Web::Resource r;
            r.mimeType = "application/octet-stream";
            r.data = *data;
            return r;
        }
    }
    return std::nullopt;
}

//==============================================================================
juce::var LowdownEditor::fnSetLayer (Args a)
{
    if (a.size() < 4) return false;
    const auto kind = a[0].toString();
    const double sr = (double) a[1], loopSec = (double) a[2];
    const int slot = kind == "808" ? lowdown::PreviewPlayer::pattern808
                   : kind == "src" ? lowdown::PreviewPlayer::sourceSample : -1;
    if (slot < 0 || ! (sr >= 8000.0 && sr <= 384000.0) || ! (loopSec > 0.0 && loopSec <= 3600.0)) return false;

    const auto text = a[3].toString();
    if (text.isEmpty()) { proc.player.setLayer (slot, nullptr); return true; }

    std::vector<uint8_t> bytes;
    if (! decode (text, maxLayerBytes, bytes)) return false;

    auto layer = std::make_unique<lowdown::Layer>();
    lowdown::pcm16ToFloat (bytes, layer->data);
    layer->sampleRate = sr;
    layer->loopSec = loopSec;
    proc.player.setLayer (slot, std::move (layer));
    return true;
}

juce::var LowdownEditor::fnSetMix (Args a)
{
    if (a.size() < 2) return false;
    proc.player.setGains ((float) (double) a[0], (float) (double) a[1]);
    return true;
}

juce::var LowdownEditor::fnPlay (Args a)
{
    const bool on = a.size() > 0 && (bool) a[0];
    proc.player.setPlaying (on);
    if (on) { stalledTicks = 0; warnedAboutHost = false; lastRenderCount = proc.player.getRenderCount(); }
    return true;
}

juce::var LowdownEditor::fnAudition (Args a)
{
    if (a.size() < 3) return false;
    const auto id = a[0].toString();
    const double sr = (double) a[1];
    const auto text = a[2].toString();
    if (! (sr >= 8000.0 && sr <= 384000.0)) return false;

    if (text.isNotEmpty())
    {
        std::vector<uint8_t> bytes;
        if (! decode (text, 8u * 1024u * 1024u, bytes)) return false;
        if (auditionCache.size() > 120) auditionCache.clear();
        lowdown::pcm16ToFloat (bytes, auditionCache[id]);
    }

    const auto it = auditionCache.find (id);
    if (it == auditionCache.end()) return false;   // the page then sends the audio itself

    auto layer = std::make_unique<lowdown::Layer>();
    layer->data = it->second;
    layer->sampleRate = sr;
    layer->loopSec = (double) layer->data.size() / sr;
    proc.player.audition (std::move (layer));
    return true;
}

juce::var LowdownEditor::fnSetExport (Args a)
{
    if (a.size() < 4) return false;
    // name and label arrive percent-encoded (see plugin.js), so accents and symbols survive any web view
    const auto kind = a[0].toString(), text = a[3].toString();
    const auto name = juce::URL::removeEscapeChars (a[1].toString()), label = juce::URL::removeEscapeChars (a[2].toString());
    if (kind != "mid" && kind != "wav") return false;

    juce::MemoryBlock block;
    if (text.isNotEmpty())
    {
        std::vector<uint8_t> bytes;
        if (! decode (text, maxExportBytes, bytes)) return false;
        block.append (bytes.data(), bytes.size());
    }
    bar.setExport (kind, name, label, std::move (block));
    return true;
}

juce::var LowdownEditor::fnSetPalette (Args a)
{
    Palette p;
    if (a.size() < 1 || ! Palette::fromVar (a[0], p)) return false;
    bar.setPalette (p);
    repaint();
    return true;
}

juce::var LowdownEditor::fnSetState (Args a)
{
    if (a.size() < 1) return false;
    proc.setUiState (a[0].toString());
    return true;
}

//==============================================================================
void LowdownEditor::pickFile (const juce::String& kind, Web::NativeFunctionCompletion done)
{
    if (pickActive) { done (resultObject (false)); return; }
    pickActive = true;

    const bool is808 = kind == "808";
    const juce::String audio = "*.wav;*.aif;*.aiff;*.flac;*.mp3;*.ogg;*.m4a";
    chooser = std::make_unique<juce::FileChooser> (is808 ? "Choose an 808 or bass sound" : "Choose a melody sample or a MIDI file",
                                                   lastFolder, is808 ? audio : audio + ";*.mid;*.midi");

    chooser->launchAsync (juce::FileBrowserComponent::openMode | juce::FileBrowserComponent::canSelectFiles,
                          [safe = juce::Component::SafePointer<LowdownEditor> (this), done = std::move (done)] (const juce::FileChooser& fc) mutable
                          {
                              if (safe == nullptr) return;   // the window was closed while the dialog was open
                              safe->pickActive = false;
                              const auto f = fc.getResult();
                              if (f == juce::File()) { done (resultObject (false)); return; }
                              safe->lastFolder = f.getParentDirectory();
                              done (safe->registerPickedFile (f));
                          });
}

juce::var LowdownEditor::registerPickedFile (const juce::File& f)
{
    if (! f.existsAsFile()) return resultObject (false, "That file could not be found.");
    if (f.getSize() > maxPickedFileBytes) return resultObject (false, "That file is too big (300 MB is the limit).");

    std::vector<std::byte> bytes ((size_t) f.getSize());
    {
        juce::FileInputStream in (f);
        if (! in.openedOk()) return resultObject (false, "That file could not be opened.");
        if (! bytes.empty() && in.read (bytes.data(), (int) bytes.size()) != (int) bytes.size())
            return resultObject (false, "That file could not be read.");
    }

    auto* o = new juce::DynamicObject();
    o->setProperty ("ok", true);
    o->setProperty ("name", f.getFileName());
    o->setProperty ("size", (juce::int64) bytes.size());
    o->setProperty ("token", files->add (std::move (bytes)));
    return juce::var (o);
}

//==============================================================================
void LowdownEditor::sendToast (const juce::String& text)
{
    if (! pageLoaded || web == nullptr) return;
    auto* o = new juce::DynamicObject();
    o->setProperty ("t", "toast");
    o->setProperty ("text", text);
    web->emitEventIfBrowserIsVisible ("ld", juce::var (o));
}

void LowdownEditor::timerCallback()
{
    proc.player.collectGarbage();
    if (! pageLoaded || web == nullptr) return;

    const bool playing = proc.player.isPlaying();
    const float rms = proc.player.getRms();

    if (playing)
    {
        const auto count = proc.player.getRenderCount();
        stalledTicks = count == lastRenderCount ? stalledTicks + 1 : 0;
        lastRenderCount = count;

        if (stalledTicks >= 24 && ! warnedAboutHost)   // about 0.8 s without a single audio callback
        {
            warnedAboutHost = true;
            sendToast ("The host is not asking this plugin for sound. In FL Studio, open the plugin's wrapper settings and turn off Smart disable, then press PLAY again.");
        }
    }
    else
    {
        stalledTicks = 0;
        lastRenderCount = proc.player.getRenderCount();
    }

    if (! playing && ! wasPlaying && rms < 1.0e-4f) return;   // nothing to report
    wasPlaying = playing || rms >= 1.0e-4f;

    auto* o = new juce::DynamicObject();
    o->setProperty ("t", "tick");
    o->setProperty ("pos", proc.player.getPositionSec());
    o->setProperty ("rms", (double) rms);
    o->setProperty ("playing", playing);
    web->emitEventIfBrowserIsVisible ("ld", juce::var (o));
}
