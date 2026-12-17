// Opens the real plugin window (processor + editor) in an ordinary application and drives it with a script, while a
// second thread plays the part of the host's audio callback. Output: one PASS/FAIL line per check.
//
// Run it under a virtual display:  xvfb-run -s "-screen 0 1280x900x24" LowdownHarness
#include <juce_audio_utils/juce_audio_utils.h>
#include <juce_gui_extra/juce_gui_extra.h>

#include "PluginEditor.h"
#include "PluginProcessor.h"

#include <atomic>
#include <chrono>
#include <cmath>
#include <functional>
#include <map>
#include <memory>
#include <mutex>
#include <thread>

using namespace juce;

namespace
{
//==============================================================================
/** The host: calls processBlock on its own thread at real-time pace and keeps simple statistics. */
class HostSim
{
public:
    explicit HostSim (LowdownProcessor& p) : proc (p) {}
    ~HostSim() { stop(); }

    void start()
    {
        running = true;
        thread = std::thread ([this] { run(); });
    }

    void stop()
    {
        running = false;
        if (thread.joinable()) thread.join();
    }

    void resetPeak() { peak.store (0.f); }
    float getPeak() const { return peak.load(); }
    uint64_t getBlocks() const { return blocks.load(); }

    void startCapture (int samples)
    {
        const std::lock_guard<std::mutex> lock (captureLock);
        captured.clear();
        captureTarget = samples;
    }

    bool captureDone() const
    {
        const std::lock_guard<std::mutex> lock (captureLock);
        return captureTarget > 0 && (int) captured.size() >= captureTarget;
    }

    std::vector<float> takeCapture()
    {
        const std::lock_guard<std::mutex> lock (captureLock);
        captureTarget = 0;
        return std::move (captured);
    }

    static constexpr double sampleRate = 48000.0;
    static constexpr int blockSize = 512;

private:
    void run()
    {
        proc.setPlayConfigDetails (0, 2, sampleRate, blockSize);
        proc.prepareToPlay (sampleRate, blockSize);
        AudioBuffer<float> buffer (2, blockSize);
        MidiBuffer midi;
        auto next = std::chrono::steady_clock::now();

        while (running)
        {
            buffer.clear();
            midi.clear();
            proc.processBlock (buffer, midi);

            const float pk = jmax (buffer.getMagnitude (0, 0, blockSize), buffer.getMagnitude (1, 0, blockSize));
            float old = peak.load();
            while (pk > old && ! peak.compare_exchange_weak (old, pk)) {}
            ++blocks;

            {
                const std::lock_guard<std::mutex> lock (captureLock);
                if (captureTarget > 0 && (int) captured.size() < captureTarget)
                    captured.insert (captured.end(), buffer.getReadPointer (0), buffer.getReadPointer (0) + blockSize);
            }

            next += std::chrono::microseconds ((long long) (1.0e6 * blockSize / sampleRate));
            std::this_thread::sleep_until (next);
        }
    }

    LowdownProcessor& proc;
    std::thread thread;
    std::atomic<bool> running { false };
    std::atomic<float> peak { 0.f };
    std::atomic<uint64_t> blocks { 0 };
    mutable std::mutex captureLock;
    std::vector<float> captured;
    int captureTarget = 0;
};

//==============================================================================
struct Verdict
{
    enum Kind { again, pass, fail } kind = again;
    String detail;

