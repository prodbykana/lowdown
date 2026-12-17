// Tests for the trial player: no JUCE needed. Run: LowdownPlayerTests (exit code 0 = everything passed).
#include "PreviewPlayer.h"

#include <algorithm>
#include <atomic>
#include <chrono>
#include <cmath>
#include <cstdio>
#include <memory>
#include <thread>
#include <vector>

using lowdown::Layer;
using lowdown::PreviewPlayer;

static int failures = 0, checks = 0;
#define CHECK(cond, ...)                                                                      \
    do {                                                                                      \
        ++checks;                                                                             \
        if (! (cond)) { ++failures; std::printf ("  FAIL  %s:%d  %s  ", __FILE__, __LINE__, #cond); std::printf (__VA_ARGS__); std::printf ("\n"); } \
    } while (0)

static const double kPi = 3.14159265358979323846;

static std::unique_ptr<Layer> sine (double freq, double amp, double sr, double loopSec)
{
    auto l = std::make_unique<Layer>();
    const auto n = (size_t) std::llround (loopSec * sr);
    l->data.resize (n);
    for (size_t i = 0; i < n; ++i) l->data[i] = (float) (amp * std::sin (2.0 * kPi * freq * (double) i / sr));
    l->sampleRate = sr;
    l->loopSec = (double) n / sr;
    return l;
}

struct Out
{
    std::vector<float> l, r;
    void append (PreviewPlayer& p, int n, double hostRate, int block = 256)
    {
        std::vector<float> a ((size_t) block), b ((size_t) block);
        for (int done = 0; done < n;)
        {
            const int k = std::min (block, n - done);
            p.render (a.data(), b.data(), k, hostRate);
            l.insert (l.end(), a.begin(), a.begin() + k);
            r.insert (r.end(), b.begin(), b.begin() + k);
            done += k;
        }
    }
};

static float peak (const std::vector<float>& v, size_t from, size_t to)
{
    float p = 0.f;
    for (size_t i = from; i < to && i < v.size(); ++i) p = std::max (p, std::fabs (v[i]));
    return p;
}
static float maxStep (const std::vector<float>& v, size_t from, size_t to)
{
    float m = 0.f;
    for (size_t i = std::max<size_t> (from, 1); i < to && i < v.size(); ++i) m = std::max (m, std::fabs (v[i] - v[i - 1]));
    return m;
}
static double frequencyOf (const std::vector<float>& v, size_t from, size_t to, double sr)
{
    int crossings = 0; double first = -1, last = -1;
    for (size_t i = std::max<size_t> (from, 1); i < to && i < v.size(); ++i)
        if (v[i - 1] < 0.f && v[i] >= 0.f)
        {
            const double t = (double) (i - 1) + (double) (-v[i - 1]) / (double) (v[i] - v[i - 1]);
            if (first < 0) first = t;
            last = t; ++crossings;
        }
    return crossings > 1 ? (double) (crossings - 1) * sr / (last - first) : 0.0;
}

static void testSilenceBeforePlay()
{
    std::printf ("silence before play\n");
    PreviewPlayer p;
    p.setLayer (PreviewPlayer::pattern808, sine (440, 0.5, 44100, 0.5));
    Out o; o.append (p, 4800, 48000);
    CHECK (peak (o.l, 0, o.l.size()) < 1e-6f, "peak %g", peak (o.l, 0, o.l.size()));
    CHECK (! p.isPlaying(), "%s", "player reports playing");
}

static void testFrequencyAndLevel()
{
    std::printf ("frequency, level, sample-rate conversion\n");
    for (double layerRate : { 44100.0, 22050.0, 48000.0 })
        for (double hostRate : { 44100.0, 48000.0, 96000.0 })
        {
            PreviewPlayer p;
            p.setLayer (PreviewPlayer::pattern808, sine (440, 0.5, layerRate, 0.25));
            p.setGains (1.f, 0.f);
            p.setPlaying (true);
            Out o; o.append (p, (int) hostRate, hostRate);
            const size_t from = (size_t) (hostRate * 0.1);
            const double f = frequencyOf (o.l, from, o.l.size(), hostRate);
            const float pk = peak (o.l, from, o.l.size());
            CHECK (std::fabs (f - 440.0) < 0.5, "layer %g host %g -> %.3f Hz", layerRate, hostRate, f);
            CHECK (std::fabs (pk - 0.45f) < 0.01f, "layer %g host %g -> peak %.4f", layerRate, hostRate, pk);
            CHECK (peak (o.l, 0, o.l.size()) == peak (o.r, 0, o.r.size()) , "left and right differ");
        }
}

static void testLoopWrap()
{
    std::printf ("loop wrap is seamless\n");
    for (double hostRate : { 44100.0, 48000.0 })
    {
        PreviewPlayer p;
        p.setLayer (PreviewPlayer::pattern808, sine (440, 0.5, 44100, 0.1));   // 44 whole cycles in the loop
        p.setGains (1.f, 0.f);
        p.setPlaying (true);
        Out o; o.append (p, (int) (hostRate * 2.0), hostRate);
        const float slope = (float) (0.45 * 2 * kPi * 440.0 / hostRate);
        const float step = maxStep (o.l, (size_t) (hostRate * 0.05), o.l.size());
        CHECK (step < slope * 1.08f, "host %g: biggest step %.5f, natural slope %.5f", hostRate, step, slope);
    }
}

static void testPositionWraps()
{
    std::printf ("position and restart\n");
    PreviewPlayer p;
    p.setLayer (PreviewPlayer::pattern808, sine (220, 0.5, 44100, 1.0));
    p.setPlaying (true);
    Out o; o.append (p, 24000, 48000);
    CHECK (std::fabs (p.getPositionSec() - 0.5) < 0.01, "pos %.4f", p.getPositionSec());
    o.append (p, 48000, 48000);
    CHECK (std::fabs (p.getPositionSec() - 0.5) < 0.01, "after a whole loop: %.4f", p.getPositionSec());
    p.setPlaying (false);
    o.append (p, 4800, 48000);
    p.setPlaying (true);
    o.append (p, 480, 48000);
    CHECK (p.getPositionSec() < 0.02, "a new PLAY starts at the top: %.4f", p.getPositionSec());
}

static void testSwapCrossfade()
{
    std::printf ("swapping a layer while playing does not click\n");
    PreviewPlayer p;
    p.setLayer (PreviewPlayer::pattern808, sine (440, 0.5, 44100, 0.1));
    p.setGains (1.f, 0.f);
    p.setPlaying (true);
    Out o; o.append (p, 9600, 48000);
    const size_t at = o.l.size();
    p.setLayer (PreviewPlayer::pattern808, sine (330, 0.5, 44100, 0.1));
    o.append (p, 9600, 48000);
    const float natural = (float) (0.45 * 2 * kPi * 440.0 / 48000.0);
    const float step = maxStep (o.l, at, o.l.size());
    CHECK (step < natural * 1.2f, "swap step %.5f vs natural %.5f", step, natural);
    CHECK (std::fabs (frequencyOf (o.l, at + 2000, o.l.size(), 48000) - 330.0) < 1.0, "new layer plays");

    // to silence (clearing) and back
    p.setLayer (PreviewPlayer::pattern808, nullptr);
    const size_t at2 = o.l.size();
    o.append (p, 4800, 48000);
    CHECK (peak (o.l, at2 + 700, o.l.size()) < 1e-5f, "cleared layer is silent");
    CHECK (maxStep (o.l, at2, o.l.size()) < natural * 1.2f, "clear does not click");
}

static void testStopRamp()
{
    std::printf ("stopping fades out without a click\n");
    PreviewPlayer p;
    p.setLayer (PreviewPlayer::pattern808, sine (100, 0.5, 44100, 0.2));
    p.setGains (1.f, 0.f);
    p.setPlaying (true);
    Out o; o.append (p, 9600, 48000);
    p.setPlaying (false);
    const size_t at = o.l.size();
    o.append (p, 4800, 48000);
    const float natural = (float) (0.45 * 2 * kPi * 100.0 / 48000.0);
    CHECK (maxStep (o.l, at, o.l.size()) < natural * 1.3f, "stop step %.5f natural %.5f", maxStep (o.l, at, o.l.size()), natural);
    CHECK (peak (o.l, at + 2400, o.l.size()) < 1e-4f, "silent 50 ms after stop: %g", peak (o.l, at + 2400, o.l.size()));
}

static void testAudition()
{
    std::printf ("note preview\n");
    PreviewPlayer p;
    p.audition (sine (880, 0.5, 44100, 0.3));
    Out o; o.append (p, 24000, 48000);
    const float pk = peak (o.l, 0, 4800);
    CHECK (pk > 0.2f, "audible: %g", pk);
    CHECK (peak (o.l, 18000, o.l.size()) == 0.f, "ends cleanly");
    // a second note cuts the first one off smoothly
    PreviewPlayer q;
    q.audition (sine (200, 0.5, 44100, 1.0));
    Out a; a.append (q, 4800, 48000);
    q.audition (sine (500, 0.5, 44100, 1.0));
    const size_t at = a.l.size();
    a.append (q, 4800, 48000);
    const float natural = (float) (0.45 * 2 * kPi * 500.0 / 48000.0);
    CHECK (maxStep (a.l, at, a.l.size()) < natural * 2.2f, "retrigger step %.5f", maxStep (a.l, at, a.l.size()));
}

static void testGainAndSource()
{
    std::printf ("gains and the source layer\n");
    PreviewPlayer p;
    p.setLayer (PreviewPlayer::pattern808, sine (110, 0.4, 44100, 0.2));
    p.setLayer (PreviewPlayer::sourceSample, sine (660, 0.4, 44100, 0.2));
    p.setGains (0.f, 1.f);
    p.setPlaying (true);
    Out o; o.append (p, 24000, 48000);
    CHECK (std::fabs (frequencyOf (o.l, 12000, o.l.size(), 48000) - 660.0) < 1.0, "only the source is heard");
    p.setGains (0.f, 0.f);
    o.append (p, 12000, 48000);
    CHECK (peak (o.l, o.l.size() - 2000, o.l.size()) < 1e-4f, "both gains at zero is silent");
}

static void testLimiter()
{
    std::printf ("soft limiter keeps loud material below 1\n");
    PreviewPlayer p;
    p.setLayer (PreviewPlayer::pattern808, sine (60, 1.0, 44100, 0.5));
    p.setLayer (PreviewPlayer::sourceSample, sine (61, 1.0, 44100, 0.5));
    p.setGains (2.f, 2.f);
    p.setPlaying (true);
    Out o; o.append (p, 48000, 48000);
    const float pk = peak (o.l, 0, o.l.size());
    CHECK (pk < 1.0f && pk > 0.9f, "peak %.4f", pk);
}

static void testMemory()
{
    std::printf ("buffers are freed\n");
    const int baseline = Layer::liveCount.load();
    {
        PreviewPlayer p;
        Out o;
        for (int i = 0; i < 500; ++i)
        {
            p.setLayer (i % 2, sine (100 + i, 0.3, 44100, 0.05));
            if (i % 7 == 0) p.audition (sine (300, 0.3, 44100, 0.05));
            if (i % 3 != 0) o.append (p, 480, 48000);   // sometimes several layers pile up before the audio thread looks
            p.collectGarbage();
            o.l.clear(); o.r.clear();
        }
        o.append (p, 9600, 48000);
        p.collectGarbage();
        CHECK (Layer::liveCount.load() <= baseline + 2 + 2 + 2, "live layers %d", Layer::liveCount.load() - baseline);
    }
    CHECK (Layer::liveCount.load() == baseline, "after the player is gone: %d left over", Layer::liveCount.load() - baseline);
}

static void testThreads()
{
    std::printf ("audio thread and message thread at the same time\n");
    const int baseline = Layer::liveCount.load();
    {
        PreviewPlayer p;
        std::atomic<bool> stop { false };
        std::atomic<float> worst { 0.f };
        std::thread audio ([&] {
            std::vector<float> a (128), b (128);
            while (! stop.load())
            {
                p.render (a.data(), b.data(), 128, 48000.0);
                for (float v : a) worst.store (std::max (worst.load(), std::fabs (v)));
                std::this_thread::sleep_for (std::chrono::microseconds (200));
            }
        });
        p.setPlaying (true);
        for (int i = 0; i < 3000; ++i)
        {
            p.setLayer (i & 1, sine (80 + (i % 50), 0.3, 44100, 0.02));
            if (i % 5 == 0) p.audition (sine (400, 0.3, 44100, 0.02));
            if (i % 11 == 0) p.setPlaying ((i / 11) % 2 == 0);
            p.setGains (0.5f + 0.5f * (float) (i % 3), 0.5f);
            p.collectGarbage();
            if (i % 50 == 0) std::this_thread::sleep_for (std::chrono::milliseconds (1));
        }
        stop = true;
        audio.join();
        CHECK (worst.load() <= 1.0f, "worst %.3f", worst.load());
        CHECK (p.getRenderCount() > 100, "renders %llu", (unsigned long long) p.getRenderCount());
    }
    CHECK (Layer::liveCount.load() == baseline, "leftover layers: %d", Layer::liveCount.load() - baseline);
}

static void testSpeed()
{
    std::printf ("speed\n");
    PreviewPlayer p;
    p.setLayer (PreviewPlayer::pattern808, sine (55, 0.5, 44100, 12.0));
    p.setLayer (PreviewPlayer::sourceSample, sine (330, 0.5, 48000, 12.0));
    p.setGains (1.f, 0.8f);
    p.setPlaying (true);
    std::vector<float> a (512), b (512);
    const int blocks = 48000 * 20 / 512;
    const auto t0 = std::chrono::steady_clock::now();
    for (int i = 0; i < blocks; ++i) p.render (a.data(), b.data(), 512, 48000.0);
    const double sec = std::chrono::duration<double> (std::chrono::steady_clock::now() - t0).count();
    const double load = sec / ((double) blocks * 512 / 48000.0) * 100.0;
    std::printf ("  20 s of audio in %.1f ms = %.2f%% of one core\n", sec * 1000.0, load);
    CHECK (load < 5.0, "too slow: %.2f%%", load);
}

int main()
{
    testSilenceBeforePlay();
    testFrequencyAndLevel();
    testLoopWrap();
    testPositionWraps();
    testSwapCrossfade();
    testStopRamp();
    testAudition();
    testGainAndSource();
    testLimiter();
    testMemory();
    testThreads();
    testSpeed();
    std::printf ("\n%d checks, %d failed\n", checks, failures);
    return failures == 0 ? 0 : 1;
}
