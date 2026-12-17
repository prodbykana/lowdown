/* LOWDOWN engine: grid, tiles, chords, key and bass notes for audio sources. */
(function (LD) {
'use strict';
const C = LD.core, A = LD.analysis, H = LD.harmony;

// -------- file-name hints: "151 BPM Bmin", "Am_90bpm" ...
function parseFilename(name) {
  const out = { bpm: null, key: null };
  if (!name) return out;
  const s = String(name).replace(/\.[a-z0-9]{2,4}$/i, '').replace(/[_]+/g, ' ');
  let m = /(?:^|[^\d.])(\d{2,3}(?:\.\d+)?)\s*-?\s*bpm/i.exec(s) || /bpm\s*-?\s*(\d{2,3}(?:\.\d+)?)/i.exec(s);
  if (m) { const v = parseFloat(m[1]); if (v >= 50 && v <= 220) out.bpm = v; }
  const re = /(?:^|[\s\-(\[])([A-Ga-g])\s?([#b♯♭]?)\s?-?\s?(maj(?:or)?|min(?:or)?|m)(?=$|[\s\-)\].,])/g;
  let k;
  while ((k = re.exec(s))) {
    const L = k[1].toUpperCase(); let pc = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }[L];
    const acc = k[2]; if (acc === '#' || acc === '♯') pc++; else if (acc === 'b' || acc === '♭') pc--;
    const mode = /^maj/i.test(k[3]) ? 'major' : 'minor';
    if (k[3] === 'm' && k[1] !== L && !acc) continue;              // lower-case "dm" inside a word etc.
    out.key = { tonic: C.mod(pc, 12), mode }; break;
  }
  return out;
}

// -------- grid
function chromaNovelty(ch) {
  const n = ch.nF, nov = new Float32Array(n), c = ch.chroma;
  const mean = (a, b) => {
    const v = new Float64Array(12); let cnt = 0;
    for (let i = Math.max(0, a); i <= Math.min(n - 1, b); i++) {
      let s = 0; for (let j = 0; j < 12; j++) s += c[i * 12 + j];
      if (s < 1e-9) continue; for (let j = 0; j < 12; j++) v[j] += c[i * 12 + j] / s; cnt++;
    }
    let nn = 0; for (let j = 0; j < 12; j++) nn += v[j] * v[j]; nn = Math.sqrt(nn);
    return cnt && nn > 0 ? v.map((x) => x / nn) : null;
  };
  for (let i = 0; i < n; i++) {
    const a = mean(i - 4, i - 1), b = mean(i + 1, i + 4);
    if (!a || !b) continue; let d = 0; for (let j = 0; j < 12; j++) d += a[j] * b[j]; nov[i] = 1 - d;
  }
  return nov;
}
const LOOP_BARS = [1, 2, 3, 4, 6, 8, 12, 16, 24, 32];
function makeGrid(prep, ctrl) {
  const D = prep.duration, tp = prep.tempo, fps = prep.onset.fps, envS = tp.envS;
  let bpm, source = 'detected', phase, loopExact = false;
  if (ctrl && ctrl.bpm) {
    bpm = ctrl.bpm; source = ctrl.bpmSource || 'manual';
    // refine a hand-typed or file-name tempo slightly if the audio clearly prefers a nearby value
    let bs = -1, bb = bpm, bph = 0;
    const span = source === 'filename' ? 0.004 : 0.0;
    for (let b = bpm * (1 - span); b <= bpm * (1 + span) + 1e-9; b += 0.05) {
      const r = A.bestPhase(envS, fps, b); if (r.score > bs) { bs = r.score; bb = b; bph = r.phaseSec; }
    }
    bpm = span ? bb : bpm; phase = bph;
  } else {
    bpm = tp.bpm; phase = tp.phaseSec;
    const comb = A.gridStrength(envS, fps, bpm, phase);
    for (const n of LOOP_BARS) {
      const b = n * 240 / D;
      if (Math.abs(b / bpm - 1) < 0.03) {
        const gs = A.gridStrength(envS, fps, b, 0);
        if (gs >= 0.92 * comb) { bpm = b; phase = 0; loopExact = true; }
        break;
      }
    }
  }
  const beat = 60 / bpm;
  phase = C.mod(phase, beat);
  if (phase > beat * 0.85) phase -= beat;                       // just before the first beat
  // which beat of the bar is the downbeat? use harmonic novelty, with a strong preference for the file start
  let down = 0;
  if (!loopExact) {
    const nov = prep.novelty || (prep.novelty = chromaNovelty(prep.chroma)), hop = prep.chroma.hopSec;
    let best = -1;
    for (let j = 0; j < 4; j++) {
      let s = 0, n = 0;
      for (let t = phase + j * beat; t < D - 0.3; t += beat * 4) {
        const i = Math.round(t / hop); let m = 0;
        for (let k = i - 1; k <= i + 1; k++) if (k >= 0 && k < nov.length && nov[k] > m) m = nov[k];
        s += m; n++;
      }
      s = n ? s / n : 0; if (j === phase0(phase, beat) ) s *= 1.25;
      if (s > best) { best = s; down = j; }
    }
  }
  let t0 = phase + down * beat;
  if (Math.abs(t0) < beat * 0.12) t0 = 0;
  if (t0 < 0) t0 = 0;
  return { bpm, source, t0, beat, bar: beat * 4, loopExact, strength: A.gridStrength(envS, fps, bpm, t0) };
}
function phase0(phase, beat) { return phase < beat * 0.2 ? 0 : -1; }

// -------- tiles from audio frames
function audioTiles(prep, grid, sBeat, eBeat, tileBeats, bassTrack, bassTuning) {
  const ch = prep.chroma, hop = ch.hopSec, n = Math.max(1, Math.ceil((eBeat - sBeat) / tileBeats - 1e-6));
  const chroma = new Float32Array(n * 12), level = new Float32Array(n), bass = new Float32Array(n * 12), bassP = new Float32Array(n);
  const refS = [...ch.rms].sort((a, b) => a - b), ref = refS[Math.floor(refS.length * 0.95)] || 1;
  const bt = bassTrack, bhop = bt.hopSec;
  const brs = [...bt.rms].sort((a, b) => a - b), bref = brs[Math.floor(brs.length * 0.95)] || 1;
  for (let m = 0; m < n; m++) {
    const a = grid.t0 + (sBeat + m * tileBeats) * grid.beat, b = a + tileBeats * grid.beat;
    let i0 = Math.ceil(a / hop), i1 = Math.ceil(b / hop) - 1;
    if (i1 < i0) { i0 = i1 = Math.min(ch.nF - 1, Math.max(0, Math.round((a + b) / 2 / hop))); }
    let wsum = 0, rsum = 0, cnt = 0; const acc = new Float64Array(12);
    for (let i = Math.max(0, i0); i <= Math.min(ch.nF - 1, i1); i++) {
      let s = 0; for (let j = 0; j < 12; j++) s += ch.chroma[i * 12 + j];
      rsum += ch.rms[i]; cnt++;
      if (s < 1e-9) continue;
      const w = Math.sqrt(ch.rms[i] + 1e-9);
      for (let j = 0; j < 12; j++) acc[j] += w * ch.chroma[i * 12 + j] / s; wsum += w;
    }
    let nn = 0; for (let j = 0; j < 12; j++) nn += acc[j] * acc[j]; nn = Math.sqrt(nn);
    if (nn > 0) for (let j = 0; j < 12; j++) chroma[m * 12 + j] = acc[j] / nn;
    level[m] = cnt ? rsum / cnt / ref : 0;
    // bass histogram
    const j0 = Math.max(0, Math.ceil(a / bhop)), j1 = Math.min(bt.nF - 1, Math.ceil(b / bhop) - 1);
    let tot = 0, voiced = 0, cntB = 0; const bh = new Float64Array(12);
    for (let j = j0; j <= j1; j++) {
      cntB++;
      if (bt.f0[j] > 0 && bt.clarity[j] >= 0.6 && bt.rms[j] >= 0.08 * bref) {
        const pc = C.mod(Math.round(C.hzToMidi(bt.f0[j]) - bassTuning), 12), w = bt.clarity[j] * bt.rms[j];
        bh[pc] += w; tot += w; voiced++;
      }
    }
    if (tot > 0) for (let q = 0; q < 12; q++) bass[m * 12 + q] = bh[q] / tot;
    bassP[m] = cntB ? voiced / cntB : 0;
  }
  return { n, chroma, level, bass, bassP, tileBeats, sBeat };
}

function chordList(tiles, segs, key, flats) {
  return segs.map((sg) => {
    const s = tiles.sBeat + sg.s * tiles.tileBeats, e = tiles.sBeat + sg.e * tiles.tileBeats;
    const silent = sg.root < 0;
    const lvlC = C.clamp((sg.level - 0.55) / 0.35, 0, 1), mgC = C.clamp(sg.margin / 0.22, 0, 1);
    return { s, e, root: silent ? -1 : sg.root, qi: silent ? 0 : sg.qi, q: silent ? 'N' : H.QUALS[sg.qi].q,
      label: silent ? 'N' : H.nameOf(sg.root, sg.qi, flats), conf: silent ? 1 : 0.5 * lvlC + 0.5 * mgC, level: sg.level, margin: sg.margin };
  });
}

/**
 * ctrl: { bpm, bpmSource, key (override {tonic,mode}), section {s,e} in beats, quantBeats, bass {cutoff,sensitivity,minLenMs}, filename }
 */
function deriveAudio(prep, ctrl) {
  ctrl = ctrl || {};
  const grid = makeGrid(prep, ctrl);
  const D = prep.duration, barSec = grid.bar;
  let nb = (D - grid.t0) / barSec; const nBars = Math.max(1, nb - Math.floor(nb) >= 0.45 ? Math.ceil(nb) : Math.max(1, Math.floor(nb)));
  const totalBeats = nBars * 4;
  const sec = ctrl.section ? { s: Math.max(0, ctrl.section.s), e: Math.min(totalBeats, ctrl.section.e) } : { s: 0, e: totalBeats };
  const tileBeats = Math.max(0.5, ctrl.quantBeats && ctrl.quantBeats > 0.5 ? ctrl.quantBeats : 0.5);
  const bassTrack = A.getBassTrack(prep, 250);
  const tuning = prep.chroma.tuning;
  const tiles = audioTiles(prep, grid, sec.s, sec.e, tileBeats, bassTrack, tuning);
  const hc = ctrl.harm || {};
  const minTiles = Math.max(1, Math.round((hc.minBeats || 1) / tileBeats));
  // pass 1 (no key) -> key -> pass 2 (with key)
  let dec = H.decode(tiles, hc);
  let segs = H.segmentsFromPath(dec, tiles.n, minTiles);
  const chromaSum = new Float64Array(12);
  for (let m = 0; m < tiles.n; m++) for (let j = 0; j < 12; j++) chromaSum[j] += tiles.chroma[m * 12 + j] * Math.min(1, tiles.level[m] * 2);
  const asDur = (sg) => ({ root: sg.root, qi: sg.qi, dur: (sg.e - sg.s) * tileBeats });
  let ranking = H.detectKey(chromaSum, segs.map(asDur));
  let key = ctrl.key ? { tonic: ctrl.key.tonic, mode: ctrl.key.mode, source: ctrl.keySource || 'manual' } : { tonic: ranking[0].tonic, mode: ranking[0].mode, source: 'detected' };
  dec = H.decode(tiles, Object.assign({}, hc, { key }));
  segs = H.segmentsFromPath(dec, tiles.n, minTiles);
  if (!ctrl.key) {            // re-rank with the cleaner chord list
    ranking = H.detectKey(chromaSum, segs.map(asDur));
    key = { tonic: ranking[0].tonic, mode: ranking[0].mode, source: 'detected' };
  }
  const flats = C.keyUsesFlats(key.tonic, key.mode);
  let chords = chordList(tiles, segs, key, flats);
  // trim trailing silence and fix the bar count to the music that is really there
  let nBarsF = nBars, totalF = totalBeats;
  if (!ctrl.section) {
    let lastEnd = 0; for (const c of chords) if (c.root >= 0) lastEnd = c.e;
    if (lastEnd > 0) {
      nBarsF = Math.max(1, Math.min(nBars, Math.round(lastEnd / 4 + 0.1)));
      totalF = nBarsF * 4;
      chords = chords.filter((c) => c.s < totalF - 0.01).map((c) => ({ ...c, e: Math.min(c.e, totalF) }));
    }
  }
  // bass notes
  const bp = ctrl.bass || {};
  const track = A.getBassTrack(prep, bp.cutoff || 250);
  const raw = A.bassNotes(track, { sensitivity: bp.sensitivity, minLenMs: bp.minLenMs }, tuning);
  const bass = raw.map((n) => ({ s: (n.t0 - grid.t0) / grid.beat, e: (n.t1 - grid.t0) / grid.beat, midi: n.midi, conf: n.conf }))
    .filter((n) => n.e > 0 && n.s < totalF);
  return { grid, bpm: grid.bpm, bpmSource: grid.source, t0: grid.t0, nBars: nBarsF, totalBeats: totalF, section: ctrl.section ? sec : { s: 0, e: totalF }, key, keyRanking: ranking.slice(0, 5), flats, chords, bass, tuning, tiles };
}

LD.engine = { parseFilename, makeGrid, audioTiles, deriveAudio, chromaNovelty };
})(typeof LD !== 'undefined' ? LD : (globalThis.LD = globalThis.LD || {}));