    static Verdict Again (const String& d = {}) { return { again, d }; }
    static Verdict Pass (const String& d = {})  { return { pass, d }; }
    static Verdict Fail (const String& d)       { return { fail, d }; }
    static Verdict Check (bool ok, const String& d) { return { ok ? pass : fail, d }; }
};

File makeMelodyWav (const File& file, double bpm)
{
    // a short minor-key arpeggio with a piano-like decay, mono, 16-bit, 44.1 kHz
    const double sr = 44100.0, beat = 60.0 / bpm;
    const int pitches[] = { 60, 63, 67, 70, 60, 63, 67, 72, 58, 62, 65, 70, 58, 62, 65, 68 };
    const int bars = 4, notesPerBar = 8;
    const int total = (int) (sr * beat * 4.0 * bars);
    std::vector<float> data ((size_t) total, 0.f);
    for (int n = 0; n < bars * notesPerBar; ++n)
    {
        const double f = 440.0 * std::pow (2.0, (pitches[n % 16] - 69) / 12.0);
        const int start = (int) (sr * beat * 0.5 * n);
        for (int i = 0; i < (int) (sr * beat * 1.2) && start + i < total; ++i)
        {
            const double t = (double) i / sr, env = std::exp (-3.2 * t) * jmin (1.0, t * 400.0);
            data[(size_t) (start + i)] += (float) (0.22 * env * (std::sin (2 * MathConstants<double>::pi * f * t)
                                                               + 0.35 * std::sin (4 * MathConstants<double>::pi * f * t)
                                                               + 0.12 * std::sin (6 * MathConstants<double>::pi * f * t)));
        }
    }

    MemoryOutputStream out;
    const auto w32 = [&] (uint32 v) { out.writeInt (v < 0xffffffffu ? (int) v : -1); };
    out.write ("RIFF", 4); w32 ((uint32) (36 + total * 2)); out.write ("WAVEfmt ", 8);
    w32 (16); out.writeShort (1); out.writeShort (1); w32 (44100); w32 (44100 * 2); out.writeShort (2); out.writeShort (16);
    out.write ("data", 4); w32 ((uint32) (total * 2));
    for (float v : data) out.writeShort ((short) jlimit (-32767, 32767, (int) (v * 32767.f)));
    file.replaceWithData (out.getData(), out.getDataSize());
    return file;
}

File makeMidi (const File& file)
{
    MidiMessageSequence seq;
    seq.addEvent (MidiMessage::tempoMetaEvent (500000));   // 120 bpm
    const int pitches[] = { 60, 63, 67, 72, 58, 62, 65, 70, 56, 60, 63, 68, 55, 59, 62, 67 };
    for (int i = 0; i < 16; ++i)
    {
        seq.addEvent (MidiMessage::noteOn (1, pitches[i], (uint8) 100), 480.0 * i);
        seq.addEvent (MidiMessage::noteOff (1, pitches[i]), 480.0 * i + 440.0);
    }
    seq.updateMatchedPairs();
    MidiFile mf;
    mf.setTicksPerQuarterNote (480);
    mf.addTrack (seq);
    FileOutputStream stream (file);
    stream.setPosition (0);
    stream.truncate();
    mf.writeTo (stream);
    return file;
}

double lowFraction (const std::vector<float>& x, double sr, double cutoff)
{
    const double a = 1.0 - std::exp (-2.0 * MathConstants<double>::pi * cutoff / sr);
    double y = 0, all = 0, low = 0;
    for (float v : x) { y += a * ((double) v - y); all += (double) v * v; low += y * y; }
    return all > 0 ? low / all : 0;
}

double rmsOf (const std::vector<float>& x)
{
    double s = 0;
    for (float v : x) s += (double) v * v;
    return x.empty() ? 0 : std::sqrt (s / (double) x.size());
}

//==============================================================================
class Window final : public DocumentWindow
{
public:
    Window (Component* content) : DocumentWindow ("Lowdown harness", Colours::black, 0, true)
    {
        setUsingNativeTitleBar (false);
        setTitleBarHeight (0);
        setResizable (false, false);
        setContentNonOwned (content, true);
        setTopLeftPosition (0, 0);
        setVisible (true);
    }
    void closeButtonPressed() override { JUCEApplication::getInstance()->systemRequestedQuit(); }
};

//==============================================================================
class Harness final : public JUCEApplication, private Timer
{
public:
    const String getApplicationName() override    { return "LowdownHarness"; }
    const String getApplicationVersion() override { return "1.0"; }
    bool moreThanOneInstanceAllowed() override    { return true; }

    //------------------------------------------------------------------ set-up
    void initialise (const String&) override
    {
        outDir = File (SystemStats::getEnvironmentVariable ("LOWDOWN_HARNESS_OUT", "/tmp/lowdown-harness"));
        outDir.createDirectory();
        exportDir = lowdownExportFolder();
        exportDir.deleteRecursively();

        proc = std::make_unique<LowdownProcessor>();
        host = std::make_unique<HostSim> (*proc);
        host->start();
        openEditor();
        buildSteps();
        startTimer (50);
    }

