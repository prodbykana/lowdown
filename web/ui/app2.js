/* LOWDOWN app (part 2): analysis pipeline, pattern generation, history, readouts */
let srcSeq = 0;
const chordKey = (c) => c.s.toFixed(2);
const fmtBpm = (b) => (Math.round(b * 10) / 10).toFixed(1);
const BPM_LABEL = { detected: 'detected', filename: 'file name', manual: 'manual', host: 'host' };

function derive() {
  const src = st.src; if (!src) return;
  const ctrl = { bpm: st.ctrl.bpm, bpmSource: st.ctrl.bpmSource, key: st.ctrl.key, keySource: st.ctrl.keySource, quantBeats: 0,
    bass: { cutoff: st.ctrl.lp, sensitivity: st.ctrl.sens, minLenMs: st.ctrl.minLen } };
  st.derived = src.kind === 'audio' ? E.deriveAudio(src.prep, ctrl) : M.deriveMidi(src.midi, ctrl);
  const tb = st.derived.totalBeats;
  if (st.section) {
    const e = Math.min(st.section.e, tb);
    st.section = (e - st.section.s >= 3.99 && !(st.section.s <= 0 && e >= tb)) ? { s: st.section.s, e } : null;
  }
}

/** chords after manual edits and, for the coarse grids, snapped to the grid */
function usedChords() {
  const d = st.derived; if (!d) return [];
  const ch = d.chords.map((c) => Object.assign({}, c));
  for (const c of ch) {
    const ed = st.chordEdits[chordKey(c)];
    if (ed) { c.root = ed.root; c.qi = ed.qi; c.q = ed.root < 0 ? 'N' : H.QUALS[ed.qi].q; c.label = ed.root < 0 ? 'N' : H.nameOf(ed.root, ed.qi, d.flats); c.conf = 1; c.edited = true; }
  }
  const q = st.quant >= 1 ? st.quant : 0;
  if (!q || !ch.length) return ch;
  const total = d.totalBeats, out = [];
  for (let i = 0; i < ch.length; i++) {
    const c = ch[i], s = i === 0 ? 0 : Math.min(total, Math.round(c.s / q) * q), prev = out[out.length - 1];
    if (prev && s <= prev.s + 1e-6) { if (c.e - c.s > prev.oe - prev.os) out[out.length - 1] = Object.assign({}, c, { s: prev.s, os: c.s, oe: c.e }); continue; }
    out.push(Object.assign({}, c, { s, os: c.s, oe: c.e }));
  }
  for (let i = 0; i < out.length; i++) out[i].e = i + 1 < out.length ? out[i + 1].s : total;
  return out.filter((c) => c.e - c.s > 1e-6);
}

function regenerate() {
  const d = st.derived;
  if (!d) { st.notes = []; st.chordsUsed = []; st.sel.clear(); onNotesChanged(); return; }
  st.chordsUsed = usedChords();
  const w = effWin();
  const res = PT.generate({ chords: st.chordsUsed, bass: d.bass, totalBeats: d.totalBeats, section: curSection(), quantBeats: st.quant }, st.style, { low: w.low, high: w.high });
  st.notes = res.notes.map((n) => Object.assign({ id: st.nextId++ }, n));
  st.fallback = !!res.fallback; st.dirty = false; st.sel.clear();
  onNotesChanged();
}

// ---------------------------------------------------------------- history
function snapshot() {
  return { notes: st.notes.map((n) => Object.assign({}, n)), style: Object.assign({}, st.style), win: Object.assign({}, st.win),
    section: st.section ? Object.assign({}, st.section) : null, chordEdits: JSON.parse(JSON.stringify(st.chordEdits)), dirty: st.dirty, fallback: st.fallback };
}
function pushHistory() {
  st.hist.undo.push(snapshot()); if (st.hist.undo.length > 120) st.hist.undo.shift();
  st.hist.redo.length = 0; syncHistoryButtons();
}
function restore(sn) {
  st.notes = sn.notes.map((n) => Object.assign({}, n)); st.style = Object.assign({}, sn.style); st.win = Object.assign({}, sn.win);
  st.section = sn.section; st.chordEdits = sn.chordEdits; st.dirty = sn.dirty; st.fallback = sn.fallback; st.sel.clear();
  st.chordsUsed = usedChords(); syncControls(); layoutRoll(); onNotesChanged();
}
function undo() { if (!st.hist.undo.length) return; st.hist.redo.push(snapshot()); restore(st.hist.undo.pop()); syncHistoryButtons(); }
function redo() { if (!st.hist.redo.length) return; st.hist.undo.push(snapshot()); restore(st.hist.redo.pop()); syncHistoryButtons(); }
function syncHistoryButtons() { $('#btnUndo').disabled = !st.hist.undo.length; $('#btnRedo').disabled = !st.hist.redo.length; }
/** run a settings change that rewrites the pattern, as one undo step */
function commit(fn) { if (!st.src) { fn(); layoutRoll(); syncControls(); return; } pushHistory(); fn(); layoutRoll(); regenerate(); syncControls(); }

