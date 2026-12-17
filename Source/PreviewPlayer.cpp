#include "PreviewPlayer.h"

#include <algorithm>
#include <cmath>

namespace lowdown
{
std::atomic<int> Layer::liveCount { 0 };
Layer::Layer()  { ++liveCount; }
Layer::~Layer() { --liveCount; }

namespace
{
inline float cubic (float y0, float y1, float y2, float y3, float t) noexcept
{
    const float a = -0.5f * y0 + 1.5f * y1 - 1.5f * y2 + 0.5f * y3;
    const float b = y0 - 2.5f * y1 + 2.0f * y2 - 0.5f * y3;
    const float c = -0.5f * y0 + 0.5f * y2;
    return ((a * t + b) * t + c) * t + y1;
}

/** Reads a looping layer at a position in seconds (cubic interpolation, wraps around the end). */
inline float readLoop (const Layer& l, double posSec) noexcept
{
    const int n = (int) l.data.size();
    if (n < 4) return 0.f;
    double idx = posSec * l.sampleRate;
    idx -= std::floor (idx / n) * n;
    int i1 = (int) idx;
    if (i1 >= n) i1 = n - 1;
    const float t = (float) (idx - i1);
    const int i0 = i1 > 0 ? i1 - 1 : n - 1, i2 = i1 + 1 < n ? i1 + 1 : 0, i3 = i2 + 1 < n ? i2 + 1 : 0;
    const float* d = l.data.data();
    return cubic (d[i0], d[i1], d[i2], d[i3], t);
}

/** Smooth ceiling: untouched below 0.6, then bends towards 1. */
inline float softLimit (float x) noexcept
{
    const float a = std::fabs (x);
    if (a <= 0.6f) return x;
    const float y = 0.6f + 0.4f * std::tanh ((a - 0.6f) / 0.4f);
    return x < 0.f ? -y : y;
}
} // namespace

PreviewPlayer::PreviewPlayer()
{
    for (auto& m : mailbox) m.store (nullptr);
    gain[0].store (0.8f);
    gain[1].store (0.f);
    smoothGain = { 0.8f, 0.f };
}

PreviewPlayer::~PreviewPlayer()
{
    for (auto& m : mailbox) delete m.exchange (nullptr);
    delete auditionMailbox.exchange (nullptr);
    for (auto* l : current) delete l;
    for (auto* l : previous) delete l;
    for (auto& v : voices) delete v.layer;
    collectGarbage();
}

// ---------------------------------------------------------------- message thread
void PreviewPlayer::setLayer (int slot, std::unique_ptr<Layer> layer)
{
    if (slot < 0 || slot >= kSlots) return;
    // an empty layer is the message "play nothing here" (an empty mailbox means "no news")
    if (layer == nullptr || layer->data.size() < 4) layer = std::make_unique<Layer>();
    // a buffer the audio thread has not picked up yet is simply replaced
    delete mailbox[(size_t) slot].exchange (layer.release(), std::memory_order_acq_rel);
    collectGarbage();
}

void PreviewPlayer::setGains (float gain808, float gainSource)
{
    gain[0].store (std::max (0.f, gain808), std::memory_order_relaxed);
    gain[1].store (std::max (0.f, gainSource), std::memory_order_relaxed);
}

void PreviewPlayer::setPlaying (bool shouldPlay)
{
    if (shouldPlay) restartRequest.store (true, std::memory_order_release);
    wantPlay.store (shouldPlay, std::memory_order_release);
}

void PreviewPlayer::audition (std::unique_ptr<Layer> oneShot)
{
    if (oneShot == nullptr || oneShot->data.size() < 4) return;
    delete auditionMailbox.exchange (oneShot.release(), std::memory_order_acq_rel);
    collectGarbage();
}

void PreviewPlayer::collectGarbage()
{
    auto r = garbageRead.load (std::memory_order_relaxed);
    const auto w = garbageWrite.load (std::memory_order_acquire);
    while (r != w)
    {
        delete garbage[r % kGarbage];
        ++r;
    }
    garbageRead.store (r, std::memory_order_release);
}

// ---------------------------------------------------------------- audio thread
void PreviewPlayer::retire (Layer* l) noexcept
{
    if (l == nullptr) return;
    const auto w = garbageWrite.load (std::memory_order_relaxed);
    if (w - garbageRead.load (std::memory_order_acquire) >= (uint32_t) kGarbage)
    {
        delete l;   // the ring is full, which only happens if the message thread has stalled
        return;
    }
    garbage[w % kGarbage] = l;
    garbageWrite.store (w + 1, std::memory_order_release);
}

void PreviewPlayer::startVoice (Layer* l, double hostRate) noexcept
{
    retire (voices[1].layer);
    voices[1] = voices[0];                       // the voice that is playing now fades out
    if (voices[1].layer != nullptr) { voices[1].fadeTotal = std::max (1, (int) (0.006 * hostRate)); voices[1].fadeLeft = voices[1].fadeTotal; }
    voices[0] = {};
    voices[0].layer = l;
}

float PreviewPlayer::readSlot (int s, double posSec) noexcept
{
    float v = current[(size_t) s] != nullptr ? readLoop (*current[(size_t) s], posSec) : 0.f;
    if (fadeLeft[(size_t) s] > 0 && previous[(size_t) s] != nullptr)
    {
        const float a = (float) fadeLeft[(size_t) s] / (float) fadeTotal[(size_t) s];
        v = v * (1.f - a) + readLoop (*previous[(size_t) s], posSec) * a;
        --fadeLeft[(size_t) s];
    }
    return v;
}

float PreviewPlayer::readVoices (double hostRate) noexcept
{
    float sum = 0.f;
    for (auto& v : voices)
    {
        if (v.layer == nullptr) continue;
        const auto& d = v.layer->data;
        const double i = v.pos;
        const int n = (int) d.size(), i0 = (int) i;
        if (i0 >= n - 1) { retire (v.layer); v = {}; continue; }
        float s = d[(size_t) i0] + (float) (i - i0) * (d[(size_t) i0 + 1] - d[(size_t) i0]);
        if (v.fadeLeft > 0)
        {
            s *= (float) v.fadeLeft / (float) v.fadeTotal;
            if (--v.fadeLeft == 0) { retire (v.layer); v = {}; continue; }
        }
        sum += s;
        v.pos += v.layer->sampleRate / hostRate;
    }
    return sum;
}

void PreviewPlayer::render (float* left, float* right, int numSamples, double hostRate) noexcept
{
    for (int s = 0; s < kSlots; ++s)
        if (auto* fresh = mailbox[(size_t) s].exchange (nullptr, std::memory_order_acquire))
        {
            retire (previous[(size_t) s]);
            previous[(size_t) s] = current[(size_t) s];
            fadeTotal[(size_t) s] = std::max (1, (int) (0.008 * hostRate));
            fadeLeft[(size_t) s] = previous[(size_t) s] != nullptr ? fadeTotal[(size_t) s] : 0;
            if (fresh->data.empty()) { retire (fresh); current[(size_t) s] = nullptr; }
            else                     { current[(size_t) s] = fresh; }
        }
    if (auto* a = auditionMailbox.exchange (nullptr, std::memory_order_acquire)) startVoice (a, hostRate);
    if (restartRequest.exchange (false, std::memory_order_acq_rel)) pos = 0.0;

    const bool want = wantPlay.load (std::memory_order_acquire);
    const float target = want ? 1.f : 0.f;
    const float g0 = gain[0].load (std::memory_order_relaxed), g1 = gain[1].load (std::memory_order_relaxed);
    const float envCoef = 1.f - std::exp (-1.f / (0.004f * (float) hostRate)), gainCoef = 1.f - std::exp (-1.f / (0.015f * (float) hostRate));
    const double period = current[0] != nullptr ? current[0]->loopSec : (current[1] != nullptr ? current[1]->loopSec : 1.0);
    const double step = 1.0 / hostRate;
    double sumSq = 0.0;

    for (int i = 0; i < numSamples; ++i)
    {
        env += (target - env) * envCoef;
        smoothGain[0] += (g0 - smoothGain[0]) * gainCoef;
        smoothGain[1] += (g1 - smoothGain[1]) * gainCoef;
        float out = 0.f;
        if (env > 1.0e-5f)
        {
            out = env * (smoothGain[0] * readSlot (0, pos) + smoothGain[1] * readSlot (1, pos));
            pos += step;
            if (pos >= period) pos -= period * std::floor (pos / period);
        }
        out += smoothGain[0] * readVoices (hostRate);
        out = softLimit (out * 0.9f);
        left[i] = out;
        if (right != nullptr) right[i] = out;
        sumSq += (double) out * out;
    }

    for (int s = 0; s < kSlots; ++s)
        if (fadeLeft[(size_t) s] <= 0 && previous[(size_t) s] != nullptr) { retire (previous[(size_t) s]); previous[(size_t) s] = nullptr; }

    posOut.store (pos, std::memory_order_relaxed);
    renderCount.fetch_add (1, std::memory_order_relaxed);
    const float rms = numSamples > 0 ? (float) std::sqrt (sumSq / numSamples) : 0.f;
    rmsOut.store (std::max (rms, rmsOut.load (std::memory_order_relaxed) * 0.8f), std::memory_order_relaxed);
}
} // namespace lowdown