    void shutdown() override
    {
        stopTimer();
        closeEditor();
        host.reset();
        proc.reset();
        const int left = lowdown::Layer::liveCount.load();
        std::printf ("%s  every audio buffer was freed (%d left)\n", left == 0 ? "PASS" : "FAIL", left);
        if (left != 0) ++failures;
        std::printf ("\n%d checks passed, %d failed\n", passes, failures);
        setApplicationReturnValue (failures == 0 ? 0 : 1);
    }

    void systemRequestedQuit() override { quit(); }

private:
    //------------------------------------------------------------------ plumbing
    static constexpr const char* hook = "window.__LD_DEBUG__ = {};";

    void openEditor()
    {
        editor = std::make_unique<LowdownEditor> (*proc, hook);
        window = std::make_unique<Window> (editor.get());
    }

    void closeEditor()
    {
        window.reset();
        editor.reset();
    }

    void record (const String& name, bool ok, const String& detail)
    {
        std::printf ("%s  %s%s%s\n", ok ? "PASS" : "FAIL", name.toRawUTF8(), detail.isNotEmpty() ? "  -  " : "", detail.toRawUTF8());
        std::fflush (stdout);
        ok ? ++passes : ++failures;
    }

    void evalAsync (const String& key, const String& js)
    {
        evalResults.erase (key);
        editor->getWebView().evaluateJavascript (js, [this, key] (WebBrowserComponent::EvaluationResult r)
        {
            if (auto* v = r.getResult()) evalResults[key] = v->toString();
            else if (auto* e = r.getError()) evalResults[key] = "<error: " + e->message + ">";
            else evalResults[key] = "<error>";
        });
    }

    struct Step
    {
        String name;
        std::function<Verdict()> poll;   // called every tick until it says pass or fail
        double timeoutSec = 20.0;
        bool critical = false;           // a failure ends the run
        bool started = false;
        double startedAt = 0;
        Verdict last;
    };

    /** Runs js in the page every 250 ms until judge says pass or fail. */
    void addJs (const String& name, const String& js, std::function<Verdict (const var&)> judge, double timeout = 20.0, bool critical = false)
    {
        struct State { bool pending = false; double at = 0; };
        auto st = std::make_shared<State>();
        addNative (name, [this, name, js, judge, st]() -> Verdict
        {
            const auto now = Time::getMillisecondCounterHiRes();
            if (! st->pending)
            {
                if (now - st->at < 250) return Verdict::Again();
                st->pending = true;
                evalAsync (name, js);
                return Verdict::Again();
            }
            const auto it = evalResults.find (name);
            if (it == evalResults.end()) return Verdict::Again ("no reply from the page yet");
            const auto text = it->second;
            evalResults.erase (it);
            st->pending = false;
            st->at = now;
            if (text.startsWith ("<error")) return Verdict::Again (text);
            auto verdict = judge (JSON::parse (text));
            if (verdict.kind == Verdict::again && verdict.detail.isEmpty()) verdict.detail = "page said: " + text;
            return verdict;
        }, timeout, critical);
    }

    void addNative (const String& name, std::function<Verdict()> poll, double timeout = 20.0, bool critical = false)
    {
        Step s;
        s.name = name;
        s.poll = std::move (poll);
        s.timeoutSec = timeout;
        s.critical = critical;
        steps.push_back (std::move (s));
    }

    void addAction (const String& name, std::function<Verdict()> action)
    {
        addNative (name, std::move (action), 5.0);
    }