function onNotesChanged() {
  st.ver++;
  renderReadouts(); updateExportTiles(); drawRoll(); scheduleAudioRefresh();
}

// ---------------------------------------------------------------- readouts
function sectionLabel() {
  if (!st.section) return 'Whole';
  const a = Math.round(st.section.s / 4) + 1, b = Math.round(st.section.e / 4);
  return a === b ? 'Bar ' + a : 'Bars ' + a + '–' + b;
}
function renderKeyOptions() {
  const sel = $('#keySel'), d = st.derived; sel.innerHTML = '';
  const auto = document.createElement('option'); auto.value = 'auto'; auto.textContent = 'Auto-detect' + (d && !st.ctrl.key ? ' (' + keyName(d.key, d.flats) + ')' : ''); sel.appendChild(auto);
  for (const mode of ['minor', 'major']) for (let t = 0; t < 12; t++) {
    const o = document.createElement('option'); o.value = t + ':' + mode; o.textContent = C.pcName(t, C.keyUsesFlats(t, mode)) + ' ' + mode; sel.appendChild(o);
  }
  sel.value = st.ctrl.key ? st.ctrl.key.tonic + ':' + st.ctrl.key.mode : 'auto';
}
function renderReadouts() {
  const d = st.derived, src = st.src;
  $('#fname').textContent = src ? src.name : 'No sample loaded'; $('#fname').title = src ? src.name : '';
  $('#srcKind').textContent = src ? (src.kind === 'midi' ? 'midi file' : 'audio') : '';
  $('#empty').classList.toggle('on', !src);
  $('.detect').classList.toggle('off', !!src && src.kind === 'midi');
  if (!d) {
    $('#keyText').textContent = '—'; $('#keyBadge').textContent = ''; $('#keyBadge').classList.remove('hot'); $('#bpmIn').value = '—'; $('#bpmBadge').textContent = ''; $('#bpmBadge').classList.remove('hot');
    $('#secVal').textContent = '—'; $('#secReset').hidden = true; $('#bpmReset').hidden = true;
  } else {
    $('#keyText').textContent = keyName(d.key, d.flats);
    $('#keyBadge').textContent = st.ctrl.key ? (st.ctrl.keySource === 'filename' ? 'file name' : 'manual') : 'detected';
    $('#keyBadge').classList.toggle('hot', !!st.ctrl.key);
    if (document.activeElement !== $('#bpmIn')) $('#bpmIn').value = fmtBpm(d.bpm);
    const bs = st.ctrl.bpm ? st.ctrl.bpmSource || 'manual' : (src.kind === 'midi' ? 'file' : 'detected');
    $('#bpmBadge').textContent = BPM_LABEL[bs] || bs; $('#bpmBadge').classList.toggle('hot', bs === 'manual' || bs === 'filename');
    $('#bpmReset').hidden = !st.ctrl.bpm || st.ctrl.bpmSource === 'filename' && false;
    $('#secVal').textContent = sectionLabel(); $('#secReset').hidden = !st.section;
  }
  const chk = st.notes.reduce((a, n) => a + (n.check ? 1 : 0), 0);
  $('#noteCount').textContent = String(st.notes.length); $('#checkCount').textContent = String(chk);
  $('#checkBox').classList.toggle('warn', chk > 0);
  $('#hint').innerHTML = hintText();
}
function hintText() {
  if (!st.src) return 'Drop a melody sample or a MIDI file. Lowdown finds the key, the chords and the bass, then writes the 808 for you.';
  const m = st.style.mode;
  if (m === 'creative') {
    if (st.style.follow === 'bass') return st.fallback ? '<b>No clear bass line</b> in this sample, so the notes follow the chord roots instead.' : 'Follows the bass line it hears in the sample, rhythm included. Tune it with the bass detect knobs.';
    return 'One 808 note per chord. Switch to <b>Complex</b> for a full pattern.';
  }
  if (m === 'complex') return 'A <b>' + st.style.genre + '</b> pattern with cuts and slides. <b>Spin</b> for another take; density, bounce and slide shape it.';
  return ({ hold: 'A straight sub line: one long note per chord.', bars: 'A fresh sub hit on every bar.', half: 'A fresh sub hit every two beats.', beats: 'A sub hit on every beat.', push: 'Each chord change lands half a beat early.' })[st.style.sub] || '';
}

