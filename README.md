# Lowdown: 808 note finder as a VST3 for FL Studio

Lowdown listens to a melody sample or a MIDI file, finds the key, the chords and the 808 notes, and writes an 808 pattern for you.
CREATIVE gives one 808 note per chord, COMPLEX writes full genre patterns, SUB writes a straight sub-bass line, SPIN writes a new pattern.
You hear it straight away through 52 built-in 808 and sub sounds (or your own 808 sample), shape it with DRIVE, LENGTH and GLIDE,
then drag the MIDI or the finished 808 audio from the bottom of the window into FL Studio.

This folder is the project that turns the Lowdown page into a **VST3 instrument**. It is set up to produce a plugin that runs on an
**Intel Mac** (the build contains both the Intel and the Apple Silicon version, so it works on either kind of Mac).

> **Honest status.** I wrote and tested this on Linux. I have no Mac here, so the Mac plugin itself has **not been run by me**: not in
> FL Studio, not on macOS. Everything that can be checked without a Mac was checked (see "What was tested"). Expect that the first
> Mac build or the first launch may need a small fix. If so, send me the error text and I will fix it.

---

## 1. Get the plugin

You need a file called `Lowdown.vst3` that was built on a Mac. Two ways to get it. Pick one.

### A. Let GitHub build it for you (nothing to install)

1. Make a free account at github.com and create a **new repository**. Choose **Public** if you want the build to be free: GitHub gives
   unlimited build time to public repositories, while private repositories use up your free monthly minutes ten times faster on Macs
   (a single build can use most of them). The code in a public repository can be read by anyone.
2. Unzip this project. On the new repository's page click **uploading an existing file** and drag in the **contents** of the unzipped
   folder (all the files and folders inside it).
3. The workflow lives in a hidden folder (`.github`) that Finder does not show, so check it arrived: open the repository's **Actions** tab.
   If you see **Build Lowdown for macOS** on the left, you are fine. If not, click **Add file > Create new file** on the repository page,
   type `.github/workflows/build-mac.yml` as the file name (the slashes create the folders), paste in everything from `build-mac.yml.txt`
   and click **Commit changes**.
4. Open **Actions > Build Lowdown for macOS > Run workflow > Run workflow**. It takes roughly 10 to 25 minutes.
5. When the run has a green tick, open it and download **Lowdown-mac** from the **Artifacts** list at the bottom. Unzip it, and unzip the
   `Lowdown-mac.zip` inside it. You now have a folder `Lowdown` with `Lowdown.vst3`, `Lowdown.app` and `INSTALL-MAC.txt`.

If a step shows a red cross, open that step, copy the red text and send it to me.

### B. Build it on your own Mac

1. One time: install the free Xcode command line tools (run `xcode-select --install` in Terminal) and CMake (`brew install cmake`, or the
   installer from cmake.org).
2. In Terminal, go into this folder and run `bash scripts/build_mac.sh`. It downloads JUCE (about 100 MB), builds, signs the plugin
   with a free "ad hoc" signature and copies it to `~/Library/Audio/Plug-Ins/VST3`. Then skip to "Use it in FL Studio".

---

## 2. Install (route A)

Follow `INSTALL-MAC.txt` from the download. In short, in Terminal, inside the folder with `Lowdown.vst3`:

```
xattr -dr com.apple.quarantine Lowdown.vst3 Lowdown.app
mkdir -p ~/Library/Audio/Plug-Ins/VST3
cp -R Lowdown.vst3 ~/Library/Audio/Plug-Ins/VST3/
```

The first line is needed because the plugin has no paid Apple developer signature. Without it macOS refuses to load files that came from the internet.

## 3. Use it in FL Studio

1. **Options > Manage plugins > Find installed plugins** (start the scan). Lowdown appears as an instrument.
2. Add it to the channel rack like any instrument and open its window.
3. Drop a melody sample (wav, mp3, flac, ogg, m4a) or a MIDI file on the window, or press **Load**. **Demo** loads a demo loop.
4. Pick CREATIVE, COMPLEX or SUB, press **SPIN** for new patterns, **PLAY** to hear it with the 808 you picked.
5. Drag the **MIDI** tile or the **808 AUDIO** tile from the bottom strip into the playlist or a channel. The same files are kept in
   `Music/Lowdown`. Clicking a tile (instead of dragging) shows the file in Finder.

## 4. If something does not work

