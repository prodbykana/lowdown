#pragma once

#include <array>
#include <atomic>
#include <cstdint>
#include <memory>
#include <vector>

namespace lowdown
{
/** One mono audio buffer that plays as a loop (the 808 pattern or the source sample). */
struct Layer
{
    Layer();
    ~Layer();

    std::vector<float> data;
    double sampleRate = 44100.0;
    double loopSec = 1.0;   // length of one pass of the loop in seconds

    static std::atomic<int> liveCount;   // for tests: how many layers exist right now
};

/**
    The sound of the TRIAL section: loops the rendered 808 and (optionally) the source sample in the
    host's audio callback, plus one-shot note previews.

    The page renders the audio, the plugin only plays it. Buffers arrive from the message thread
    through lock-free mailboxes and are freed on the message thread again, so render() never locks
    and never allocates.
*/
class PreviewPlayer
{
public:
    enum Slot { pattern808 = 0, sourceSample = 1 };

    PreviewPlayer();
    ~PreviewPlayer();

    // ---- message thread
    void setLayer (int slot, std::unique_ptr<Layer> layer);
    void setGains (float gain808, float gainSource);
    void setPlaying (bool shouldPlay);
    void audition (std::unique_ptr<Layer> oneShot);
    void collectGarbage();   // frees buffers the audio thread has let go of

    // ---- any thread
    bool isPlaying() const noexcept        { return wantPlay.load (std::memory_order_relaxed); }
    double getPositionSec() const noexcept { return posOut.load (std::memory_order_relaxed); }
    float getRms() const noexcept          { return rmsOut.load (std::memory_order_relaxed); }
    uint64_t getRenderCount() const noexcept { return renderCount.load (std::memory_order_relaxed); }   // how often the host has called render()

    // ---- audio thread
    void render (float* left, float* right, int numSamples, double hostSampleRate) noexcept;

private:
    struct Voice
    {
        Layer* layer = nullptr;
        double pos = 0.0;          // in samples of the layer
        int fadeLeft = 0;          // > 0 while the voice is being faded out
        int fadeTotal = 1;
    };

    static constexpr int kSlots = 2, kGarbage = 256;

    void retire (Layer* l) noexcept;
    void startVoice (Layer* l, double hostRate) noexcept;
    float readSlot (int slot, double posSec) noexcept;
    float readVoices (double hostRate) noexcept;

    // mailboxes: message thread -> audio thread
    std::array<std::atomic<Layer*>, kSlots> mailbox {};
    std::atomic<Layer*> auditionMailbox { nullptr };
    std::atomic<bool> wantPlay { false }, restartRequest { false };
    std::array<std::atomic<float>, kSlots> gain {};

    // owned by the audio thread
    std::array<Layer*, kSlots> current {}, previous {};
    std::array<int, kSlots> fadeLeft {}, fadeTotal {};
    std::array<Voice, 2> voices {};
    std::array<float, kSlots> smoothGain {};
    double pos = 0.0;
    float env = 0.f;

    // garbage: audio thread -> message thread
    std::array<Layer*, kGarbage> garbage {};
    std::atomic<uint32_t> garbageWrite { 0 }, garbageRead { 0 };

    std::atomic<double> posOut { 0.0 };
    std::atomic<float> rmsOut { 0.f };
    std::atomic<uint64_t> renderCount { 0 };
};
} // namespace lowdown