// ---------------------------------------------------------------- loading sources
const AudioCtxClass = window.AudioContext || window.webkitAudioContext;
let actx = null, master = null, comp = null, an = null, g808 = null, gSample = null;
function ensureAudio() {
  if (!AudioCtxClass) throw new Error('no audio');
  if (!actx) {
    actx = new AudioCtxClass({ latencyHint: 'interactive' });
    master = actx.createGain(); master.gain.value = 0.9;
    comp = actx.createDynamicsCompressor(); comp.threshold.value = -9; comp.knee.value = 8; comp.ratio.value = 8; comp.attack.value = 0.003; comp.release.value = 0.18;
    an = actx.createAnalyser(); an.fftSize = 512;
    g808 = actx.createGain(); gSample = actx.createGain();
    g808.connect(master); gSample.connect(master); master.connect(comp); comp.connect(an); an.connect(actx.destination);
    applyLevels();
  }
  if (actx.state === 'suspended') { try { actx.resume().catch(() => {}); } catch (e) { /* ignore */ } }
  return actx;
}
function decode(ab) {
  return new Promise((res, rej) => { const p = actx.decodeAudioData(ab, res, rej); if (p && p.catch) p.catch(rej); });
}
function resetForNewSource(name, kind) {
  const h = kind === 'midi' ? { bpm: null, key: null } : E.parseFilename(name);
  st.ctrl.bpm = h.bpm || null; st.ctrl.bpmSource = h.bpm ? 'filename' : null; st.ctrl.key = h.key || null; st.ctrl.keySource = h.key ? 'filename' : null;
  st.section = null; st.chordEdits = {}; st.hist = { undo: [], redo: [] }; st.zoom = 1; st.sel.clear();
  stopPlayback(); invalidateSampleBuf(); syncHistoryButtons();
}
function afterSourceReady() {
  derive(); renderKeyOptions(); regenerate(); syncControls(); layoutRoll(); drawRoll();
  const box = $('#rollbox'); box.scrollLeft = 0; box.scrollTop = 0;
}
async function openAudioBuffer(name, buf, isDemo) {
  const sr = buf.sampleRate; let chs = [];
  for (let c = 0; c < Math.min(2, buf.numberOfChannels); c++) chs.push(buf.getChannelData(c).slice());
  return openAudioChannels(name, chs, sr, isDemo);
}
async function openAudioChannels(name, chs, sr, isDemo) {
  let trimmed = false; const maxN = Math.floor(MAX_SEC * sr);
  if (chs[0].length > maxN) { chs = chs.map((c) => c.subarray(0, maxN)); trimmed = true; }
  busy(true, 'Listening…'); await nextFrame();
  let peak = 0; for (const c of chs) for (let i = 0; i < c.length; i++) { const a = Math.abs(c[i]); if (a > peak) peak = a; }
  if (peak < 1e-4) throw new Error('silent');
  const prep = A.prepareAudio(C.toMono(chs), sr);
  st.src = { kind: 'audio', id: ++srcSeq, name, prep, chs, sr, norm: 0.9 / peak, demo: !!isDemo };
  resetForNewSource(name, 'audio'); afterSourceReady();
  if (trimmed) toast('Long file: analysing the first ' + Math.floor(MAX_SEC / 60) + ':' + String(MAX_SEC % 60).padStart(2, '0') + '.');
  else if (!st.notes.length) toast('No clear notes found. Try a sample with a stronger melody, or lower the bass-detect low-pass.');
}
async function openMidiBuffer(name, ab) {
  const m = M.parseMidi(ab);
  if (!m.notes.some((n) => n.ch !== 9)) throw new Error('empty midi');
  st.src = { kind: 'midi', id: ++srcSeq, name, midi: m };
  resetForNewSource(name, 'midi'); afterSourceReady();
}
async function loadFile(file) {
  if (!file) return;
  const name = file.name || 'sample', isMidi = /\.midi?$/i.test(name) || /midi/.test(file.type || '');
  busy(true, 'Reading ' + name.slice(0, 36));
  try {
    ensureAudio();
    const ab = await file.arrayBuffer(); await nextFrame();
    if (isMidi) await openMidiBuffer(name, ab); else await openAudioBuffer(name, await decode(ab), false);
  } catch (err) {
    console.error(err);
    toast(isMidi ? 'That MIDI file could not be read.' : (err && err.message === 'silent' ? 'That file is silent.' : 'That file could not be decoded. Try WAV, MP3, FLAC, OGG or M4A.'));
  } finally { busy(false); }
}
async function loadDemo() {
  busy(true, 'Warming up the demo loop…');
  try { await nextFrame(); const d = S.demoLoop(44100); await openAudioChannels(d.name, [d.data], d.sr, true); }
  catch (err) { console.error(err); toast('The demo loop could not be built.'); }
  finally { busy(false); }
}
function clearSource() {
  stopPlayback(); st.src = null; st.derived = null; st.notes = []; st.chordsUsed = []; st.sel.clear(); st.section = null; st.chordEdits = {};
  st.ctrl.bpm = null; st.ctrl.key = null; st.hist = { undo: [], redo: [] }; st.zoom = 1; invalidateSampleBuf(); syncHistoryButtons(); renderKeyOptions();
  const box = $('#rollbox'); box.scrollLeft = 0; box.scrollTop = 0;
  layoutRoll(); onNotesChanged();
}
/** tempo / key / bass-detect changes: new analysis, new pattern */
async function rederive(label) {
  if (!st.src) return;
  busy(true, label || 'Re-analysing…'); await nextFrame();
  try { derive(); st.hist = { undo: [], redo: [] }; syncHistoryButtons(); renderKeyOptions(); regenerate(); syncControls(); layoutRoll(); drawRoll(); restartPlaybackIfOn(); }
  catch (err) { console.error(err); toast('Could not re-analyse that.'); }
  finally { busy(false); }
}
