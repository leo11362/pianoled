// Exercice de rythme — port de pc/rhythm.py. Une ligne de figures défile ; l'élève tape chaque note
// au bon moment (n'importe quelle touche du piano, Espace, ou le gros bouton). Décompte de 4 temps.
"use strict";

const COUNT_IN = 4;

class Rhythm {
  constructor(exercise, lesson = null, index = null) {
    this.exercise = exercise; this.lesson = lesson; this.index = index;
    this.bpm = exercise.bpm;
    this.perBar = exercise.beatsPerBar || 4;
    this.tol = (exercise.validation.timingToleranceMs || 180) / 1000;
    this.note = exercise.midiCodes[0][0];
    this.onsets = [];
    let t = 0;
    for (const [dur, rest] of exercise.pattern) { this.onsets.push([t, dur, rest]); t += dur; }
    this.totalBeats = t;
    this.expected = this.onsets.filter((o) => !o[2]).length;
    this.metronome = true;
    this.onNote = (note, vel, on) => { if (on) this.tap(); };
    this.restart();
  }
  get beatS() { return 60 / this.bpm; }

  restart() {
    this.t0 = performance.now() / 1000 + 0.6;
    this.taps = []; this.hit = new Set(); this.extra = 0;
    this.result = null; this.lastClick = -99; this.lit = null; this.offs = [];
    if (this.root) this.render();
  }
  beatNow() { return (performance.now() / 1000 - this.t0) / this.beatS - COUNT_IN; }

  tap() {
    if (this.result) return;
    Sound.ensure();
    const b = this.beatNow();
    if (b < -0.5) return;
    const tolB = this.tol / this.beatS;
    let best = -1;
    this.onsets.forEach(([t, , rest], i) => {
      if (rest || this.hit.has(i) || Math.abs(b - t) > tolB) return;
      if (best < 0 || Math.abs(b - t) < Math.abs(b - this.onsets[best][0])) best = i;
    });
    if (best < 0) { this.extra++; this.taps.push([b, false]); } else { this.hit.add(best); this.taps.push([b, true]); }
  }

  tick() {
    if (!this.root) return;
    this.raf = requestAnimationFrame(() => this.tick());
    if (!this.result) {
      const b = this.beatNow(), whole = b + COUNT_IN >= 0 ? Math.floor(b + COUNT_IN) : -1;
      if (whole !== this.lastClick && whole >= 0 && (this.metronome || whole < COUNT_IN) && b < this.totalBeats) {
        this.lastClick = whole;
        const strong = whole >= COUNT_IN ? (whole - COUNT_IN) % this.perBar === 0 : whole === 0;
        const n = strong ? 96 : 89;
        Sound.on(n, strong ? 70 : 50);
        this.offs.push([performance.now() + 80, n]);
      }
      // LED verte sur la touche au moment de chaque note
      const want = this.onsets.some(([t, , rest]) => !rest && t - 0.15 <= b && b <= t + 0.2);
      if (want !== this.lit) {
        this.lit = want;
        const p = [[HINT_CLEAR, 0, 0]];
        if (want) p.push([HINT, this.note, RIGHT | (3 << 2)]);
        Leds.send(p);
      }
      if (b > this.totalBeats + this.tol / this.beatS + 0.3) this.finish();
      const c = this.root && this.root.querySelector("[data-count]");
      if (c) c.textContent = b < 0 ? String(Math.min(COUNT_IN, Math.max(1, Math.floor(-b) + 1))) : "";
    }
    const now = performance.now();
    this.offs = this.offs.filter(([at, n]) => (at <= now ? (Sound.off(n, 0.05), false) : true));
    this.draw();
  }

  finish() {
    const acc = this.expected ? this.hit.size / (this.expected + this.extra) : 0, stars = starsFor(acc);
    const xp = this.lesson ? Progress.recordStep(this.lesson, this.index, stars) : 0;
    Progress.addTime(this.totalBeats * this.beatS);
    Progress.save();
    this.result = { stars, acc, xp };
    Leds.send([[HINT_CLEAR, 0, 0]]);
    this.render();
  }

