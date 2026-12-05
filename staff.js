// Grande portée (clé de sol + clé de fa) dessinée sur un canvas — port de pc/staff.py
"use strict";

const Staff = (() => {
  const LETTER = [0, 0, 1, 1, 2, 3, 3, 4, 4, 5, 5, 6];
  const D_E4 = 30, D_G2 = 18;
  const TREBLE_PATH = [[0.05, 0.25], [-0.25, 0.05], [-0.2, -0.35], [0.25, -0.55], [0.75, -0.25], [0.8, 0.45],
    [0.3, 0.95], [-0.45, 0.9], [-0.9, 0.3], [-0.85, -0.6], [-0.3, -1.4], [0.3, -2.1], [0.6, -2.9],
    [0.55, -3.7], [0.25, -4.1], [-0.05, -3.7], [-0.15, -2.9], [-0.05, -1.5], [0.15, 0.2],
    [0.3, 1.8], [0.25, 2.45], [-0.15, 2.7], [-0.5, 2.5]];
  const BASS_PATH = [[-0.55, 0.0], [-0.45, -0.55], [0.1, -0.95], [0.75, -0.75], [1.05, -0.1], [0.85, 0.8], [0.3, 1.6], [-0.55, 2.35]];

  const diatonic = (n) => (Math.floor(n / 12) - 1) * 7 + LETTER[n % 12];

  function spline(points, samples) {
    const out = [], pts = [points[0], ...points, points[points.length - 1]];
    for (let i = 1; i < pts.length - 2; i++) {
      const [p0, p1, p2, p3] = [pts[i - 1], pts[i], pts[i + 1], pts[i + 2]];
      for (let k = 0; k < samples; k++) {
        const t = k / samples, t2 = t * t, t3 = t2 * t;
        out.push([0, 1].map((j) => 0.5 * (2 * p1[j] + (-p0[j] + p2[j]) * t + (2 * p0[j] - 5 * p1[j] + 4 * p2[j] - p3[j]) * t2
          + (-p0[j] + 3 * p1[j] - 3 * p2[j] + p3[j]) * t3)));
      }
    }
    out.push(points[points.length - 1]);
    return out;
  }
  const TREBLE = spline(TREBLE_PATH, 16), BASS = spline(BASS_PATH, 16);

  class Staff {
    constructor() { this.layout(0, 0, 400, 200, 10); }

    // grande portée centrée verticalement dans le rectangle, interligne s pixels
    layout(x, y, w, h, s) {
      this.s = s;
      const gap = 3.2 * s;
      const top = y + h / 2 - (8 * s + gap) / 2;
      this.yTrebleTop = top;
      this.yTb = top + 4 * s;
      this.yBassTop = this.yTb + gap;
      this.yBb = this.yBassTop + 4 * s;
    }
    yOf(d, clef) { return clef === "treble" ? this.yTb - ((d - D_E4) * this.s) / 2 : this.yBb - ((d - D_G2) * this.s) / 2; }
    static clefFor(note, hand) {
      if (hand === RIGHT) return "treble";
      if (hand === LEFT) return "bass";
      return note >= 60 ? "treble" : "bass";
    }

    drawFrame(g, x0, x1, color, clefs = true) {
      const s = this.s;
      g.strokeStyle = color;
      g.lineWidth = 1;
      g.beginPath();
      for (const top of [this.yTrebleTop, this.yBassTop]) {
        for (let i = 0; i < 5; i++) { const y = Math.round(top + i * s) + 0.5; g.moveTo(x0, y); g.lineTo(x1, y); }
      }
      g.stroke();
      g.lineWidth = 2;
      g.beginPath(); g.moveTo(x0, this.yTrebleTop); g.lineTo(x0, this.yBb); g.stroke();
      if (clefs) {
        this.clef(g, "treble", x0 + 1.5 * s, this.yOf(32, "treble"), color);
        this.clef(g, "bass", x0 + 1.4 * s, this.yOf(24, "bass"), color);
      }
    }

    clef(g, kind, ox, oy, color) {
      const s = this.s, path = kind === "treble" ? TREBLE : BASS, n = path.length;
      g.fillStyle = color;
      g.strokeStyle = color;
      g.lineCap = "round";
      for (let i = 1; i < n; i++) {
        const w = kind === "treble" ? (i > 80 && i < 160 ? 0.26 : 0.15) : 0.34 - (0.26 * i) / n;
        g.lineWidth = Math.max(1, 2 * w * s);
        g.beginPath();
        g.moveTo(ox + path[i - 1][0] * s, oy + path[i - 1][1] * s);
        g.lineTo(ox + path[i][0] * s, oy + path[i][1] * s);
        g.stroke();
      }
      const dot = (x, y, r) => { g.beginPath(); g.arc(ox + x * s, oy + y * s, r * s, 0, Math.PI * 2); g.fill(); };
      if (kind === "treble") dot(-0.45, 2.38, 0.32);
      else { dot(-0.55, 0, 0.36); dot(1.45, -0.5, 0.15); dot(1.45, 0.5, 0.15); }
    }

    drawNote(g, x, note, clef, color, ledgerColor, scale = 1) {
      const s = this.s, d = diatonic(note), y = this.yOf(d, clef);
      const ledgers = [];
      if (clef === "treble") {
        if (d <= 28) for (let l = 28; l >= d; l -= 2) ledgers.push(l);
        else if (d >= 40) for (let l = 40; l <= d; l += 2) ledgers.push(l);
      } else {
        if (d <= 16) for (let l = 16; l >= d; l -= 2) ledgers.push(l);
        else if (d >= 28) for (let l = 28; l <= d; l += 2) ledgers.push(l);
      }
      g.strokeStyle = ledgerColor;
      g.lineWidth = 1;
      g.beginPath();
      for (const l of ledgers) { const ly = Math.round(this.yOf(l, clef)) + 0.5; g.moveTo(x - 0.95 * s * scale, ly); g.lineTo(x + 0.95 * s * scale, ly); }
      g.stroke();
      g.fillStyle = color;
      g.beginPath();
      g.ellipse(x, y, 0.68 * s * scale, 0.49 * s * scale, -0.25, 0, Math.PI * 2);
      g.fill();
      if (BLACK.has(note % 12)) {
        g.font = `700 ${Math.round(1.9 * s * scale)}px ${css("--body") || "sans-serif"}`;
        g.textAlign = "right";
        g.textBaseline = "middle";
        g.fillText("#", x - 0.68 * s * scale - 0.25 * s, y + 0.05 * s);
      }
      return y;
    }
  }
  Staff.diatonic = diatonic;
  return Staff;
})();