    /** Pretends the user chose a file in the dialog (the native dialog cannot be driven here) and lets the page's own
        code fetch and open it. judge sees {state, name, notes, bpm, kind} once the page has finished. */
    void addPick (const String& name, std::function<var()> picked, const String& kind, const String& key,
                  std::function<Verdict (const var&)> judge, double timeout)
    {
        struct State { bool pending = false; double at = 0; };
        auto st = std::make_shared<State>();
        addNative (name, [this, picked, kind, key, judge, st]() -> Verdict
        {
            const auto now = Time::getMillisecondCounterHiRes();
            if (! st->pending)
            {
                if (now - st->at < 300) return Verdict::Again();
                st->pending = true;
                const String script = "(() => { const D = window.__LD_DEBUG__; if (!window.__pick_" + key + ") { window.__pick_" + key + " = 'running';"
                    "  const orig = D.JB.call; D.JB.call = (n, ...p) => n === 'ldPickFile' ? Promise.resolve(" + JSON::toString (picked(), true) + ") : orig.call(D.JB, n, ...p);"
                    "  D.pluginPick('" + kind + "').then(() => { D.JB.call = orig; window.__pick_" + key + " = 'done'; }); }"
                    "  return JSON.stringify({ state: window.__pick_" + key + ", name: document.getElementById('fname').textContent, notes: D.st.notes.length,"
                    "    bpm: D.st.derived ? D.st.derived.bpm : 0, kind: D.st.src ? D.st.src.kind : '' }); })()";
                evalAsync ("pick-" + key, script);
                return Verdict::Again();
            }
            const auto it = evalResults.find ("pick-" + key);
            if (it == evalResults.end()) return Verdict::Again();
            const auto text = it->second;
            evalResults.erase (it);
            st->pending = false;
            st->at = now;
            const auto v = JSON::parse (text);
            if (! v.isObject() || v["state"].toString() != "done") return Verdict::Again (text);
            return judge (v);
        }, timeout);
    }

    void timerCallback() override
    {
        if (current >= steps.size()) { finish(); return; }

        auto& s = steps[current];
        const auto now = Time::getMillisecondCounterHiRes();
        if (! s.started) { s.started = true; s.startedAt = now; }

        const auto v = s.poll();
        if (v.kind != Verdict::again) { record (s.name, v.kind == Verdict::pass, v.detail); advanceAfter (v.kind == Verdict::fail && s.critical); return; }
        s.last = v;
        if (now - s.startedAt > s.timeoutSec * 1000.0)
        {
            record (s.name, false, "timed out" + (v.detail.isNotEmpty() ? " (last: " + v.detail + ")" : String()));
            advanceAfter (s.critical);
        }
    }

    void advanceAfter (bool abort)
    {
        if (abort) { std::printf ("stopping: a required step failed\n"); current = steps.size(); }
        else ++current;
    }

    void finish()
    {
        stopTimer();
        quit();
    }

    void screenshot (const String& name)
    {
        const auto path = outDir.getChildFile (name).getFullPathName();
        ChildProcess p;
        if (p.start (StringArray { "import", "-window", "root", path })) p.waitForProcessToFinish (8000);
        std::printf ("      screenshot: %s\n", path.toRawUTF8());
    }

