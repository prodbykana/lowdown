/* LOWDOWN MIDI: Standard MIDI File reader/writer and MIDI-source analysis. */
(function (LD) {
'use strict';
const C = LD.core, H = LD.harmony;

function parseMidi(buf) {
  const d = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  const u32 = (o) => ((d[o] << 24) | (d[o + 1] << 16) | (d[o + 2] << 8) | d[o + 3]) >>> 0, u16 = (o) => (d[o] << 8) | d[o + 1];
  const tag = (o) => String.fromCharCode(d[o], d[o + 1], d[o + 2], d[o + 3]);
  if (d.length < 14 || tag(0) !== 'MThd') throw new Error('Not a MIDI file');
  const hl = u32(4), format = u16(8), ntrk = u16(10); let ppq = u16(12);
  if (ppq & 0x8000) ppq = 480;
  let o = 8 + hl; const tempos = [], notes = [], names = [];
  let maxTick = 0;
  for (let t = 0; t < ntrk && o + 8 <= d.length; t++) {
    if (tag(o) !== 'MTrk') break;
    const len = u32(o + 4); let p = o + 8; const end = Math.min(d.length, p + len); o = p + len;
    let tick = 0, run = 0, name = ''; const open = new Map();
    const rv = () => { let v = 0, b; do { b = d[p++]; v = (v << 7) | (b & 127); } while (b & 128 && p < end); return v; };
    while (p < end) {
      tick += rv(); let st = d[p];
      if (st < 0x80) st = run; else { p++; if (st < 0xF0) run = st; }
      if (st === 0xFF) {
        const type = d[p++], l = rv();
        if (type === 0x51 && l === 3) tempos.push({ tick, us: (d[p] << 16) | (d[p + 1] << 8) | d[p + 2] });
        else if (type === 0x03) name = String.fromCharCode.apply(null, d.subarray(p, p + l));
        p += l;
      } else if (st === 0xF0 || st === 0xF7) { p += rv(); }
      else {
        const hi = st & 0xF0, ch = st & 15;
        if (hi === 0xC0 || hi === 0xD0) p += 1;
        else {
          const a = d[p], b = d[p + 1]; p += 2;
          if (hi === 0x90 && b > 0) { const k = ch * 128 + a; if (!open.has(k)) open.set(k, []); open.get(k).push({ tick, vel: b }); }
          else if (hi === 0x80 || (hi === 0x90 && b === 0)) {
            const k = ch * 128 + a, st2 = open.get(k);
            if (st2 && st2.length) { const n = st2.shift(); notes.push({ tick: n.tick, dur: Math.max(1, tick - n.tick), pitch: a, vel: n.vel, ch, track: t }); }
          }
        }
      }
      if (tick > maxTick) maxTick = tick;
    }
    open.forEach((arr, k) => arr.forEach((n) => notes.push({ tick: n.tick, dur: Math.max(1, tick - n.tick), pitch: k % 128, vel: n.vel, ch: (k / 128) | 0, track: t })));
    names.push(name);
  }
  notes.sort((a, b) => a.tick - b.tick || a.pitch - b.pitch);
  tempos.sort((a, b) => a.tick - b.tick);
  let lastEnd = 0; for (const n of notes) lastEnd = Math.max(lastEnd, n.tick + n.dur);
  return { format, ppq, tempos, notes, names, lengthTicks: Math.max(lastEnd, maxTick) };
}

/** notes: [{start,len (beats), pitch, vel, slide}] -> Uint8Array (format 0) */
function writeMidi(notes, bpm, opts) {
  opts = opts || {};
  const ppq = 480, name = opts.name || 'LOWDOWN 808';
  const arr = notes.slice().sort((a, b) => a.start - b.start || a.pitch - b.pitch);
  const ev = [];
  for (let i = 0; i < arr.length; i++) {
    const n = arr[i]; let nx = null;
    for (let j = i + 1; j < arr.length; j++) if (arr[j].start > n.start + 1e-6) { nx = arr[j]; break; }
    const on = Math.round(n.start * ppq);
    let off = Math.max(on + 1, Math.round((n.start + n.len) * ppq));
    if (nx) {
      const nOn = Math.round(nx.start * ppq);
      if (nx.slide) off = Math.max(off, nOn + Math.round(ppq / 16));       // overlap so a mono synth glides
      else if (off >= nOn) off = Math.max(on + 1, nOn - Math.min(6, Math.floor((nOn - on) / 3)));
    }
    ev.push({ t: on, k: 1, p: n.pitch, v: Math.max(1, Math.min(127, Math.round(n.vel || 100))) });
    ev.push({ t: off, k: 0, p: n.pitch, v: 0 });
  }
  ev.sort((a, b) => a.t - b.t || a.k - b.k);
  const bytes = [];
  const vlq = (v) => { const b = [v & 127]; while ((v >>= 7)) b.unshift((v & 127) | 128); return b; };
  const meta = (dt, type, data) => { bytes.push(...vlq(dt), 0xFF, type, ...vlq(data.length), ...data); };
  meta(0, 0x03, Array.from(name, (c) => c.charCodeAt(0) & 127));
  const us = Math.round(60000000 / bpm); meta(0, 0x51, [(us >> 16) & 255, (us >> 8) & 255, us & 255]);
  meta(0, 0x58, [4, 2, 24, 8]);
  let last = 0;
  for (const e of ev) { bytes.push(...vlq(e.t - last), e.k ? 0x90 : 0x80, e.p, e.k ? e.v : 64); last = e.t; }
  meta(0, 0x2F, []);
  const out = new Uint8Array(14 + 8 + bytes.length), dv = new DataView(out.buffer);
  out.set([0x4D, 0x54, 0x68, 0x64], 0); dv.setUint32(4, 6); dv.setUint16(8, 0); dv.setUint16(10, 1); dv.setUint16(12, ppq);
  out.set([0x4D, 0x54, 0x72, 0x6B], 14); dv.setUint32(18, bytes.length); out.set(bytes, 22);
  return out;
}

/** Analyse a parsed MIDI file the same way as audio: key, chord segments, bass line. */
function deriveMidi(m, ctrl) {
  ctrl = ctrl || {};
  const ppq = m.ppq, notes = m.notes.filter((n) => n.ch !== 9).map((n) => ({ s: n.tick / ppq, e: (n.tick + n.dur) / ppq, pitch: n.pitch, vel: n.vel }));
  const bpmFile = m.tempos.length ? 60000000 / m.tempos[0].us : 120;
  const bpm = ctrl.bpm || bpmFile;
  let end = 0; for (const n of notes) end = Math.max(end, n.e);
  const nBars = Math.max(1, Math.ceil(end / 4 - 0.02)), totalBeats = nBars * 4;
  const sec = ctrl.section ? { s: Math.max(0, ctrl.section.s), e: Math.min(totalBeats, ctrl.section.e) } : { s: 0, e: totalBeats };
  const tileBeats = Math.max(0.5, ctrl.quantBeats && ctrl.quantBeats > 0.5 ? ctrl.quantBeats : 0.5);
  const n = Math.max(1, Math.ceil((sec.e - sec.s) / tileBeats - 1e-6));
  const chroma = new Float32Array(n * 12), level = new Float32Array(n), bass = new Float32Array(n * 12), bassP = new Float32Array(n);
  for (let t = 0; t < n; t++) {
    const a = sec.s + t * tileBeats, b = a + tileBeats; const acc = new Float64Array(12); let cover = 0, low = 1e9;
    for (const nt of notes) {
      const ov = Math.min(b, nt.e) - Math.max(a, nt.s); if (ov <= 0) continue;
      const w = ov * Math.sqrt(nt.vel / 127) * (nt.pitch < 48 ? 1.5 : nt.pitch < 60 ? 1.2 : 1);
      acc[nt.pitch % 12] += w; cover += ov; if (nt.pitch < low) low = nt.pitch;
    }
    let nn = 0; for (let j = 0; j < 12; j++) nn += acc[j] * acc[j]; nn = Math.sqrt(nn);
    if (nn > 0) for (let j = 0; j < 12; j++) chroma[t * 12 + j] = acc[j] / nn;
    level[t] = cover > 0 ? 1 : 0;
    if (low < 1e9) {
      let cov = 0; for (const nt of notes) if (nt.pitch === low) cov += Math.max(0, Math.min(b, nt.e) - Math.max(a, nt.s));
      bass[t * 12 + low % 12] = 1; bassP[t] = Math.min(1, cov / tileBeats);
    }
  }
  const tiles = { n, chroma, level, bass, bassP, tileBeats, sBeat: sec.s };
  const hc = ctrl.harm || {}, minTiles = Math.max(1, Math.round((hc.minBeats || 1) / tileBeats));
  let dec = H.decode(tiles, hc), segs = H.segmentsFromPath(dec, n, minTiles);
  const chromaSum = new Float64Array(12);
  for (const nt of notes) { const ov = Math.min(sec.e, nt.e) - Math.max(sec.s, nt.s); if (ov > 0) chromaSum[nt.pitch % 12] += ov * (nt.pitch < 55 ? 1.3 : 1); }
  const asDur = (sg) => ({ root: sg.root, qi: sg.qi, dur: (sg.e - sg.s) * tileBeats });
  let ranking = H.detectKey(chromaSum, segs.map(asDur));
  let key = ctrl.key ? { ...ctrl.key, source: ctrl.keySource || 'manual' } : { tonic: ranking[0].tonic, mode: ranking[0].mode, source: 'detected' };
  dec = H.decode(tiles, Object.assign({}, hc, { key })); segs = H.segmentsFromPath(dec, n, minTiles);
  if (!ctrl.key) { ranking = H.detectKey(chromaSum, segs.map(asDur)); key = { tonic: ranking[0].tonic, mode: ranking[0].mode, source: 'detected' }; }
  const flats = C.keyUsesFlats(key.tonic, key.mode);
  const chords = segs.map((sg) => {
    const silent = sg.root < 0, s = sec.s + sg.s * tileBeats, e = sec.s + sg.e * tileBeats;
    const conf = silent ? 1 : C.clamp(0.5 + sg.margin * 2, 0.3, 1);
    return { s, e, root: silent ? -1 : sg.root, qi: silent ? 0 : sg.qi, q: silent ? 'N' : H.QUALS[sg.qi].q, label: silent ? 'N' : H.nameOf(sg.root, sg.qi, flats), conf, level: sg.level, margin: sg.margin };
  });
  // bass line = lowest note at each onset
  const bassNotes = [];
  const sorted = notes.slice().sort((a, b) => a.s - b.s || a.pitch - b.pitch);
  const lowestOverall = sorted.reduce((m, x) => Math.min(m, x.pitch), 127);
  for (const nt of sorted) {
    const simult = sorted.filter((o) => o !== nt && o.s <= nt.s + 0.06 && o.e > nt.s + 0.06 && o.pitch < nt.pitch);
    if (!simult.length && nt.pitch <= lowestOverall + 19) bassNotes.push({ s: nt.s, e: nt.e, midi: nt.pitch, conf: 1 });
  }
  return { kind: 'midi', bpm, bpmSource: 'detected', t0: 0, nBars, totalBeats, section: ctrl.section ? sec : { s: 0, e: totalBeats }, key, keyRanking: ranking.slice(0, 5), flats, chords,
    bass: bassNotes.filter((b) => b.e > 0 && b.s < totalBeats), notes, grid: { bpm, t0: 0, beat: 60 / bpm, bar: 240 / bpm } };
}

LD.midi = { parseMidi, writeMidi, deriveMidi };
})(typeof LD !== 'undefined' ? LD : (globalThis.LD = globalThis.LD || {}));
