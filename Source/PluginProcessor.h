#pragma once

#include <juce_audio_processors/juce_audio_processors.h>

#include "PreviewPlayer.h"

/** The plugin itself: a stereo instrument with no MIDI behaviour that plays the TRIAL loop.

    Everything musical (finding the key, the chords and the 808 notes) happens inside the page that the
    editor shows. The processor only plays the audio that the page renders and keeps the page's
    preferences inside the host project.
*/
class LowdownProcessor final : public juce::AudioProcessor
{
public:
    LowdownProcessor();
    ~LowdownProcessor() override;

    void prepareToPlay (double sampleRate, int samplesPerBlock) override;
    void releaseResources() override {}
    bool isBusesLayoutSupported (const BusesLayout& layouts) const override;
    void processBlock (juce::AudioBuffer<float>&, juce::MidiBuffer&) override;
    using juce::AudioProcessor::processBlock;

    juce::AudioProcessorEditor* createEditor() override;
    bool hasEditor() const override { return true; }

    const juce::String getName() const override { return "Lowdown"; }
    bool acceptsMidi() const override           { return true; }
    bool producesMidi() const override          { return false; }
    bool isMidiEffect() const override          { return false; }
    double getTailLengthSeconds() const override;

    int getNumPrograms() override                                   { return 1; }
    int getCurrentProgram() override                                { return 0; }
    void setCurrentProgram (int) override                           {}
    const juce::String getProgramName (int) override                { return {}; }
    void changeProgramName (int, const juce::String&) override      {}

    void getStateInformation (juce::MemoryBlock& destData) override;
    void setStateInformation (const void* data, int sizeInBytes) override;

    /** The sound of the TRIAL panel. */
    lowdown::PreviewPlayer player;

    /** The page's saved preferences (a JSON string it wrote itself). Message thread. */
    juce::String getUiState() const;
    void setUiState (const juce::String& json);

    static constexpr int maxUiStateChars = 32768;

private:
    mutable juce::CriticalSection stateLock;
    juce::String uiState;
    std::atomic<double> hostRate { 44100.0 };

    JUCE_DECLARE_NON_COPYABLE_WITH_LEAK_DETECTOR (LowdownProcessor)
};
