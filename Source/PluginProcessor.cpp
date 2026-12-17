#include "PluginProcessor.h"
#include "PluginEditor.h"

LowdownProcessor::LowdownProcessor()
    : AudioProcessor (BusesProperties().withOutput ("Output", juce::AudioChannelSet::stereo(), true))
{
}

LowdownProcessor::~LowdownProcessor() = default;

void LowdownProcessor::prepareToPlay (double sampleRate, int)
{
    hostRate.store (sampleRate > 0.0 ? sampleRate : 44100.0);
}

bool LowdownProcessor::isBusesLayoutSupported (const BusesLayout& layouts) const
{
    return layouts.getMainOutputChannelSet() == juce::AudioChannelSet::stereo();
}

double LowdownProcessor::getTailLengthSeconds() const
{
    // The trial loop keeps sounding after a note ends, so ask the host never to switch the plugin off for being silent.
    return std::numeric_limits<double>::infinity();
}

void LowdownProcessor::processBlock (juce::AudioBuffer<float>& buffer, juce::MidiBuffer& midi)
{
    juce::ScopedNoDenormals noDenormals;
    midi.clear();   // the plugin does not respond to notes: the notes it finds leave through the drag tiles

    const int n = buffer.getNumSamples();
    if (n <= 0 || buffer.getNumChannels() < 1) return;

    float* left = buffer.getWritePointer (0);
    float* right = buffer.getNumChannels() > 1 ? buffer.getWritePointer (1) : nullptr;
    player.render (left, right, n, getSampleRate() > 0.0 ? getSampleRate() : hostRate.load());

    for (int ch = 2; ch < buffer.getNumChannels(); ++ch)
        buffer.clear (ch, 0, n);
}

juce::AudioProcessorEditor* LowdownProcessor::createEditor()
{
    return new LowdownEditor (*this);
}

juce::String LowdownProcessor::getUiState() const
{
    const juce::ScopedLock sl (stateLock);
    return uiState;
}

void LowdownProcessor::setUiState (const juce::String& json)
{
    if (json.length() > maxUiStateChars) return;
    const juce::ScopedLock sl (stateLock);
    uiState = json;
}

void LowdownProcessor::getStateInformation (juce::MemoryBlock& destData)
{
    juce::XmlElement xml ("LowdownState");
    xml.setAttribute ("version", 1);
    xml.setAttribute ("ui", getUiState());
    copyXmlToBinary (xml, destData);
}

void LowdownProcessor::setStateInformation (const void* data, int sizeInBytes)
{
    if (data == nullptr || sizeInBytes <= 0) return;
    if (auto xml = getXmlFromBinary (data, sizeInBytes))
        if (xml->hasTagName ("LowdownState"))
            setUiState (xml->getStringAttribute ("ui"));
}

// This creates new instances of the plugin.
juce::AudioProcessor* JUCE_CALLTYPE createPluginFilter()
{
    return new LowdownProcessor();
}
