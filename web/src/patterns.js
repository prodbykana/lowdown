/* LOWDOWN pattern writer: Creative (one note per chord), Complex (genre patterns), Sub (straight sub line). */
(function (LD) {
'use strict';
const C = LD.core;

const GENRES = ['Pop', 'Trap', 'Drill', 'R&B', 'Rage', 'Plugg', 'Detroit', 'Boom Bap'];
const SUBMODES = ['hold', 'bars', 'half', 'beats', 'push'];

// hit = [step(0-15), length(steps), kind, priority(1 core..3 extra), flags]  kinds: R root, 5 fifth, O octave up, L octave down, N next chord root, 3 third, 7 seventh
// flags: 's' may become a slide, 'g' ghost
const MOTIFS = {
  'Trap': {
    cut: 0.12, lenScale: 1,
    bars: [
      [[0, 7, 'R', 1], [7, 2, 'R', 3], [10, 4, 'R', 2], [14, 2, 'N', 3, 's']],
      [[0, 5, 'R', 1], [6, 3, 'R', 3], [10, 6, '5', 2, 's']],
      [[0, 10, 'R', 1], [10, 3, 'R', 2], [13, 3, 'N', 3, 's']],
      [[0, 4, 'R', 1], [4, 2, 'R', 3], [8, 6, 'R', 1], [14, 2, 'O', 3, 's']],
      [[0, 3, 'R', 1], [3, 3, 'R', 2], [6, 4, 'R', 3], [10, 3, 'R', 2], [13, 3, '5', 3, 's']],
    ],
    fills: [[[0, 6, 'R', 1], [8, 2, 'R', 2], [10, 2, 'R', 2], [12, 1, 'R', 3], [13, 1, 'R', 3], [14, 2, 'O', 3, 's']]],
  },
  'Drill': {
    cut: 0.05, lenScale: 1,
    bars: [
      [[0, 3, 'R', 1], [3, 3, 'R', 2], [6, 3, '5', 3, 's'], [9, 3, 'R', 2, 's'], [12, 4, 'R', 1]],
      [[0, 4, 'R', 1], [4, 2, 'R', 3], [6, 4, 'L', 2, 's'], [10, 3, 'R', 2, 's'], [13, 3, '5', 3]],
      [[0, 6, 'R', 1], [6, 3, 'R', 2], [9, 3, 'O', 3, 's'], [12, 4, 'R', 1, 's']],
      [[0, 3, 'R', 1], [3, 3, 'R', 2], [6, 2, 'R', 3], [8, 4, '5', 2, 's'], [12, 4, 'R', 1, 's']],
    ],
    fills: [[[0, 3, 'R', 1], [3, 3, 'R', 2], [6, 3, 'R', 2], [9, 2, 'R', 3], [11, 2, '5', 3, 's'], [13, 3, 'N', 2, 's']]],
  },
  'R&B': {
    cut: 0, lenScale: 1,
    bars: [
      [[0, 10, 'R', 1], [10, 6, '5', 2, 's']],
      [[0, 6, 'R', 1], [6, 6, 'R', 2], [12, 4, '5', 3, 's']],
      [[0, 12, 'R', 1], [12, 2, 'R', 3], [14, 2, 'N', 2, 's']],
      [[0, 8, 'R', 1], [8, 4, '3', 3, 's'], [12, 4, 'R', 2, 's']],
    ],
    fills: [[[0, 8, 'R', 1], [8, 4, 'R', 2], [12, 2, '5', 3], [14, 2, 'N', 2, 's']]],
  },
  'Rage': {
    cut: 0.35, lenScale: 0.85,
    bars: [
      [[0, 2, 'R', 1], [2, 1, 'R', 3], [3, 1, 'R', 3], [4, 2, 'O', 2], [6, 2, 'R', 2], [8, 4, 'R', 1], [12, 1, 'R', 3], [13, 1, 'R', 3], [14, 2, 'O', 2, 's']],
      [[0, 3, 'R', 1], [3, 1, 'O', 3], [4, 3, 'R', 2], [8, 2, 'R', 1], [10, 2, 'R', 3], [12, 4, 'R', 2, 's']],
      [[0, 1, 'R', 1], [1, 1, 'R', 3], [2, 2, 'R', 2], [4, 2, 'O', 3], [6, 2, 'R', 2], [8, 3, 'R', 1], [11, 1, 'R', 3], [12, 2, 'R', 2], [14, 2, 'O', 3]],
    ],
    fills: [[[0, 2, 'R', 1], [2, 2, 'R', 2], [4, 2, 'R', 2], [6, 1, 'R', 3], [7, 1, 'R', 3], [8, 1, 'R', 2], [9, 1, 'R', 3], [10, 1, 'R', 3], [11, 1, 'R', 3], [12, 2, 'R', 2], [14, 2, 'O', 2, 's']]],
  },
  'Plugg': {
    cut: 0.4, lenScale: 0.75,
    bars: [
      [[0, 3, 'R', 1], [6, 2, 'R', 2], [10, 3, 'R', 1], [14, 2, 'R', 3]],
      [[0, 2, 'R', 1], [3, 2, 'R', 3], [8, 3, 'R', 1], [11, 2, 'O', 2], [14, 2, 'R', 3]],
      [[0, 4, 'R', 1], [6, 2, '5', 3], [8, 2, 'R', 1], [12, 3, 'R', 2]],
      [[0, 3, 'R', 1], [4, 2, 'R', 2], [7, 2, 'R', 3], [10, 2, 'R', 1], [13, 3, '5', 3, 's']],
    ],
    fills: [[[0, 3, 'R', 1], [3, 2, 'R', 3], [6, 2, 'R', 2], [9, 2, 'R', 2], [12, 2, 'R', 1], [14, 1, 'R', 3], [15, 1, 'R', 3]]],
  },
  'Detroit': {
    cut: 0.15, lenScale: 0.95,
    bars: [
      [[0, 3, 'R', 1], [3, 3, 'R', 2], [6, 2, 'R', 3], [8, 3, 'R', 1], [11, 3, 'R', 2], [14, 2, 'R', 3, 's']],
      [[0, 3, 'R', 1], [3, 3, 'R', 2], [6, 4, 'R', 1], [10, 3, 'R', 2, 's'], [13, 3, '5', 3]],
      [[0, 2, 'R', 1], [3, 3, 'R', 2], [6, 3, 'R', 3], [9, 3, 'R', 2], [12, 4, 'R', 1, 's']],
    ],
    fills: [[[0, 3, 'R', 1], [3, 3, 'R', 2], [6, 3, 'R', 2], [9, 2, 'R', 3], [11, 2, 'R', 3], [13, 1, 'R', 3], [14, 2, 'N', 2, 's']]],
  },
  'Pop': {
    cut: 0.05, lenScale: 1,
    bars: [
      [[0, 3, 'R', 1], [4, 3, 'R', 2], [8, 3, 'R', 1], [12, 3, 'R', 2]],
      [[0, 6, 'R', 1], [6, 2, 'R', 3], [8, 6, 'R', 1], [14, 2, 'N', 3, 's']],
      [[0, 4, 'R', 1], [4, 4, 'R', 2], [8, 2, 'R', 3], [10, 2, 'R', 2], [12, 4, 'R', 1]],
      [[0, 8, 'R', 1], [8, 4, 'R', 2], [12, 4, '5', 3, 's']],
    ],
    fills: [[[0, 4, 'R', 1], [4, 4, 'R', 2], [8, 3, 'R', 1], [12, 2, 'R', 2], [14, 2, 'N', 3, 's']]],
  },
  'Boom Bap': {
    cut: 0.3, lenScale: 0.8,
    bars: [
      [[0, 3, 'R', 1], [10, 3, 'R', 1]],
      [[0, 4, 'R', 1], [7, 2, 'R', 3], [10, 4, 'R', 1]],
      [[0, 3, 'R', 1], [6, 2, 'R', 3], [8, 2, 'R', 2], [10, 3, 'R', 1], [14, 1, 'R', 3]],
      [[0, 2, 'R', 1], [4, 2, 'R', 3], [10, 3, 'R', 1], [13, 2, '5', 3, 's']],
    ],
    fills: [[[0, 3, 'R', 1], [6, 2, 'R', 2], [10, 3, 'R', 1], [12, 1, 'R', 3], [13, 1, 'R', 3], [14, 2, 'R', 2]]],
  },
};

const mod = C.mod;

/** All placements of pitch class pc inside [low, high]; nearest to `ref` wins (ties go low). */
function placeRoot(pc, ref, low, high) {
  let best = null, bd = 1e9;
  for (let p = low; p <= high; p++) {
    if (mod(p, 12) !== pc) continue;
    const d = Math.abs(p - ref);
    if (d < bd) { bd = d; best = p; }
  }
  if (best === null) {            // window narrower than an octave: fold to the closest pitch
    const c = (low + high) / 2; best = pc + 12 * Math.round((c - pc) / 12);
  }
  return best;
}
function placements(pc, low, high) {
  const out = []; for (let p = low; p <= high; p++) if (mod(p, 12) === pc) out.push(p);
  if (!out.length) out.push(placeRoot(pc, (low + high) / 2, low, high));
  return out;
}

function sectionChords(ctx) {
  const sec = ctx.section || { s: 0, e: ctx.totalBeats };
  const out = [];
  for (const c of ctx.chords) {
    const s = Math.max(c.s, sec.s), e = Math.min(c.e, sec.e);
    if (e - s > 1e-6) out.push({ ...c, s, e });
  }
  return { sec, chords: out };
}

/** Assign a pitch to every chord: first near the window centre, then nearest to the previous one. `rng` adds octave variety. */
function assignRoots(chords, win, rng) {
  const centre = (win.low + win.high) / 2; let prev = null;
  for (const c of chords) {
    if (c.root < 0) { c.pitch = null; continue; }
    const opts = placements(c.root, win.low, win.high);
    let p;
    if (rng && opts.length > 1 && rng() < 0.6) p = opts[Math.floor(rng() * opts.length)];
    else p = placeRoot(c.root, prev == null ? centre : prev, win.low, win.high);
    c.pitch = p; prev = p;
  }
}

function mkNote(s, len, pitch, vel, extra) { return Object.assign({ start: s, len, pitch, vel: Math.round(vel), slide: false, conf: 1, check: false }, extra || {}); }

// ------------------------------------------------------------------ CREATIVE
function creative(ctx, st, win, rng) {
  const { sec, chords } = sectionChords(ctx);
  const notes = [];
  if (st.follow === 'bass' && ctx.bass && ctx.bass.length) {
    const qb = ctx.quantBeats || 0;
    let line = ctx.bass.filter((b) => b.e > sec.s && b.s < sec.e).map((b) => ({ s: Math.max(b.s, sec.s), e: Math.min(b.e, sec.e), midi: b.midi, conf: b.conf }));
    const cover = line.reduce((a, b) => a + (b.e - b.s), 0) / Math.max(1e-6, sec.e - sec.s);
    if (line.length && cover > 0.12) {
      if (qb > 0) line = line.map((b) => { const s = Math.round(b.s / qb) * qb; let e = Math.round(b.e / qb) * qb; if (e <= s) e = s + qb; return { ...b, s, e }; });
      for (let i = 0; i < line.length - 1; i++) if (line[i].e > line[i + 1].s) line[i].e = Math.max(line[i].s + 0.125, line[i + 1].s);
      // choose the octave shift that keeps most notes in the window, then fold the rest
      let bestShift = 0, bestOut = 1e9;
      for (let k = -8; k <= 8; k++) {
        let out = 0; for (const b of line) { const p = b.midi + 12 * k; if (p < win.low || p > win.high) out++; }
        if (out < bestOut || (out === bestOut && Math.abs(k) < Math.abs(bestShift))) { bestOut = out; bestShift = k; }
      }
      for (const b of line) {
        let p = b.midi + 12 * bestShift;
        if (p < win.low || p > win.high) p = placeRoot(mod(p, 12), (win.low + win.high) / 2, win.low, win.high);
        notes.push(mkNote(b.s, b.e - b.s, p, 104, { conf: b.conf, check: b.conf < 0.72 }));
      }
      return notes;
    }
    st._fallback = true;
  }
  assignRoots(chords, win, st.seed > 0 ? rng : null);
  for (const c of chords) if (c.root >= 0) notes.push(mkNote(c.s, c.e - c.s, c.pitch, 108, { conf: c.conf, check: c.conf < 0.55 }));
  return notes;
}

// ------------------------------------------------------------------ SUB
function sub(ctx, st, win, rng) {
  const { sec, chords } = sectionChords(ctx);
  assignRoots(chords, win, st.seed > 0 ? rng : null);
  const mode = st.sub || 'hold', notes = [];
  const step = mode === 'bars' ? 4 : mode === 'half' ? 2 : mode === 'beats' ? 1 : 0;
  chords.forEach((c, i) => {
    if (c.root < 0) return;
    let s = c.s, e = c.e;
    if (mode === 'push' && i > 0 && chords[i - 1].root >= 0 && s - 0.5 >= sec.s) s -= 0.5;
    if (!step) { notes.push(mkNote(s, e - s, c.pitch, 100, { conf: c.conf, check: c.conf < 0.55 })); return; }
    let a = s;
    while (a < e - 1e-6) {
      let b = Math.min(e, (Math.floor(a / step + 1e-6) + 1) * step);
      if (e - b < 0.4) b = e;                              // no tiny leftover piece
      notes.push(mkNote(a, b - a, c.pitch, a === s ? 104 : 94, { conf: c.conf, check: c.conf < 0.55 }));
      a = b;
    }
  });
  if (mode === 'push') for (let i = 0; i < notes.length - 1; i++) if (notes[i].start + notes[i].len > notes[i + 1].start) notes[i].len = notes[i + 1].start - notes[i].start;
  return notes;
}

// ------------------------------------------------------------------ COMPLEX
function complex(ctx, st, win, rng) {
  const { sec, chords } = sectionChords(ctx);
  assignRoots(chords, win, null);
  const lib = MOTIFS[st.genre] || MOTIFS['Trap'];
  const density = C.clamp(st.density == null ? 0.5 : st.density, 0, 1), bounce = C.clamp(st.bounce == null ? 0.5 : st.bounce, 0, 1), slideAmt = C.clamp(st.slide == null ? 0.4 : st.slide, 0, 1);
  const chordAt = (t) => chords.findIndex((c) => t >= c.s - 1e-6 && t < c.e - 1e-6);
  const nextRoot = (ci) => { for (let k = 1; k <= chords.length; k++) { const c = chords[(ci + k) % chords.length]; if (c.root >= 0) return c; } return chords[ci]; };
  const top5 = win.high, topO = win.high;   // everything stays inside the visible range
  const pitchFor = (ci, kind) => {
    const c = chords[ci], base = c.pitch; const minor = c.qi === 1 || c.qi === 4 || c.qi === 7;
    switch (kind) {
      case '5': return base + 7 <= top5 ? base + 7 : (base - 5 >= win.low ? base - 5 : base);
      case 'O': return base + 12 <= topO ? base + 12 : (base - 12 >= win.low ? base - 12 : base);
      case 'L': return base - 12 >= win.low ? base - 12 : base;
      case 'N': { const n = nextRoot(ci); return n.pitch == null ? base : placeRoot(n.root, base, win.low, win.high); }
      case '3': { const p = base + (minor ? 3 : 4); return p <= top5 ? p : base; }
      case '7': { const p = base + 10; return p <= top5 ? p : base; }
      default: return base;
    }
  };
  const firstBar = Math.floor(sec.s / 4 + 1e-6), lastBar = Math.ceil(sec.e / 4 - 1e-6);
  const nm = lib.bars.length;
  const A = st.seed > 0 ? Math.floor(rng() * nm) : 0;
  let Bi = st.seed > 0 ? Math.floor(rng() * nm) : 1 % nm; if (nm > 1 && Bi === A) Bi = (A + 1) % nm;
  const thr = 1 + density * 3.2;
  const raw = [];
  for (let bar = firstBar; bar < lastBar; bar++) {
    const ph = (bar - firstBar) % 4, B0 = bar * 4;
    let motif;
    if (ph === 3 && (st.seed === 0 ? true : rng() < 0.7) && lib.fills.length && (lastBar - firstBar) > 1) motif = lib.fills[st.seed > 0 ? Math.floor(rng() * lib.fills.length) : 0];
    else if (ph === 1 || ph === 3) motif = lib.bars[st.seed > 0 && rng() < 0.35 ? A : Bi];
    else motif = lib.bars[A];
    let hits = motif.filter((h) => h[3] <= thr + 1e-9).map((h) => ({ step: h[0], len: h[1], kind: h[2], pri: h[3], slideOk: (h[4] || '').indexOf('s') >= 0, ghost: false, cutOk: true }));
    if (!hits.length) hits = [{ step: 0, len: 6, kind: 'R', pri: 1, slideOk: false, ghost: false, cutOk: true }];
    // bounce: nudge off-anchor hits by a sixteenth
    for (const h of hits) {
      if (h.step === 0) continue;
      if (rng() < bounce * 0.55) {
        const dir = (h.step % 2 === 0) ? (rng() < 0.5 ? -1 : 1) : (rng() < 0.5 ? -1 : 1);
        const ns = h.step + dir;
        if (ns > 0 && ns < 16 && !hits.some((o) => o !== h && o.step === ns)) { const end = h.step + h.len; h.step = ns; h.len = Math.max(1, end - ns); }
      }
    }
    // ghosts at high density
    if (density > 0.7) {
      let added = 0;
      for (let s = 1; s < 16 && added < 3; s += 2) {
        if (hits.some((h) => s >= h.step && s < h.step + h.len + 1)) continue;
        if (rng() < (density - 0.7) * 0.9) { hits.push({ step: s, len: 1, kind: 'R', pri: 3, slideOk: false, ghost: true, cutOk: false }); added++; }
      }
    }
    hits.sort((a, b) => a.step - b.step);
    for (const h of hits) {
      const t = B0 + h.step * 0.25;
      if (t < sec.s - 1e-6 || t >= sec.e - 1e-6) continue;
      raw.push({ t, len: h.len * 0.25 * (lib.lenScale || 1), kind: h.kind, pri: h.pri, slide: false, slideOk: h.slideOk, ghost: h.ghost, bar });
    }
  }
  // chord changes always get a hit; hits are cut at chord boundaries
  for (let i = 0; i < chords.length; i++) {
    const c = chords[i]; if (c.root < 0) continue;
    if (c.s > sec.s + 1e-6 && !raw.some((h) => Math.abs(h.t - c.s) < 0.26 && chordAt(h.t) === i)) raw.push({ t: c.s, len: Math.min(2, c.e - c.s), kind: 'R', pri: 1, slide: false, slideOk: false, ghost: false, forced: true });
  }
  raw.sort((a, b) => a.t - b.t);
  const notes = [];
  for (let i = 0; i < raw.length; i++) {
    const h = raw[i]; const ci = chordAt(h.t); if (ci < 0 || chords[ci].root < 0) continue;
    const c = chords[ci];
    let isSlide = false;
    if (h.slideOk && notes.length && rng() < Math.min(1, slideAmt * 1.3)) isSlide = true;
    else if (!h.slideOk && !h.ghost && notes.length && h.kind === 'R' && slideAmt > 0.6 && rng() < (slideAmt - 0.6) * 0.5 && h.t - (notes[notes.length - 1].start + notes[notes.length - 1].len) < 0.01) isSlide = true;
    let kind = h.kind;
    if (isSlide && kind === 'R') kind = ['5', 'O', 'L', '3'][Math.floor(rng() * 4)];
    if (!isSlide && h.slideOk && (kind === '5' || kind === 'O' || kind === 'N' || kind === '3')) kind = h.kind;   // stays a plain jump
    let pitch = pitchFor(ci, kind);
    let len = h.len;
    if (rng() < (lib.cut || 0) && !h.forced && h.pri > 1) len = Math.max(0.25, len - 0.25);
    const end = Math.min(h.t + len, c.e, sec.e);
    if (end - h.t < 0.1) continue;
    const vel = h.ghost ? 62 + rng() * 10 : h.pri === 1 ? 110 + rng() * 8 : h.pri === 2 ? 98 + rng() * 8 : 88 + rng() * 8;
    const prev = notes[notes.length - 1];
    if (isSlide && prev && pitch === prev.pitch) isSlide = false;
    notes.push(mkNote(h.t, end - h.t, pitch, vel, { slide: isSlide }));
  }
  // mono clean-up: a hit ends when the next begins; slides overlap their predecessor slightly
  for (let i = 0; i < notes.length - 1; i++) {
    const a = notes[i], b = notes[i + 1];
    if (b.slide) { a.len = Math.max(a.len, b.start - a.start + 0.0625); if (a.len > (b.start - a.start) + 0.0625) a.len = b.start - a.start + 0.0625; }
    else if (a.start + a.len > b.start) a.len = Math.max(0.0625, b.start - a.start);
  }
  if (notes.length && notes[0].slide) notes[0].slide = false;
  return notes;
}

/** Main entry. ctx: {chords,bass,totalBeats,section,quantBeats}; st: style; win: {low,high} */
function generate(ctx, st, win) {
  const rng = C.mulberry32((st.seed || 0) * 7919 + 17 + (st.mode === 'complex' ? 101 : 0));
  st = Object.assign({}, st); st._fallback = false;
  let notes;
  if (st.mode === 'complex') notes = complex(ctx, st, win, rng);
  else if (st.mode === 'sub') notes = sub(ctx, st, win, rng);
  else notes = creative(ctx, st, win, rng);
  notes.sort((a, b) => a.start - b.start);
  return { notes, fallback: st._fallback };
}

LD.patterns = { GENRES, SUBMODES, MOTIFS, generate, placeRoot, placements };
})(typeof LD !== 'undefined' ? LD : (globalThis.LD = globalThis.LD || {}));
