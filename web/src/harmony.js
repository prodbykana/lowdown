/* LOWDOWN harmony: chord templates, Viterbi chord decoding on beat tiles, key detection. */
(function (LD) {
'use strict';
const C = LD.core;

const QUALS = [
  { q: '',     iv: { 0: 1, 4: 0.85, 7: 0.8 },            pen: 0 },
  { q: 'm',    iv: { 0: 1, 3: 0.85, 7: 0.8 },            pen: 0 },
  { q: '7',    iv: { 0: 1, 4: 0.8, 7: 0.7, 10: 0.65 },   pen: 0.035 },
  { q: 'maj7', iv: { 0: 1, 4: 0.8, 7: 0.7, 11: 0.65 },   pen: 0.035 },
  { q: 'm7',   iv: { 0: 1, 3: 0.8, 7: 0.7, 10: 0.65 },   pen: 0.03 },
  { q: 'sus4', iv: { 0: 1, 5: 0.85, 7: 0.8 },             pen: 0.05 },
  { q: 'sus2', iv: { 0: 1, 2: 0.85, 7: 0.8 },             pen: 0.055 },
  { q: 'dim',  iv: { 0: 1, 3: 0.85, 6: 0.85 },            pen: 0.07 },
  { q: '5',    iv: { 0: 1, 7: 0.9 },                      pen: 0.06 },
];
const NQ = QUALS.length, NS = 12 * NQ;   // states: root*NQ + q ; plus 'N' handled apart
const TPL = [];
for (let r = 0; r < 12; r++) for (let qi = 0; qi < NQ; qi++) {
  const t = new Float64Array(12);
  for (const k in QUALS[qi].iv) t[(r + +k) % 12] = QUALS[qi].iv[k];
  let n = 0; for (let i = 0; i < 12; i++) n += t[i] * t[i]; n = Math.sqrt(n);
  for (let i = 0; i < 12; i++) t[i] /= n;
  TPL[r * NQ + qi] = t;
}
const qIndex = (q) => QUALS.findIndex((x) => x.q === q);

// Krumhansl-Kessler / Temperley style key profiles
const PROF_MAJ = [5.0, 2.0, 3.5, 2.0, 4.5, 4.0, 2.0, 4.5, 2.0, 3.5, 1.5, 4.0];
const PROF_MIN = [5.0, 2.0, 3.5, 4.5, 2.0, 4.0, 2.0, 4.5, 3.5, 2.0, 1.5, 4.0];

/** diatonic chord table per mode: [semitones above tonic, accepted qualities] */
const DIA = {
  major: [[0, ['', 'maj7', 'sus2', 'sus4', '5']], [2, ['m', 'm7']], [4, ['m', 'm7']], [5, ['', 'maj7']], [7, ['', '7', 'sus4', '5']], [9, ['m', 'm7']], [11, ['dim']]],
  minor: [[0, ['m', 'm7', '5', 'sus2', 'sus4']], [2, ['dim']], [3, ['', 'maj7']], [5, ['m', 'm7']], [7, ['m', 'm7', '', '7']], [8, ['', 'maj7']], [10, ['', '7']]],
};
const SCALE = { major: [0, 2, 4, 5, 7, 9, 11], minor: [0, 2, 3, 5, 7, 8, 10] };

function keyBonus(key, bonusDia, bonusScale) {
  const out = new Float64Array(NS);
  if (!key) return out;
  const dia = DIA[key.mode], sc = SCALE[key.mode];
  for (let r = 0; r < 12; r++) {
    const rel = C.mod(r - key.tonic, 12);
    for (let qi = 0; qi < NQ; qi++) {
      let v = 0;
      for (const d of dia) if (d[0] === rel && d[1].indexOf(QUALS[qi].q) >= 0) v = bonusDia;
      if (!v && sc.indexOf(rel) >= 0) v = bonusScale;
      out[r * NQ + qi] = v;
    }
  }
  return out;
}

/**
 * tiles: { n, chroma (n*12, L2-normalised), level (n, 0..1 loudness vs reference), bass (n*12, sums to <=1), bassP (n, 0..1) }
 * opts : { key, lambdaRoot, lambdaQual, bassWeight, diaBonus, scaleBonus }
 * returns { path: [{root,q}|null], emit: Float32Array(n*(NS+1)) }
 */
function decode(tiles, opts) {
  opts = opts || {};
  const n = tiles.n, S = NS + 1, NSIL = NS;
  const lamR = opts.lambdaRoot == null ? 0.36 : opts.lambdaRoot, lamQ = opts.lambdaQual == null ? 0.12 : opts.lambdaQual;
  const bw = opts.bassWeight == null ? 0.14 : opts.bassWeight;
  const kb = keyBonus(opts.key, opts.diaBonus == null ? 0.04 : opts.diaBonus, opts.scaleBonus == null ? 0.015 : opts.scaleBonus);
  const emit = new Float32Array(n * S);
  for (let t = 0; t < n; t++) {
    const o = t * 12, lvl = tiles.level[t];
    if (lvl < 0.008) { emit[t * S + NSIL] = 1; continue; }
    emit[t * S + NSIL] = 0.1;
    for (let s = 0; s < NS; s++) {
      const tp = TPL[s]; let d = 0;
      for (let i = 0; i < 12; i++) d += tiles.chroma[o + i] * tp[i];
      const r = (s / NQ) | 0, qi = s % NQ;
      d += kb[s] - QUALS[qi].pen + bw * tiles.bassP[t] * tiles.bass[o + r];
      emit[t * S + s] = d;
    }
  }
  const dp = new Float64Array(S), nd = new Float64Array(S), back = new Int16Array(n * S);
  for (let s = 0; s < S; s++) dp[s] = emit[s];
  for (let t = 1; t < n; t++) {
    let gm = -1e9, gi = 0;
    const bestR = new Float64Array(13).fill(-1e9), bestRi = new Int16Array(13);
    for (let s = 0; s < S; s++) {
      if (dp[s] > gm) { gm = dp[s]; gi = s; }
      const r = s === NSIL ? 12 : (s / NQ) | 0;
      if (dp[s] > bestR[r]) { bestR[r] = dp[s]; bestRi[r] = s; }
    }
    for (let s = 0; s < S; s++) {
      const r = s === NSIL ? 12 : (s / NQ) | 0;
      let bv = dp[s], bi = s;
      const c2 = bestR[r] - (r === 12 ? lamR : lamQ);
      if (c2 > bv) { bv = c2; bi = bestRi[r]; }
      const c3 = gm - lamR;
      if (c3 > bv) { bv = c3; bi = gi; }
      nd[s] = bv + emit[t * S + s]; back[t * S + s] = bi;
    }
    dp.set(nd);
  }
  let s = 0, bv = -1e9; for (let i = 0; i < S; i++) if (dp[i] > bv) { bv = dp[i]; s = i; }
  const states = new Int16Array(n);
  for (let t = n - 1; t >= 0; t--) { states[t] = s; s = back[t * S + s]; }
  return { states, emit, S };
}

/** Collapse decoded states into root-based segments (tile units) and merge segments shorter than minTiles. */
function segmentsFromPath(dec, n, minTiles) {
  const S = dec.S, NSIL = NS;
  const rootOf = (s) => (s === NSIL ? -1 : (s / NQ) | 0);
  let segs = [];
  for (let t = 0; t < n; t++) {
    const r = rootOf(dec.states[t]), l = segs[segs.length - 1];
    if (l && l.root === r) l.e = t + 1; else segs.push({ s: t, e: t + 1, root: r });
  }
  const bestQ = (sg) => {
    if (sg.root < 0) return -1;
    let bq = 0, bs = -1e9;
    for (let qi = 0; qi < NQ; qi++) {
      let acc = 0; for (let t = sg.s; t < sg.e; t++) acc += dec.emit[t * S + sg.root * NQ + qi];
      if (acc > bs) { bs = acc; bq = qi; }
    }
    return bq;
  };
  const affinity = (sg, from, to) => {            // how well segment sg's label explains tiles [from,to)
    if (sg.root < 0) { let a = 0; for (let t = from; t < to; t++) a += dec.emit[t * S + NSIL]; return a; }
    const q = bestQ(sg); let a = 0; for (let t = from; t < to; t++) a += dec.emit[t * S + sg.root * NQ + q]; return a;
  };
  let changed = true;
  while (changed && segs.length > 1) {
    changed = false;
    let idx = -1, len = 1e9;
    for (let i = 0; i < segs.length; i++) { const L = segs[i].e - segs[i].s; if (L < minTiles && L < len) { len = L; idx = i; } }
    if (idx < 0) break;
    const sg = segs[idx], prev = segs[idx - 1], next = segs[idx + 1];
    const ap = prev ? affinity(prev, sg.s, sg.e) : -1e9, an = next ? affinity(next, sg.s, sg.e) : -1e9;
    if (ap >= an) { prev.e = sg.e; segs.splice(idx, 1); } else { next.s = sg.s; segs.splice(idx, 1); }
    for (let i = segs.length - 1; i > 0; i--) if (segs[i].root === segs[i - 1].root) { segs[i - 1].e = segs[i].e; segs.splice(i, 1); }
    changed = true;
  }
  // final labels and confidence
  return segs.map((sg) => {
    const qi = bestQ(sg), len = sg.e - sg.s;
    let lvl = 0, margin = 0;
    for (let t = sg.s; t < sg.e; t++) {
      if (sg.root < 0) { lvl += 1; margin += 1; continue; }
      const mine = dec.emit[t * S + sg.root * NQ + qi]; let other = -1e9;
      for (let s = 0; s < NS; s++) if (((s / NQ) | 0) !== sg.root && dec.emit[t * S + s] > other) other = dec.emit[t * S + s];
      lvl += mine; margin += mine - other;
    }
    return { s: sg.s, e: sg.e, root: sg.root, qi, level: lvl / len, margin: margin / len };
  });
}

// ------------------------------------------------------------------ key detection
function corr(a, b) {
  let ma = 0, mb = 0; for (let i = 0; i < 12; i++) { ma += a[i]; mb += b[i]; } ma /= 12; mb /= 12;
  let n = 0, da = 0, db = 0;
  for (let i = 0; i < 12; i++) { const x = a[i] - ma, y = b[i] - mb; n += x * y; da += x * x; db += y * y; }
  return da > 0 && db > 0 ? n / Math.sqrt(da * db) : 0;
}
/** chromaSum: 12-vector; chords: [{root, qi, dur(beats)}]. Returns ranked keys (best first). Two stages: pick the pitch collection
 *  from chroma, then major vs relative minor from chord function (tonic/dominant evidence), with a mild minor preference. */
function detectKey(chromaSum, chords) {
  const out = [];
  let tot = 0; for (const c of chords) if (c.root >= 0) tot += c.dur;
  for (let tonic = 0; tonic < 12; tonic++) {
    for (const mode of ['major', 'minor']) {
      const prof = mode === 'major' ? PROF_MAJ : PROF_MIN, rot = new Array(12);
      for (let i = 0; i < 12; i++) rot[i] = prof[C.mod(i - tonic, 12)];
      const sc = corr(chromaSum, rot);
      let fit = 0;
      const dia = DIA[mode];
      chords.forEach((c, idx) => {
        if (c.root < 0 || tot <= 0) return;
        const rel = C.mod(c.root - tonic, 12), q = QUALS[c.qi].q;
        let v = -0.25;
        for (const d of dia) if (d[0] === rel) v = d[1].indexOf(q) >= 0 ? 0.55 : 0.2;
        if (rel === 0 && ((mode === 'major' && (q === '' || q === 'maj7' || q === '7' || q === 'sus2' || q === 'sus4' || q === '5')) || (mode === 'minor' && (q === 'm' || q === 'm7' || q === '5' || q === 'sus2' || q === 'sus4')))) v = 1.0;
        else if (rel === 7) v = Math.max(v, 0.7);
        else if (rel === 5) v = Math.max(v, 0.55);
        if (idx === 0 && rel === 0) v += 0.35;
        fit += v * c.dur;
      });
      fit = tot > 0 ? fit / tot : 0;
      out.push({ tonic, mode, corr: sc, fit, score: 0 });
    }
  }
  const get = (t, m) => out.find((k) => k.tonic === t && k.mode === m);
  // stage 1: collection (major tonic c <-> relative minor c+9) by best correlation
  const coll = [];
  for (let c = 0; c < 12; c++) coll.push({ c, s: Math.max(get(c, 'major').corr, get(C.mod(c + 9, 12), 'minor').corr) });
  coll.sort((a, b) => b.s - a.s);
  const top = coll[0].s;
  for (const k of out) {
    const c = k.mode === 'major' ? k.tonic : C.mod(k.tonic - 9, 12);
    const cs = coll.find((x) => x.c === c).s;
    k.score = 0.4 * k.corr + 0.6 * k.fit + (k.mode === 'minor' ? 0.05 : 0) - Math.max(0, top - cs - 0.03) * 2.5;
  }
  out.sort((a, b) => b.score - a.score);
  return out;
}

const nameOf = (root, qi, flats) => C.pcName(root, flats) + QUALS[qi].q;

LD.harmony = { QUALS, NQ, NS, TPL, qIndex, decode, segmentsFromPath, detectKey, keyBonus, nameOf, PROF_MAJ, PROF_MIN, DIA, SCALE, corr };
})(typeof LD !== 'undefined' ? LD : (globalThis.LD = globalThis.LD || {}));
