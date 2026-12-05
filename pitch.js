/*
 * Détection de hauteur (algorithme YIN) + détection d'attaque, pour un piano entendu au micro.
 * Utilisable dans le navigateur (window.Pitch) et dans Node (tests).
 */
(function (root) {
  "use strict";

  // Renvoie { freq, clarity } ou null si aucun son périodique net.
  function yin(buf, sampleRate, minFreq = 60, maxFreq = 2200, threshold = 0.15) {
    const maxTau = Math.min(Math.floor(sampleRate / minFreq), Math.floor(buf.length / 2));
    const minTau = Math.max(2, Math.floor(sampleRate / maxFreq));
    const W = buf.length - maxTau;
    const d = new Float32Array(maxTau + 1);
    // fonction de différence
    for (let tau = 1; tau <= maxTau; tau++) {
      let sum = 0;
      for (let i = 0; i < W; i++) {
        const x = buf[i] - buf[i + tau];
        sum += x * x;
      }
      d[tau] = sum;
    }
    // différence normalisée cumulée
    d[0] = 1;
    let running = 0;
    for (let tau = 1; tau <= maxTau; tau++) {
      running += d[tau];
      d[tau] = running ? (d[tau] * tau) / running : 1;
    }
    // premier creux sous le seuil
    let tau = -1;
    for (let t = minTau; t <= maxTau; t++) {
      if (d[t] < threshold) {
        while (t + 1 <= maxTau && d[t + 1] < d[t]) t++;
        tau = t;
        break;
      }
    }
    if (tau < 0) return null;
    // interpolation parabolique
    let better = tau;
    if (tau > 1 && tau < maxTau) {
      const a = d[tau - 1], b = d[tau], c = d[tau + 1];
      const den = a + c - 2 * b;
      if (den) better = tau + (a - c) / (2 * den);
    }
    return { freq: sampleRate / better, clarity: 1 - d[tau] };
  }

  function rms(buf) {
    let s = 0;
    for (let i = 0; i < buf.length; i++) s += buf[i] * buf[i];
    return Math.sqrt(s / buf.length);
  }

  function freqToMidi(f) {
    return 69 + 12 * Math.log2(f / 440);
  }

  /*
   * Suivi en continu : appeler process(buffer) à chaque image.
   * Renvoie { note, cents, rms, onset, stable } :
   *   note   : note MIDI entière entendue (ou null)
   *   stable : la même note a été entendue sur `stableFrames` analyses de suite
   *   onset  : une nouvelle attaque (touche frappée) vient d'être détectée
   */
  class Tracker {
    constructor(sampleRate, opts = {}) {
      this.sr = sampleRate;
      this.gate = opts.gate ?? 0.008;          // niveau minimum (silence en dessous)
      this.stableFrames = opts.stableFrames ?? 2;
      this.minFreq = opts.minFreq ?? 60;        // limiter la plage accélère beaucoup YIN
      this.maxFreq = opts.maxFreq ?? 2200;
      this.hist = [];                           // niveaux des ~120 dernières ms
      this.lastOnset = -1e9;
      this.lastNote = null;
      this.count = 0;
    }

    process(buf, now = Date.now()) {
      const level = rms(buf);
      // Attaque = le niveau saute nettement au-dessus du minimum des ~120 dernières ms.
      // Une note qui résonne ne fait que baisser : elle ne déclenche rien. Anti-rebond 250 ms.
      this.hist.push([now, level]);
      while (this.hist.length && now - this.hist[0][0] > 120) this.hist.shift();
      const recentMin = Math.min(...this.hist.map((h) => h[1]));
      const onset = level > this.gate && level > recentMin * 1.6 && now - this.lastOnset > 250;
      if (onset) this.lastOnset = now;
      if (level < this.gate) {
        this.lastNote = null;
        this.count = 0;
        return { note: null, cents: 0, rms: level, onset: false, stable: false };
      }
      const r = yin(buf, this.sr, this.minFreq, this.maxFreq);
      if (!r || r.clarity < 0.8) {
        return { note: null, cents: 0, rms: level, onset, stable: false };
      }
      const m = freqToMidi(r.freq);
      const note = Math.round(m);
      if (note === this.lastNote) this.count++;
      else { this.lastNote = note; this.count = 1; }
      return { note, cents: Math.round((m - note) * 100), rms: level, onset,
               stable: this.count >= this.stableFrames, freq: r.freq };
    }
  }

  const api = { yin, rms, freqToMidi, Tracker };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.Pitch = api;
})(typeof self !== "undefined" ? self : this);