| What you see | What to do |
|---|---|
| macOS says the plugin is damaged or cannot be opened | Run the `xattr -dr com.apple.quarantine ...` line again on the file that is in `~/Library/Audio/Plug-Ins/VST3`. |
| FL Studio does not list Lowdown | Check that `Lowdown.vst3` is directly in `~/Library/Audio/Plug-Ins/VST3`, then scan again (tick "Verify plugins" in the scan options). |
| PLAY makes no sound | After about a second Lowdown shows a message if the host is not asking it for sound. In FL Studio open the plugin's wrapper settings and switch off **Smart disable**. Also check that the channel is routed to a mixer track that is not muted. |
| Dragging a tile does nothing | Click the tile instead: it writes the file to `Music/Lowdown` and shows it in Finder, and you can drag it from there. |
| The window is blank | Close and reopen it. If it stays blank, tell me your macOS version and what FL Studio shows. |
| The GitHub build fails | Open the red step, copy its text and send it to me. |

## 5. What was tested (and what was not)

Tested on Linux with scripts (`Tests/`):

* The audio player (`LowdownPlayerTests`): 52 checks. Pitch and level at 44.1, 48 and 96 kHz, seamless looping, no clicks when a layer is swapped
  or playback stops, note previews, gains, limiter, no memory left over, audio thread and window thread at the same time, with address and thread
  sanitizers. It uses 0.2 % of one processor core.
* The plugin window (`LowdownHarness`, 40 checks): the real window and processor open under a virtual display with a second thread acting as
  the host. The page starts in plugin mode, finds the key and 808 notes of the demo, the two drag tiles receive valid MIDI and WAV files, PLAY
  produces sound at the host output (bass-heavy, no clipping), the playhead follows, STOP goes silent, note previews play, picked audio and MIDI
  files are opened, text with accents survives, the theme and colours follow, settings survive a project save and reload, the window can be closed
  and reopened, and every audio buffer is freed again.
* The page itself (`web/`): its browser tests still pass.

**Not tested** (no Mac available): building on macOS (the GitHub workflow is the first real test), the Mac web view, loading in FL Studio, FL's
plugin scanner, macOS's security checks, dragging a tile out into FL Studio, typing into the tempo box inside FL Studio, or how it looks on
macOS 10.15 to 11 (a few soft tints in the design need macOS 12 or newer and are simply left out on older systems).
The plugin validator "pluginval" was not run (the download was blocked in my work environment).

## 6. Limits to know about

* FL Studio saves Lowdown's settings (theme, sound choice, knobs) in the project, but **not the sample you loaded**. Load it again after
  reopening a project, or just keep the MIDI and audio you already dragged out.
* PLAY runs at the detected tempo of the sample. It does not follow FL's transport or tempo.
* The 808 AUDIO tile is not available for sections longer than about a minute. Pick a shorter section.
* The window uses the Mac's own fonts, so the headline looks a little different from the browser version.
* Lowdown does not react to MIDI notes: it produces the trial sound and the files, it is not a playable instrument.
* Stereo output only.

## 7. For developers

```
CMakeLists.txt            project (JUCE 8.0.18, VST3 + stand-alone app, universal Intel + Apple Silicon)
Source/PluginProcessor    stereo instrument, plays the trial loop, keeps the page's settings in the host project
Source/PreviewPlayer      lock-free loop player (808 layer, sample layer, note previews), no JUCE needed
Source/PluginEditor       web view that serves the embedded page, native functions the page calls (ld...), file picking
Source/ExportBar          the two native drag tiles (a web view cannot start a drag into the host)
ui/lowdown-plugin.html    the page, pure ASCII, embedded into the plugin at build time
web/                      sources of the page: run "node web/build.js" to rebuild ui/lowdown-plugin.html
Tests/, scripts/          tests; scripts/build_mac.sh; scripts/run_harness_linux.sh
```

How the page and the plugin talk: the page renders everything (key, chords, notes, 808 audio, WAV and MIDI files) in JavaScript. In plugin mode it
sends the finished audio to the plugin as base64 16-bit samples (`ldSetLayer`, `ldAudition`), tells it to play (`ldPlay`, `ldSetMix`) and hands
over the export files (`ldSetExport`). The plugin plays the audio inside the host's audio callback and tells the page where the playhead is (30 times a second).

Run the tests on Linux (needs the JUCE build dependencies, WebKitGTK, xvfb):

```
cmake -S . -B build-lin -G Ninja -DCMAKE_BUILD_TYPE=Release -DLOWDOWN_BUILD_TESTS=ON
ninja -C build-lin LowdownPlayerTests LowdownHarness
build-lin/LowdownPlayerTests
scripts/run_harness_linux.sh
```

**Licence.** Lowdown is built with JUCE (juce.com), which is free for personal use under the AGPLv3 licence. If you ever give the plugin to other
people or sell it, you have to either publish the source under the same licence or buy a JUCE licence. (This is a pointer, not legal advice.)
