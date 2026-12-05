/*
 * Lecture d'un fichier MIDI standard (format 0 ou 1) -> liste de notes
 * [début (s), durée (s), note, main], comme songs.js.
 * Mains : 1re piste avec des notes = main droite, 2e = main gauche ; une seule piste -> partage au Do central.
 */
(function (root) {
  "use strict";
  const LEFT = 1, RIGHT = 2;

  function parseMidi(buffer, low = 36, high = 96) {
    const d = new DataView(buffer);
    let p = 0;
    const str = (n) => { let s = ""; for (let i = 0; i < n; i++) s += String.fromCharCode(d.getUint8(p + i)); p += n; return s; };
    const u32 = () => { const v = d.getUint32(p); p += 4; return v; };
    const u16 = () => { const v = d.getUint16(p); p += 2; return v; };
    if (str(4) !== "MThd") throw new Error("Ce n'est pas un fichier MIDI");
    const hlen = u32();
    u16();                       // format
    const ntracks = u16();
    const division = u16();
    p = 8 + hlen;
    if (division & 0x8000) throw new Error("Fichier MIDI en temps SMPTE non pris en charge");

    const tempos = [[0, 500000]];          // [tick, µs par noire]
    const tracks = [];
    for (let t = 0; t < ntracks && p < d.byteLength; t++) {
      if (str(4) !== "MTrk") break;
      const end = u32() + p;
      let tick = 0, status = 0;
      const open = {}, notes = [];
      const vlq = () => { let v = 0, b; do { b = d.getUint8(p++); v = (v << 7) | (b & 0x7f); } while (b & 0x80); return v; };
      while (p < end) {
        tick += vlq();
        let b = d.getUint8(p);
        if (b & 0x80) { status = b; p++; } else if (!status) break;
        const type = status & 0xf0;
        if (status === 0xff) {
          const meta = d.getUint8(p++), len = vlq();
          if (meta === 0x51 && len === 3) tempos.push([tick, (d.getUint8(p) << 16) | (d.getUint8(p + 1) << 8) | d.getUint8(p + 2)]);
          p += len;
          status = 0;
        } else if (status === 0xf0 || status === 0xf7) {
          p += vlq();
          status = 0;
        } else if (type === 0x90 || type === 0x80) {
          const note = d.getUint8(p++), vel = d.getUint8(p++);
          const key = (status & 0x0f) * 128 + note;
          if (type === 0x90 && vel > 0) {
            (open[key] = open[key] || []).push(tick);
          } else if (open[key] && open[key].length) {
            const start = open[key].shift();
            notes.push([start, tick, note, status & 0x0f]);
          }
        } else if (type === 0xc0 || type === 0xd0) {
          p += 1;
        } else {
          p += 2;
        }
      }
      p = end;
      tracks.push(notes.filter((n) => n[3] !== 9));     // canal 10 = batterie : ignoré
    }

    // ticks -> secondes avec la carte des tempos
    tempos.sort((a, b) => a[0] - b[0]);
    const seg = [];
    let sec = 0;
    for (let i = 0; i < tempos.length; i++) {
      const [tick, us] = tempos[i];
      if (i > 0) { const [pt, pus] = tempos[i - 1]; sec += ((tick - pt) * pus) / 1e6 / division; }
      seg.push([tick, sec, us]);
    }
    const toSec = (tick) => {
      let s = seg[0];
      for (const x of seg) { if (x[0] <= tick) s = x; else break; }
      return s[1] + ((tick - s[0]) * s[2]) / 1e6 / division;
    };

    const withNotes = tracks.filter((t) => t.length);
    const out = [];
    withNotes.forEach((track, ti) => {
      for (const [a, b, note0] of track) {
        let note = note0;
        while (note < low) note += 12;
        while (note > high) note -= 12;
        const hand = withNotes.length >= 2 ? (ti === 0 ? RIGHT : ti === 1 ? LEFT : (note >= 60 ? RIGHT : LEFT))
                                           : (note >= 60 ? RIGHT : LEFT);
        const start = toSec(a);
        out.push([+start.toFixed(3), +Math.max(0.05, toSec(b) - start).toFixed(3), note, hand]);
      }
    });
    out.sort((x, y) => x[0] - y[0] || x[2] - y[2]);
    if (!out.length) throw new Error("Aucune note dans ce fichier");
    const t0 = out[0][0];
    for (const n of out) n[0] = +(n[0] - t0).toFixed(3);
    return out;
  }

  const api = { parseMidi };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.Midi = api;
})(typeof self !== "undefined" ? self : this);