  // ------------------------------------------------------------ affichage
  mount(root) {
    this.root = root;
    Input.setVoice(0);
    Input.listeners.add(this.onNote);
    this.onResize = () => this.draw();
    window.addEventListener("resize", this.onResize);
    this.render();
    this.tick();
  }
  leave() {
    cancelAnimationFrame(this.raf);
    Input.listeners.delete(this.onNote);
    window.removeEventListener("resize", this.onResize);
    Leds.send([[HINT_CLEAR, 0, 0]]);
    Sound.allOff();
    this.root = null;
  }
  refresh() { this.render(); }
  onKey(e) { if (e.key === " ") { if (!e.repeat) this.tap(); return true; } return false; }

  render() {
    const r = this.root;
    if (!r) return;
    const ex = this.exercise;
    const title = this.lesson ? `${this.lesson.title} · ${ex.label}` : ex.label;
    r.innerHTML = `<div class="p-head" style="padding-bottom:10px"><div class="p-row">
        <button class="icon-btn" data-back aria-label="Retour">←</button>
        <div class="p-title"><b>${esc(title)}</b><small>${esc(ex.prompt)}</small></div>
        <button class="btn small ${this.metronome ? "" : "sec"}" data-metro>Métronome</button>
        <button class="btn sec small" data-restart>↺ Recommencer</button>
      </div></div>
      <div class="quiz-body rhythm-body">
        <canvas class="rhythm-line"></canvas>
        <div class="rhythm-count" data-count></div>
        <div class="muted">Tempo ${this.bpm} · tape au moment de chaque note</div>
        <button class="tap-pad" data-tap>Tape ici<small>ou Espace, ou une touche du piano</small></button>
        ${this.result ? this.resultHtml() : ""}
      </div>`;
    r.querySelector("[data-back]").onclick = () => Router.closeOverlay();
    r.querySelector("[data-metro]").onclick = () => { this.metronome = !this.metronome; this.render(); };
    r.querySelector("[data-restart]").onclick = () => this.restart();
    r.querySelector("[data-tap]").addEventListener("pointerdown", (e) => { e.preventDefault(); this.tap(); });
    if (this.result) {
      const act = { nextex: () => openLesson(this.lesson, this.index + 1), lesson: () => openLesson(nextLesson(this.lesson)),
        again: () => this.restart(), ret: () => Router.closeOverlay() };
      r.querySelectorAll("[data-r]").forEach((b) => b.onclick = () => act[b.dataset.r]());
    }
    this.draw();
  }

  resultHtml() {
    const { stars: s, acc, xp } = this.result;
    const btns = [];
    if (this.lesson && s && this.index < this.lesson.exercises.length - 1) btns.push(["Exercice suivant", "nextex"]);
    else if (this.lesson && s && nextLesson(this.lesson)) btns.push(["Leçon suivante", "lesson"]);
    btns.push(["Rejouer", "again"], ["Retour", "ret"]);
    return `<div class="result-bg" style="position:fixed"><div class="result">
      <h2>${["Encore un effort", "Réussi !", "Très bien !", "Parfait !"][s]}</h2>
      <div class="big-stars">${[0, 1, 2].map((i) => (i < s ? `<b style="animation-delay:${0.25 * i}s">★</b>` : "★")).join("")}</div>
      <div class="pct">${Math.round(acc * 100)} %</div>
      <div class="small muted">Notes à l'heure ${this.hit.size}/${this.expected} · Frappes en trop ${this.extra}</div>
      ${xp ? `<div class="xp-gain">+${xp} XP</div>` : ""}
      <div class="acts">${btns.map(([l, a], i) => `<button class="btn ${a === "ret" ? "ghost" : i === 0 ? "" : "sec"}" data-r="${a}">${l}</button>`).join("")}</div></div></div>`;
  }