    //------------------------------------------------------------------ the script
    void buildSteps()
    {
        const String D = "const D = window.__LD_DEBUG__;";

        addNative ("page loads from the built-in resources", [this]
        {
            return editor->isPageLoaded() ? Verdict::Pass() : Verdict::Again();
        }, 40, true);

        addJs ("page knows it runs inside the plugin", "(() => { " + D + R"JS(
            return JSON.stringify({ dbg: !!(D && D.st), plugin: !!(D && D.env && D.env.plugin), jb: !!(D && D.JB),
              cls: document.documentElement.className, theme: document.documentElement.getAttribute('data-theme'),
              ld: !!(window.__JUCE__ && window.__JUCE__.initialisationData && (window.__JUCE__.initialisationData.ldPlugin || []).length),
              exportCardHidden: getComputedStyle(document.querySelector('.card.export')).display === 'none' }); })())JS",
        [] (const var& v)
        {
            if (! v.isObject()) return Verdict::Again();
            const bool ok = (bool) v["dbg"] && (bool) v["plugin"] && (bool) v["jb"] && (bool) v["ld"]
                            && String (v["cls"].toString()).contains ("plugin") && (bool) v["exportCardHidden"] && v["theme"].toString() == "dark";
            return Verdict::Check (ok, JSON::toString (v, true));
        }, 20, true);

        addJs ("page text is read as UTF-8", "(() => JSON.stringify({ half: document.getElementById('bpmHalf').textContent, dbl: document.getElementById('bpmDouble').textContent, cs: document.characterSet }))()",
        [] (const var& v)
        {
            if (! v.isObject()) return Verdict::Again();
            const String half = v["half"].toString(), dbl = v["dbl"].toString();
            const bool ok = half.contains (String::charToString ((juce_wchar) 0x00f7)) && dbl.contains (String::charToString ((juce_wchar) 0x00d7));
            return Verdict::Check (ok, JSON::toString (v, true));
        }, 10);

        addJs ("demo loop is analysed and the 808 notes are written", "(() => { " + D + R"JS(
            const s = D.st; if (!s) return 'null';
            return JSON.stringify({ ready: !!(s.src && s.derived && s.notes && s.notes.length), name: document.getElementById('fname').textContent,
              notes: s.notes ? s.notes.length : 0, bpm: s.derived ? s.derived.bpm : 0, key: document.getElementById('keyText').textContent,
              sampleOn: s.sampleOn }); })())JS",
        [this] (const var& v)
        {
            if (! v.isObject() || ! (bool) v["ready"]) return Verdict::Again (JSON::toString (v, true));
            sampleOn = (bool) v["sampleOn"];
            return Verdict::Check ((int) v["notes"] >= 4 && std::abs ((double) v["bpm"] - 84.0) < 1.5, JSON::toString (v, true));
        }, 60, true);

        addNative ("drag tiles get the MIDI and 808 files from the page", [this]
        {
            auto& m = editor->getExportBar().getMidiTile();
            auto& w = editor->getExportBar().getWavTile();
            const String info = "midi: " + m.getFileName() + " / " + m.getLabel() + ", wav: " + w.getFileName() + " / " + w.getLabel();
            if (m.getState() != DragTile::State::ready || w.getState() != DragTile::State::ready) return Verdict::Again (info);
            const bool dotOk = w.getLabel() == String::fromUTF8 ("wav \xc2\xb7 Boomer");   // non-ASCII text survives the trip from the page, byte for byte
            return Verdict::Check (m.getFileName().endsWithIgnoreCase (".mid") && w.getFileName().endsWithIgnoreCase (".wav") && dotOk, info + (dotOk ? "" : "  (label text is garbled)"));
        }, 30);

        addAction ("tiles write real files when they are picked up", [this]
        {
            auto& m = editor->getExportBar().getMidiTile();
            auto& w = editor->getExportBar().getWavTile();
            const auto mf = m.ensureFile(), wf = w.ensureFile();
            if (! mf.existsAsFile() || ! wf.existsAsFile()) return Verdict::Fail ("files missing: " + mf.getFullPathName() + " | " + wf.getFullPathName());
            MemoryBlock mb, wb;
            mf.loadFileAsData (mb);
            wf.loadFileAsData (wb);
            const bool midiOk = mb.getSize() > 40 && String::fromUTF8 ((const char*) mb.getData(), 4) == "MThd";
            const bool wavOk = wb.getSize() > 1000 && String::fromUTF8 ((const char*) wb.getData(), 4) == "RIFF"
                               && String::fromUTF8 (((const char*) wb.getData()) + 8, 4) == "WAVE";
            const bool again = m.ensureFile() == mf && w.ensureFile() == wf;
            const bool inDir = mf.isAChildOf (exportDir) && wf.isAChildOf (exportDir);
            return Verdict::Check (midiOk && wavOk && again && inDir,
                                   mf.getFileName() + " " + String ((int) mb.getSize()) + " bytes, " + wf.getFileName() + " " + String ((int) wb.getSize()) + " bytes");
        });

        addAction ("a changed pattern never overwrites a file that may already be in a project", [this]
        {
            DragTile t ("MIDI", ".mid");
            MemoryBlock a, b;
            a.append ("first version", 13);
            b.append ("second version", 14);
            MemoryBlock a2 (a);
            t.setReady ("Clash test.mid", "x", std::move (a));
            const auto f1 = t.ensureFile();
            t.setReady ("Clash test.mid", "x", std::move (b));
            const auto f2 = t.ensureFile();
            t.setReady ("Clash test.mid", "x", std::move (a2));
            const auto f3 = t.ensureFile();
            return Verdict::Check (f1 != f2 && f1 == f3 && f2.getFileName() == "Clash test 2.mid", f1.getFileName() + ", " + f2.getFileName() + ", " + f3.getFileName());
        });

        addAction ("screenshot of the plugin window (demo loaded)", [this]
        {
            screenshot ("plugin-dark.png");
            return Verdict::Pass();
        });

        addAction ("PLAY is silent before it is pressed", [this]
        {
            host->resetPeak();
            return Verdict::Pass();
        });
        addNative ("... and stays silent", [this]
        {
            if (! (Time::getMillisecondCounterHiRes() > settleUntil))
            {
                if (settleUntil == 0) settleUntil = Time::getMillisecondCounterHiRes() + 600;
                return Verdict::Again();
            }
            settleUntil = 0;
            return Verdict::Check (host->getPeak() < 1.0e-4f, "host output peak " + String (host->getPeak()));
        });

        addJs ("PLAY button starts the trial loop in the plugin", "(() => { " + D + R"JS(
            if (!window.__clicked) { window.__clicked = true; document.getElementById('btnPlay').click(); }
            return JSON.stringify({ on: !!D.P.on, lab: document.getElementById('playLab').textContent, state: document.getElementById('playState').textContent }); })())JS",
        [this] (const var& v)
        {
            if (! v.isObject()) return Verdict::Again();
            const bool nativePlaying = proc->player.isPlaying();
            return (bool) v["on"] && nativePlaying ? Verdict::Pass (JSON::toString (v, true)) : Verdict::Again (JSON::toString (v, true) + " native=" + String ((int) nativePlaying));
        }, 15);

        addNative ("sound arrives at the host's output", [this]
        {
            return host->getPeak() > 0.02f ? Verdict::Pass ("peak " + String (host->getPeak(), 3)) : Verdict::Again ("peak " + String (host->getPeak(), 5));
        }, 10);

        addAction ("start recording the host output", [this]
        {
            host->startCapture (48000 * 3);
            return Verdict::Pass();
        });
        addJs ("playhead in the page follows the plugin's position", "(() => { " + D + R"JS(
            return JSON.stringify({ beat: D.R.playBeat, t: performance.now() }); })())JS",
        [this] (const var& v)
        {
            if (! v.isObject()) return Verdict::Again();
            beats.add ((double) v["beat"]);
            if (beats.size() < 6) return Verdict::Again();
            double lo = beats[0], hi = beats[0];
            for (auto b : beats) { lo = jmin (lo, b); hi = jmax (hi, b); }
            return Verdict::Check (hi - lo > 0.3, "beat moved between " + String (lo, 2) + " and " + String (hi, 2));
        }, 15);

        addNative ("host output of the mixed loop is sane", [this]
        {
            if (! host->captureDone()) return Verdict::Again();
            const auto x = host->takeCapture();
            float pk = 0;
            for (auto v : x) pk = jmax (pk, std::abs (v));
            const double r = rmsOf (x);
            return Verdict::Check (r > 0.01 && pk < 1.0f, "rms " + String (r, 4) + ", peak " + String (pk, 3));
        }, 10);

        addJs ("sample layer can be switched off from the page", "(() => { " + D + R"JS(
            if (D.st.sampleOn) document.getElementById('btnSample').click();
            return JSON.stringify({ sampleOn: !!D.st.sampleOn }); })())JS",
        [this] (const var& v)
        {
            if (v.isObject() && ! (bool) v["sampleOn"]) { host->startCapture (48000 * 3); return Verdict::Pass(); }
            return Verdict::Again();
        }, 10);

        addNative ("808 alone is a bass sound (energy below 300 Hz)", [this]
        {
            if (settleUntil == 0) { settleUntil = Time::getMillisecondCounterHiRes() + 400; host->startCapture (48000 * 2); }
            if (! host->captureDone() || Time::getMillisecondCounterHiRes() < settleUntil) return Verdict::Again();
            settleUntil = 0;
            const auto x = host->takeCapture();
            const double low = lowFraction (x, 48000.0, 300.0), r = rmsOf (x);
            return Verdict::Check (low > 0.85 && r > 0.005, "low-frequency share " + String (low, 3) + ", rms " + String (r, 4));
        }, 10);

        addAction ("screenshot while playing", [this]
        {
            screenshot ("plugin-playing.png");
            return Verdict::Pass();
        });

        addJs ("PLAY pressed again stops the loop", "(() => { " + D + R"JS(
            if (!window.__stopped) { window.__stopped = true; document.getElementById('btnPlay').click(); }
            return JSON.stringify({ on: !!D.P.on }); })())JS",
        [this] (const var& v)
        {
            if (! v.isObject() || (bool) v["on"] || proc->player.isPlaying()) return Verdict::Again();
            host->resetPeak();
            return Verdict::Pass();
        }, 10);
        addNative ("... and the output goes quiet", [this]
        {
            if (settleUntil == 0) { settleUntil = Time::getMillisecondCounterHiRes() + 700; host->resetPeak(); return Verdict::Again(); }
            if (Time::getMillisecondCounterHiRes() < settleUntil) return Verdict::Again();
            settleUntil = 0;
            return Verdict::Check (host->getPeak() < 1.0e-3f, "peak " + String (host->getPeak(), 6));
        });

        addAction ("clicking a key on the piano roll previews the note through the plugin", [this]
        {
            host->resetPeak();
            editor->getWebView().evaluateJavascript ("window.__LD_DEBUG__.audition(40, 105); 1");
            return Verdict::Pass();
        });
        addNative ("... and the preview is heard", [this]
        {
            return host->getPeak() > 0.02f ? Verdict::Pass ("peak " + String (host->getPeak(), 3)) : Verdict::Again ("peak " + String (host->getPeak(), 5));
        }, 8);

        // ---- picking files (the native file dialog itself cannot be driven here; everything after it can)
        addAction ("write a test melody and a test MIDI file", [this]
        {
            wavFile = makeMelodyWav (outDir.getChildFile ("Test melody 100bpm.wav"), 100.0);
            midiFile = makeMidi (outDir.getChildFile ("Test chords.mid"));
            return Verdict::Check (wavFile.getSize() > 100000 && midiFile.getSize() > 50, "wav " + String ((int) wavFile.getSize()) + " bytes, midi " + String ((int) midiFile.getSize()) + " bytes");
        });

        addNative ("a picked audio file is handed to the page", [this]
        {
            if (wavPick.isVoid()) wavPick = editor->registerPickedFile (wavFile);
            return (bool) wavPick["ok"] && wavPick["token"].toString().isNotEmpty() ? Verdict::Pass (JSON::toString (wavPick, true)) : Verdict::Fail (JSON::toString (wavPick, true));
        });
        addPick ("page fetches the audio file, decodes it and writes new 808 notes", [this] { return wavPick; }, "source", "wav",
                 [] (const var& v)
                 {
                     const bool ok = v["name"].toString().contains ("Test melody") && (int) v["notes"] > 3;
                     return Verdict::Check (ok, JSON::toString (v, true));
                 }, 60);

        addNative ("the drag tiles follow the new file", [this]
        {
            auto& m = editor->getExportBar().getMidiTile();
            auto& w = editor->getExportBar().getWavTile();
            const String info = "midi: " + m.getFileName() + ", wav: " + w.getFileName();
            const bool fresh = m.getState() == DragTile::State::ready && w.getState() == DragTile::State::ready
                               && m.getFileName().contains ("100 BPM") && w.getFileName().contains ("100 BPM");
            return fresh ? Verdict::Pass (info) : Verdict::Again (info);
        }, 30);

        addNative ("a picked MIDI file is handed to the page", [this]
        {
            midiPick = editor->registerPickedFile (midiFile);
            return (bool) midiPick["ok"] ? Verdict::Pass (JSON::toString (midiPick, true)) : Verdict::Fail (JSON::toString (midiPick, true));
        });
        addPick ("page reads the MIDI file and writes 808 notes", [this] { return midiPick; }, "source", "mid",
                 [] (const var& v)
                 {
                     return Verdict::Check (v["name"].toString().contains ("Test chords") && (int) v["notes"] > 3 && v["kind"].toString() == "midi", JSON::toString (v, true));
                 }, 40);

        addAction ("a missing file is refused with a message", [this]
        {
            const auto r = editor->registerPickedFile (outDir.getChildFile ("does not exist.wav"));
            return Verdict::Check (! (bool) r["ok"] && r["error"].toString().isNotEmpty(), JSON::toString (r, true));
        });

        addAction ("send a toast with accents and symbols to the page", [this]
        {
            editor->sendToast (String::fromUTF8 ("M\xc3\xa9lodie \xe2\x99\xaa \xe6\x97\xa5\xe6\x9c\xac"));
            return Verdict::Pass();
        });
        addJs ("... and the page shows it unchanged", "JSON.stringify({ t: document.getElementById('toast').textContent })",
        [] (const var& v)
        {
            if (! v.isObject()) return Verdict::Again();
            const auto expected = String::fromUTF8 ("M\xc3\xa9lodie \xe2\x99\xaa \xe6\x97\xa5\xe6\x9c\xac");
            return v["t"].toString().isEmpty() ? Verdict::Again() : Verdict::Check (v["t"].toString() == expected, v["t"].toString());
        }, 8);

        // ---- theme, colours and saved state
        addJs ("theme button switches the page to the light theme", "(() => { " + D + R"JS(
            if (!window.__themed) { window.__themed = true; document.getElementById('btnTheme').click(); }
            return JSON.stringify({ theme: document.documentElement.getAttribute('data-theme') }); })())JS",
        [] (const var& v) { return v.isObject() && v["theme"].toString() == "light" ? Verdict::Pass() : Verdict::Again (JSON::toString (v, true)); }, 10);

        addNative ("native bar takes the page's colours", [this]
        {
            const auto c = editor->getExportBar().getPalette().bg;
            return c == Colour (0xffe8eef1) ? Verdict::Pass (c.toDisplayString (false)) : Verdict::Again (c.toDisplayString (false));
        }, 10);

        addNative ("the project would remember the theme", [this]
        {
            const auto s = proc->getUiState();
            return s.contains ("\"theme\":\"light\"") ? Verdict::Pass (s) : Verdict::Again (s);
        }, 10);

        addAction ("screenshot, light theme", [this]
        {
            screenshot ("plugin-light.png");
            return Verdict::Pass();
        });

        addAction ("saved state survives a save and reload of the project", [this]
        {
            MemoryBlock blob;
            proc->getStateInformation (blob);
            auto other = std::make_unique<LowdownProcessor>();
            other->setStateInformation (blob.getData(), (int) blob.getSize());
            const bool same = other->getUiState() == proc->getUiState() && other->getUiState().isNotEmpty();
            restoredState = other->getUiState();
            return Verdict::Check (same, String ((int) blob.getSize()) + " bytes");
        });

        addAction ("closing the window works while a file dialog result is pending", [this]
        {
            closeEditor();
            return Verdict::Pass();
        });

        addAction ("reopening the window restores the light theme", [this]
        {
            editor = std::make_unique<LowdownEditor> (*proc, hook);
            window = std::make_unique<Window> (editor.get());
            return Verdict::Pass();
        });
        addNative ("... page loads again", [this] { return editor->isPageLoaded() ? Verdict::Pass() : Verdict::Again(); }, 40, true);
        addJs ("... and starts in the saved theme", "(() => JSON.stringify({ theme: document.documentElement.getAttribute('data-theme'), cls: document.documentElement.className,"
            " saved: ((window.__JUCE__ || {}).initialisationData || {}).ldState || null, dbg: !!(window.__LD_DEBUG__ && window.__LD_DEBUG__.st), rs: document.readyState }))()",
        [] (const var& v)
        {
            if (! v.isObject() || v["theme"].toString().isEmpty()) return Verdict::Again (JSON::toString (v, true));
            return Verdict::Check (v["theme"].toString() == "light", JSON::toString (v, true));
        }, 20);
    }

    //------------------------------------------------------------------ members
    std::unique_ptr<LowdownProcessor> proc;
    std::unique_ptr<HostSim> host;
    std::unique_ptr<LowdownEditor> editor;
    std::unique_ptr<Window> window;

    std::vector<Step> steps;
    size_t current = 0;
    std::map<String, String> evalResults;
    int passes = 0, failures = 0;

    File outDir, exportDir, wavFile, midiFile;
    var wavPick, midiPick;
    Array<double> beats;
    String restoredState;
    double settleUntil = 0;
    bool sampleOn = true;
};
} // namespace

START_JUCE_APPLICATION (Harness)