  draw() {
    const cv = this.root && this.root.querySelector(".rhythm-line");
    if (!cv) return;
    const box = cv.getBoundingClientRect(), dpr = Math.min(2, window.devicePixelRatio || 1);
    if (cv.width !== Math.round(box.width * dpr) || cv.height !== Math.round(box.height * dpr)) {
      cv.width = Math.round(box.width * dpr); cv.height = Math.round(box.height * dpr);
    }
    const g = cv.getContext("2d");
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    const W = box.width, H = box.height;
    g.clearRect(0, 0, W, H);
    const ink = css("--staff-ink"), green = css("--green"), red = css("--red"), orange = css("--orange"), accent = css("--accent");
    const x0 = 24, x1 = W - 24, px = (x1 - x0) / this.totalBeats, ly = H * 0.6;
    const sc = clamp(px / 40, 0.55, 1);            // figures plus petites sur téléphone
    g.strokeStyle = ink; g.lineWidth = 2;
    g.beginPath(); g.moveTo(x0, ly); g.lineTo(x1, ly); g.stroke();
    for (let k = 0; k <= this.totalBeats; k += this.perBar) {
      const x = x0 + k * px;
      g.lineWidth = k === 0 || k === this.totalBeats ? 2 : 1;
      g.beginPath(); g.moveTo(x, ly - 36 * sc); g.lineTo(x, ly + 36 * sc); g.stroke();
    }
    const b = this.beatNow(), tolB = this.tol / this.beatS;
    this.onsets.forEach(([t, dur, rest], i) => {
      const col = rest ? css("--faint") : this.hit.has(i) ? green : !this.result && b > t + tolB ? red : this.result && !this.hit.has(i) ? red : ink;
      this.symbol(g, x0 + t * px + 14 * sc, ly, dur, rest, col, sc);
    });
    for (const [tb, ok] of this.taps) {
      g.fillStyle = ok ? green : orange;
      g.beginPath(); g.arc(x0 + tb * px + 14 * sc, 16, 6, 0, Math.PI * 2); g.fill();
    }
    if (!this.result && b > -0.2 && b <= this.totalBeats + 0.5) {
      const x = x0 + Math.max(0, b) * px + 14 * sc;
      g.strokeStyle = accent; g.lineWidth = 3;
      g.beginPath(); g.moveTo(x, 6); g.lineTo(x, H - 6); g.stroke();
    }
  }

  symbol(g, x, y, dur, rest, col, sc) {      // figure simplifiée : tête pleine/vide, hampe, crochet, point
    g.strokeStyle = col; g.fillStyle = col; g.lineWidth = 3 * sc;
    if (rest) {
      if (dur >= 2) g.fillRect(x - 10 * sc, y - (dur >= 4 ? 8 * sc : 0) - 2, 20 * sc, 8 * sc);
      else {
        const pts = [[-4, -22], [5, -12], [-4, -4], [5, 6], [-3, 4], [2, 14]];
        g.beginPath(); pts.forEach(([dx, dy], k) => (k ? g.lineTo : g.moveTo).call(g, x + dx * sc, y + dy * sc)); g.stroke();
      }
      return;
    }
    const dotted = dur === 1.5 || dur === 3, base = dotted ? dur / 1.5 : dur;
    g.beginPath(); g.ellipse(x, y, 11 * sc, 8 * sc, -0.35, 0, Math.PI * 2);
    if (base >= 2) g.stroke(); else g.fill();
    const sx = x + 9 * sc;
    if (base < 4) { g.beginPath(); g.moveTo(sx, y - 2 * sc); g.lineTo(sx, y - 52 * sc); g.stroke(); }
    if (base <= 0.5) { g.beginPath(); g.moveTo(sx, y - 52 * sc); g.lineTo(sx + 14 * sc, y - 36 * sc); g.lineTo(sx + 12 * sc, y - 24 * sc); g.stroke(); }
    if (dotted) { g.beginPath(); g.arc(x + 18 * sc, y, 3 * sc, 0, Math.PI * 2); g.fill(); }
  }
}
