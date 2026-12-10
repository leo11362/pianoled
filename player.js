// Lecteur : notes qui tombent + partition qui défile + clavier, synchronisés avec le ruban LED.
// Port de pc/player.py — modes Attente / En rythme / Écoute, étapes guidées, jeu libre, boucle, recherche.
"use strict";

const PHASE_RED = 1, PHASE_ORANGE = 2, PHASE_GREEN = 3;
const HANDS_SET = { R: [RIGHT], L: [LEFT], RL: [LEFT, RIGHT] };
const MODES = ["wait", "rhythm", "listen"];
const VISIBLE_S = 3.0, STAFF_AHEAD_S = 4.0, CHORD_WINDOW_S = 0.06, EARLY_TOLERANCE_S = 0.35, RHYTHM_TOL_S = 0.25, LEADIN_S = 3.0;
const BLACK_SHIFT = { 1: -0.12, 3: 0.12, 6: -0.12, 8: 0.0, 10: 0.12 };

function bisectLeft(a, x) { let lo = 0, hi = a.length; while (lo < hi) { const m = (lo + hi) >> 1; if (a[m] < x) lo = m + 1; else hi = m; } return lo; }
function bisectRight(a, x) { let lo = 0, hi = a.length; while (lo < hi) { const m = (lo + hi) >> 1; if (a[m] <= x) lo = m + 1; else hi = m; } return lo; }
function shade(hex, f) {      // assombrit (f < 1) ou éclaircit (f > 1) une couleur #rrggbb
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  const out = c.map((v) => Math.round(f <= 1 ? v * f : v + (255 - v) * (f - 1)));
  return `rgb(${out.map((v) => clamp(v, 0, 255)).join(",")})`;
}

const REPEAT_GAP_S = 0.35;   // même touche rejouée moins de 0,35 s après la précédente = note répétée

class Player {
  constructor(song, steps, stepIdx = 0, { lesson = null, free = false, exIndex = null } = {}) {
    this.song = song; this.steps = steps; this.stepIdx = stepIdx; this.lesson = lesson; this.free = free; this.exIndex = exIndex;
    this.notes = song.notes.map(([s, d, n, h, f]) => ({ start: s, end: s + d, note: n, hand: h || RIGHT, finger: f || 0, vel: 84 }))
      .sort((a, b) => a.start - b.start || a.note - b.note);
    this.starts = this.notes.map((n) => n.start);
    this.maxDur = Math.max(1, ...this.notes.map((n) => n.end - n.start));
    this.songEnd = Math.max(0, ...this.notes.map((n) => n.end));
    const evs = [];
    this.notes.forEach((n) => { evs.push([n.start, 1, n]); evs.push([n.end, 0, n]); });
    evs.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    this.events = evs; this.evTimes = evs.map((e) => e[0]);
    this.viewStaff = Progress.settings.view_staff;
    this.loopA = this.loopB = null;
    this.pending = new Map(); this.pendingStarts = new Set(); this.passedGroups = new Set();
    this.pressed = new Set(); this.pressTime = {}; this.flash = {};
    this.particles = []; this.sentHints = {}; this.phases = new Map();
    this.pressT = {}; this.phaseStart = new Map(); this.ledFreed = {};
    // notes répétées (même touche juste après la précédente) : la LED clignote tant qu'on n'a pas rejoué
    this.repeats = new Set();
    const lastEnd = {};
    for (const n of this.notes) {
      const k = n.note + "/" + n.hand;
      if (n.start - (lastEnd[k] ?? -9) <= REPEAT_GAP_S) this.repeats.add(n.note + "@" + n.start);
      lastEnd[k] = Math.max(n.end, lastEnd[k] ?? -9);
    }
    this.result = null; this.t = -LEADIN_S; this.playing = false;
    this.onNote = this.onNote.bind(this);
    this.applyStep();
  }

  get step() { return this.steps[this.stepIdx]; }
  get learned() { return HANDS_SET[this.handsKey]; }
  isLearned(h) { return this.learned.includes(h); }

  applyStep() { const s = this.step; this.handsKey = s.hands; this.tempo = s.tempo; this.mode = s.mode; this.restart(); }
  restart() {
    this.good = this.wrong = this.missed = this.combo = this.bestCombo = 0;
    this.hit = new Set();
    this.result = null;
    this.seek(this.loopA !== null ? this.loopA : -LEADIN_S);
    this.playing = true;
    if (this.root) { this.renderHead(); this.renderResult(); }
  }
  seek(t) {
    this.t = clamp(t, -LEADIN_S, this.songEnd);
    this.evIdx = bisectLeft(this.evTimes, this.t);
    this.missIdx = bisectLeft(this.starts, this.t);
    this.pending.clear();
    this.pendingStarts = new Set();
    this.passedGroups = new Set(this.notes.filter((n) => n.start < this.t - 1e-6).map((n) => n.start));
    Sound.allOff();
  }
  togglePlay() {
    if (this.result) { this.restart(); return; }
    this.playing = !this.playing;
    if (!this.playing) Sound.allOff();
    this.renderHead();
  }
  cycleMode() { this.mode = MODES[(MODES.indexOf(this.mode) + 1) % 3]; this.restart(); }
  cycleHands() { const o = ["RL", "R", "L"]; this.handsKey = o[(o.indexOf(this.handsKey) + 1) % 3]; this.restart(); }
  changeTempo(d) { this.tempo = +clamp(this.tempo + d, 0.25, 1.5).toFixed(2); this.renderHead(); }
  cycleLoop() {
    if (this.loopA === null) this.loopA = Math.max(0, this.t);
    else if (this.loopB === null) { if (this.t > this.loopA + 0.5) { this.loopB = this.t; this.seek(this.loopA); } }
    else this.loopA = this.loopB = null;
    this.renderHead();
  }
  toggleStaff() { this.viewStaff = !this.viewStaff; Progress.set("view_staff", this.viewStaff); this.layout(); this.renderHead(); }

  // ================================================================ moteur
  update(dt) {
    if (this.playing && !this.result) {
      this.advance(dt);
      if (this.t > 0) Progress.addTime(dt);
    }
    this.updateParticles(dt);
    this.updateHints();
  }

  advance(dt) {
    if (this.pending.size) {
      if ([...this.pending.values()].every(Boolean)) {
        this.pendingStarts.forEach((s) => this.passedGroups.add(s));
        this.pending.clear();
      } else return;                         // on attend la bonne note
    }
    let newT = this.t + dt * this.tempo;
    if (this.mode === "wait") {
      let i = bisectRight(this.starts, this.t - 1e-6);
      while (i < this.notes.length && this.notes[i].start <= newT) {
        const n = this.notes[i];
        if (this.isLearned(n.hand) && !this.passedGroups.has(n.start)) {
          const now = performance.now() / 1000;
          this.pendingStarts = new Set();
          for (let k = i; k < this.notes.length; k++) {
            const m = this.notes[k];
            if (m.start - n.start > CHORD_WINDOW_S) break;
            if (!this.isLearned(m.hand)) continue;
            this.pendingStarts.add(m.start);
            const early = now - (this.pressTime[m.note] ?? -9) < EARLY_TOLERANCE_S;
            if (early && !this.pending.get(m.note)) this.good1(m.note, m.hand);
            this.pending.set(m.note, this.pending.get(m.note) || early);
          }
          newT = n.start;
          break;
        }
        i++;
      }
    }
    const accomp = Progress.settings.accomp;
    while (this.evIdx < this.events.length && this.evTimes[this.evIdx] <= newT) {
      const [, on, n] = this.events[this.evIdx++];
      const learned = this.isLearned(n.hand);
      if (this.mode === "listen" || (!learned && accomp)) {
        if (on) Sound.on(n.note, n.vel); else Sound.off(n.note);
        if (on && learned) this.burst(n.note, this.handColor(n.hand));
      }
    }
    this.t = newT;
    if (this.mode === "rhythm") {
      const tol = RHYTHM_TOL_S * this.tempo;
      while (this.missIdx < this.notes.length && this.notes[this.missIdx].start < this.t - tol) {
        const n = this.notes[this.missIdx];
        if (this.isLearned(n.hand) && !this.hit.has(this.missIdx)) { this.missed++; this.combo = 0; }
        this.missIdx++;
      }
    }
    if (this.loopB !== null && this.t >= this.loopB) this.seek(this.loopA);
    else if (this.t >= this.songEnd && !this.pending.size) this.finish();
  }

  good1(note, hand) {
    this.good++; this.combo++; this.bestCombo = Math.max(this.bestCombo, this.combo);
    this.burst(note, this.handColor(hand), 14);
    if (this.lesson) Progress.noteError(note, -1);
  }
  bad(note) {
    this.wrong++; this.combo = 0; this.flash[note] = performance.now() + 350;
    if (this.lesson) for (const [n, played] of this.pending) if (!played) Progress.noteError(n);    // la note attendue est à revoir
  }

  window(ahead) {
    const lo = bisectLeft(this.starts, this.t - this.maxDur), hi = bisectRight(this.starts, this.t + ahead);
    return this.notes.slice(lo, hi);
  }

  // au micro, une note juste à une autre octave peut compter (réglage « Octave libre »)
  matchOctave(note, candidates) {
    if (!Progress.settings.octave_ok) return note;
    if (candidates.includes(note)) return note;
    const same = candidates.filter((c) => c % 12 === note % 12);
    return same.length ? same.sort((a, b) => Math.abs(a - note) - Math.abs(b - note))[0] : note;
  }

  onNote(note, vel, on, source) {
    if (!on) { this.pressed.delete(note); return; }
    const now = performance.now() / 1000;
    if (source === "mic") {
      const cands = [...this.pending.keys(), ...this.window(EARLY_TOLERANCE_S * this.tempo + 0.3).filter((n) => this.isLearned(n.hand) && n.end > this.t).map((n) => n.note)];
      note = this.matchOctave(note, cands);
      setTimeout(() => this.pressed.delete(note), 220);
    }
    this.pressed.add(note);
    this.pressTime[note] = now;
    this.pressT[note] = this.t;
    delete this.ledFreed[note];
    if (this.result || !this.playing || this.mode === "listen" || this.t < -0.5) return;
    if (this.mode === "wait") {
      if (this.pending.has(note)) {
        if (!this.pending.get(note)) {
          this.pending.set(note, true);
          const n = this.window(0.2).find((m) => m.note === note);
          this.good1(note, n ? n.hand : RIGHT);
        }
        return;
      }
      const tol = EARLY_TOLERANCE_S * this.tempo;
      const soon = this.window(tol + 0.1).some((n) => n.note === note && this.isLearned(n.hand) && n.start - this.t >= 0 && n.start - this.t <= tol);
      const sounding = this.window(0).some((n) => n.note === note && n.start <= this.t && this.t < n.end);
      if (!soon && !sounding) this.bad(note);
    } else {
      const tol = RHYTHM_TOL_S * this.tempo;
      const lo = bisectLeft(this.starts, this.t - tol), hi = bisectRight(this.starts, this.t + tol);
      for (let i = lo; i < hi; i++) {
        const n = this.notes[i];
        if (n.note === note && this.isLearned(n.hand) && !this.hit.has(i)) { this.hit.add(i); this.good1(note, n.hand); return; }
      }
      this.bad(note);
    }
  }

  accuracy() { const tot = this.good + this.wrong + this.missed; return tot ? this.good / tot : 0; }

  finish() {
    this.playing = false;
    Sound.allOff();
    if (this.mode === "listen") { this.result = { stars: null, acc: null }; }
    else {
      const acc = this.accuracy(), stars = starsFor(acc);
      let xp = 0;
      if (!this.free && this.lesson) xp = Progress.recordStep(this.lesson, this.exIndex ?? this.stepIdx, stars);
      else if (!this.free && this.stepIdx === this.steps.length - 1) Progress.recordSong(this.song.key, stars);
      else if (this.free && this.mode === "rhythm" && this.handsKey === songHands(this.song) && this.tempo >= 1) Progress.recordSong(this.song.key, stars);
      Progress.save();
      this.result = { stars, acc, xp };
    }
    this.renderHead();
    this.renderResult();
  }

  // ================================================================ LEDs
  computePhases() {
    const out = new Map();
    this.phaseStart = new Map();
    if (this.result || !this.notes.length) return out;
    const { red_s, orange_s } = Progress.settings;
    const win = this.window(red_s * this.tempo);
    const nxt = {};
    for (const n of win) if (this.isLearned(n.hand) && n.start > this.t && n.start < (nxt[n.hand] ?? 1e9)) nxt[n.hand] = n.start;
    for (const n of win) {
      if (!this.isLearned(n.hand)) continue;
      if (n.start > this.t && n.start > (nxt[n.hand] ?? 1e9) + CHORD_WINDOW_S) continue;
      if (this.mode === "rhythm" && n.start <= this.t) {
        const idx = bisectLeft(this.starts, n.start);
        let done = false;
        for (let k = idx; k < Math.min(idx + 8, this.notes.length); k++) if (this.notes[k] === n && this.hit.has(k)) done = true;
        if (done && this.t > n.start + 0.15) continue;
      }
      let phase;
      if ((n.start <= this.t && this.t < n.end) || (this.pending.has(n.note) && !this.pending.get(n.note))) phase = PHASE_GREEN;
      else if (this.t < n.start) phase = (n.start - this.t) / this.tempo <= orange_s ? PHASE_ORANGE : PHASE_RED;
      else continue;
      if (phase > (out.get(n.note) || [0])[0]) { out.set(n.note, [phase, n.hand]); this.phaseStart.set(n.note, n.start); }
    }
    return out;
  }
  updateHints() {
    if (this.linkState !== Leds.connected) { this.linkState = Leds.connected; this.sentHints = {}; }
    this.phases = this.computePhases();
    const want = {};
    const blinkOff = Math.floor(performance.now() / 200) % 2 === 1;
    this.phases.forEach(([phase, hand], note) => {
      const start = this.phaseStart.get(note);
      const repeat = this.repeats.has(note + "@" + start) && (this.pressT[note] ?? -99) < start - 0.25 * this.tempo;
      want[note] = repeat && blinkOff ? 0 : hand | (phase << 2);
    });
    const keys = new Set([...Object.keys(this.sentHints), ...Object.keys(want)]);
    const packets = [];
    keys.forEach((k) => { if ((this.sentHints[k] || 0) !== (want[k] || 0)) packets.push([HINT, +k, want[k] || 0]); });
    // touche encore tenue depuis la note d'avant alors qu'une nouvelle arrive : on l'éteint côté LEDs
    this.pressed.forEach((note) => {
      const start = this.phaseStart.get(note);
      if (start === undefined || this.ledFreed[note] === start) return;
      if (start > (this.pressT[note] ?? start) + 0.2 * this.tempo) { packets.push([NOTE_OFF, note, 0]); this.ledFreed[note] = start; }
    });
    if (packets.length) Leds.send(packets);
    this.sentHints = want;
  }

  // ================================================================ effets
  handColor(h) { return h === LEFT ? this.C.left : this.C.right; }
  burst(note, color, count = 8) {
    const r = this.keyRect && this.keyRect[note];
    if (!r) return;
    for (let i = 0; i < count; i++) {
      this.particles.push([r.x + r.w / 2 + (Math.random() - 0.5) * r.w * 0.66, this.yHit, (Math.random() - 0.5) * 120, -90 - Math.random() * 170, 1, color]);
    }
  }
  updateParticles(dt) {
    for (const p of this.particles) { p[0] += p[2] * dt; p[1] += p[3] * dt; p[3] += 380 * dt; p[4] -= dt * 1.4; }
    this.particles = this.particles.filter((p) => p[4] > 0).slice(-400);
  }

  // ================================================================ interface (DOM)
  mount(root) {
    this.root = root;
    Input.voiceForSong(this.song.key);
    Input.ledsNoPedal = true;                       // pas de pédale ni de fondu sur les LEDs pendant un morceau
    Leds.send([[0xe3, 0, 0], [0xb0, 64, 0]]);
    root.innerHTML = `<div class="p-head"><div class="p-row" data-head></div>
        <div class="seek" data-seek><div class="track"></div><div class="loopz hidden"></div><div class="fill"></div><div class="knob"></div>
        <div class="times"><span data-t0>0:00</span><span>${fmtTime(this.songEnd)}</span></div></div></div>
      <div class="p-canvas"><canvas></canvas><div data-result></div></div>`;
    this.canvas = root.querySelector("canvas");
    this.g = this.canvas.getContext("2d");
    this.seekEl = root.querySelector("[data-seek]");
    this.readColors();
    this.renderHead();
    this.bindPointer();
    Input.listeners.add(this.onNote);
    this.onResize = () => this.layout();
    window.addEventListener("resize", this.onResize);
    this.onTheme = () => { this.readColors(); this.layout(); };
    window.addEventListener("themechange", this.onTheme);
    this.layout();
    const s = Progress.settings.input;
    if (s === "mic" || (s === "auto" && !Input.midiConnected && matchMedia("(pointer: coarse)").matches)) Input.startMic().then(() => this.renderHead());
    let last = performance.now();
    const loop = (now) => {
      if (!this.root) return;
      this.raf = requestAnimationFrame(loop);
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      this.update(dt);
      this.draw();
    };
    this.raf = requestAnimationFrame(loop);
  }
  leave() {
    cancelAnimationFrame(this.raf);
    Input.listeners.delete(this.onNote);
    window.removeEventListener("resize", this.onResize);
    window.removeEventListener("themechange", this.onTheme);
    Input.ledsNoPedal = false;
    Leds.send([[HINT_CLEAR, 0, 0], [0xe3, Math.min(127, Math.round(((Progress.data.leds || {}).fade_ms ?? 300) / 20)), 0]]);
    this.sentHints = {};
    Sound.allOff();
    Progress.save();
    this.root = null;
  }
  refresh() { this.renderHead(); }

  readColors() {
    this.C = {};
    for (const k of ["bg", "side", "border", "text", "muted", "faint", "accent", "accent2", "green", "orange", "red", "gold", "right", "left",
      "key-w", "key-b", "key-shadow", "kb-bg", "fall-top", "fall-bottom", "lane", "oct", "other", "staff-bg", "staff-ink"]) {
      this.C[k.replace(/-(\w)/g, (_, c) => c.toUpperCase())] = css(`--${k}`);
    }
    this.C.body = css("--body"); this.C.mono = css("--mono"); this.C.title = css("--title");
  }

  renderHead() {
    if (!this.root) return;
    const h = this.root.querySelector("[data-head]");
    const sub = this.free ? `Jeu libre · ${HAND_LABEL[this.handsKey]} · ${MODE_LABEL[this.mode]}`
      : this.lesson ? `Exercice ${this.exIndex + 1}/${this.lesson.exercises.length} · ${this.step.label} · ${MODE_LABEL[this.mode]} · ${Math.round(this.tempo * 100)} %`
      : `Étape ${this.stepIdx + 1}/${this.steps.length} · ${this.step.label} · ${MODE_LABEL[this.mode]} · ${Math.round(this.tempo * 100)} %`;
    const loopLbl = this.loopA === null ? "Boucle" : this.loopB === null ? "Fin ?" : "Boucle ✕";
    const mic = Input.micOn;
    h.innerHTML = `<button class="icon-btn" data-a="back" aria-label="Retour">←</button>
      <div class="p-title"><b>${esc(this.lesson ? this.lesson.title : this.song.title)}</b><small>${esc(sub)}</small></div>
      <div class="p-tools">
        <button class="btn sec small" data-a="restart" title="Recommencer (Début)" style="width:40px;padding:0">↺</button>
        <button class="btn small" data-a="play" title="Lecture / pause (Espace)" style="width:48px;padding:0">${this.playing ? "❚❚" : "▶"}</button>
        ${this.free ? `<button class="btn sec small" data-a="mode">${MODE_LABEL[this.mode]}</button>
          <button class="btn sec small" data-a="hands">${HAND_LABEL[this.handsKey]}</button>
          <span class="tempo"><button class="icon-btn" data-a="slower">−</button><span class="num">${Math.round(this.tempo * 100)} %</span><button class="icon-btn" data-a="faster">+</button></span>` : ""}
        <button class="btn sec small ${this.loopB !== null ? "on" : ""}" data-a="loop">⟲ ${loopLbl}</button>
        <button class="btn sec small ${this.viewStaff ? "on" : ""}" data-a="staff">𝄞 Partition</button>
        <button class="mic-chip ${mic ? "on" : ""}" data-a="mic" title="Le micro écoute ton piano">🎤 ${mic ? `<span class="lv"><i data-lv></i></span>` : "Micro"}</button>
        ${Leds.connected ? `<span class="small" style="color:var(--green)" title="${esc(Leds.label)}">● LEDs</span>` : ""}
      </div>
      <div class="p-score"><b data-acc></b><small data-detail></small></div>`;
    const act = {
      back: () => Router.closeOverlay(), restart: () => this.restart(), play: () => this.togglePlay(), mode: () => this.cycleMode(),
      hands: () => this.cycleHands(), slower: () => this.changeTempo(-0.05), faster: () => this.changeTempo(0.05),
      loop: () => this.cycleLoop(), staff: () => this.toggleStaff(),
      mic: async () => { if (Input.micOn) Input.stopMic(); else await Input.startMic(); this.renderHead(); },
    };
    h.querySelectorAll("[data-a]").forEach((b) => b.addEventListener("click", (e) => { Sound.ensure(); act[b.dataset.a](); b.blur(); }));
    this.scoreTxt = null;
  }

  renderResult() {
    const box = this.root && this.root.querySelector("[data-result]");
    if (!box) return;
    const res = this.result;
    if (!res) { box.innerHTML = ""; return; }
    let body;
    if (res.stars === null) {
      body = `<h2>Écoute terminée</h2><p class="muted" style="margin:18px 0">Passe en mode Attente ou En rythme pour jouer et gagner des étoiles.</p>`;
    } else {
      const s = res.stars;
      body = `<h2>${["Encore un effort", "Réussi !", "Très bien !", "Parfait !"][s]}</h2>
        <div class="big-stars">${[0, 1, 2].map((i) => (i < s ? `<b style="animation-delay:${0.25 * i}s">★</b>` : "★")).join("")}</div>
        <div class="pct">${Math.round(res.acc * 100)} %</div>
        <div class="small muted">Justes ${this.good} · Fausses ${this.wrong}${this.mode === "rhythm" ? ` · Manquées ${this.missed}` : ""} · Meilleur combo ${this.bestCombo}</div>
        ${res.xp ? `<div class="xp-gain">+${res.xp} XP</div>` : ""}
        ${s === 0 ? `<div class="small" style="color:var(--orange);margin-top:6px">Il faut 60 % pour valider. Essaie de ralentir !</div>` : ""}`;
    }
    const passed = res.stars !== null && res.stars > 0;
    const btns = [];
    if (passed && this.lesson && this.exIndex < this.lesson.exercises.length - 1) btns.push(["Exercice suivant", "nextex"]);
    else if (!this.free && passed && !this.lesson && this.stepIdx < this.steps.length - 1) btns.push(["Étape suivante", "next"]);
    else if (!this.free && passed && this.lesson && nextLesson(this.lesson)) btns.push(["Leçon suivante", "lesson"]);
    btns.push(["Rejouer", "again"]);
    btns.push(["Retour", "back"]);
    box.innerHTML = `<div class="result-bg"><div class="result">${body}<div class="acts">${btns.map(([l, a], i) =>
      `<button class="btn ${a === "back" ? "ghost" : i === 0 ? "" : "sec"}" data-r="${a}">${l}</button>`).join("")}</div></div></div>`;
    const act = {
      next: () => { this.stepIdx++; this.applyStep(); },
      nextex: () => openLesson(this.lesson, this.exIndex + 1),
      lesson: () => openLesson(nextLesson(this.lesson)),
      again: () => this.restart(),
      back: () => Router.closeOverlay(),
    };
    box.querySelectorAll("[data-r]").forEach((b) => b.addEventListener("click", () => act[b.dataset.r]()));
  }

  onKey(e) {
    if (e.key === " ") { this.togglePlay(); return true; }
    if (e.key === "ArrowLeft" || e.key === "ArrowRight") { if (!this.result) this.seek(this.t + (e.key === "ArrowRight" ? 3 : -3)); return true; }
    if ((e.key === "ArrowUp" || e.key === "ArrowDown") && this.free) { this.changeTempo(e.key === "ArrowUp" ? 0.05 : -0.05); return true; }
    if (e.key === "Home") { this.restart(); return true; }
    return false;
  }

  bindPointer() {
    const seekAt = (x) => { const r = this.seekEl.getBoundingClientRect(); this.seek(clamp((x - r.left) / r.width, 0, 1) * this.songEnd); };
    this.seekEl.addEventListener("pointerdown", (e) => {
      if (this.result) return;
      this.seekEl.setPointerCapture(e.pointerId); seekAt(e.clientX);
      const mv = (ev) => seekAt(ev.clientX);
      const up = () => { this.seekEl.removeEventListener("pointermove", mv); this.seekEl.removeEventListener("pointerup", up); };
      this.seekEl.addEventListener("pointermove", mv);
      this.seekEl.addEventListener("pointerup", up);
    });
    const cv = this.canvas;
    const touches = new Map();     // pointerId -> note jouée sur le clavier à l'écran, ou "scrub"
    const pos = (e) => { const r = cv.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
    cv.addEventListener("pointerdown", (e) => {
      Sound.ensure();
      if (this.result) return;
      const [x, y] = pos(e);
      cv.setPointerCapture(e.pointerId);
      if (y >= this.kb.y) {
        const n = this.noteAt(x, y);
        if (n !== null) { touches.set(e.pointerId, n); Input.emit(n, 100, true, "touch"); }
      } else if (y >= this.fall.y) touches.set(e.pointerId, ["scrub", y]);
    });
    cv.addEventListener("pointermove", (e) => {
      const v = touches.get(e.pointerId);
      if (v === undefined) return;
      const [x, y] = pos(e);
      if (Array.isArray(v)) { this.seek(this.t + (y - v[1]) / this.pps); v[1] = y; return; }
      const n = y >= this.kb.y ? this.noteAt(x, y) : null;
      if (n !== v && n !== null) { Input.emit(v, 0, false, "touch"); Input.emit(n, 100, true, "touch"); touches.set(e.pointerId, n); }
    });
    const end = (e) => {
      const v = touches.get(e.pointerId);
      if (v !== undefined && !Array.isArray(v)) Input.emit(v, 0, false, "touch");
      touches.delete(e.pointerId);
    };
    cv.addEventListener("pointerup", end);
    cv.addEventListener("pointercancel", end);
    cv.addEventListener("wheel", (e) => { if (!this.result) { e.preventDefault(); this.seek(this.t + e.deltaY / 200); } }, { passive: false });
  }
  noteAt(x, y) {
    for (const black of [true, false]) {
      for (const [n, r] of Object.entries(this.keyRect)) {
        if (BLACK.has(n % 12) === black && x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h) return +n;
      }
    }
    return null;
  }

  // ================================================================ géométrie
  keyRange(W) {
    const cal = ledCfg().cal;
    let lo = cal.low_note, hi = cal.high_note;
    const ns = this.notes.map((n) => n.note);
    const nlo = Math.min(...ns), nhi = Math.max(...ns);
    lo = Math.min(lo, nlo); hi = Math.max(hi, nhi);
    const whites = (a, b) => { let c = 0; for (let n = a; n <= b; n++) if (!BLACK.has(n % 12)) c++; return c; };
    if (W / whites(lo, hi) < 22) {           // écran étroit : seulement les octaves utiles au morceau
      lo = Math.floor(nlo / 12) * 12; hi = Math.ceil((nhi + 1) / 12) * 12;
      while (W / whites(lo, hi) < 22 && hi - lo > 24) { if (hi - nhi > nlo - lo) hi -= 12; else lo += 12; }
      lo = Math.min(lo, nlo); hi = Math.max(hi, nhi);
    }
    if (BLACK.has(lo % 12)) lo--;
    if (BLACK.has(hi % 12)) hi++;
    return [lo, hi];
  }

  layout() {
    if (!this.canvas) return;
    const box = this.canvas.parentElement.getBoundingClientRect();
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const W = Math.max(200, box.width), H = Math.max(200, box.height);
    this.canvas.width = Math.round(W * dpr); this.canvas.height = Math.round(H * dpr);
    this.dpr = dpr; this.W = W; this.H = H;
    const kbH = Math.max(90, Math.min(190, Math.round(H * 0.2)));
    this.kb = { x: 0, y: H - kbH, w: W, h: kbH };
    let top = 0;
    if (this.viewStaff && H > 380) {
      const sh = Math.max(140, Math.min(250, Math.round((H - kbH) * 0.4)));
      this.staffRect = { x: 0, y: 0, w: W, h: sh };
      this.staff = new Staff();
      this.staff.layout(0, 8, W, sh - 16, sh / 15);
      top = sh;
    } else this.staffRect = null;
    this.fall = { x: 0, y: top, w: W, h: this.kb.y - top };
    this.yHit = this.kb.y;
    this.pps = this.fall.h / VISIBLE_S;
    const [lo, hi] = this.keyRange(W);
    const whites = [];
    for (let n = lo; n <= hi; n++) if (!BLACK.has(n % 12)) whites.push(n);
    const kw = W / whites.length;
    this.keyRect = {};
    whites.forEach((n, i) => { const x0 = Math.round(i * kw), x1 = Math.round((i + 1) * kw); this.keyRect[n] = { x: x0, y: this.kb.y, w: x1 - x0, h: kbH }; });
    const bw = kw * 0.58;
    for (let n = lo; n <= hi; n++) {
      if (BLACK.has(n % 12) && this.keyRect[n - 1]) {
        const p = this.keyRect[n - 1];
        this.keyRect[n] = { x: Math.round(p.x + p.w - bw / 2 + BLACK_SHIFT[n % 12] * bw), y: this.kb.y, w: Math.round(bw), h: Math.round(kbH * 0.62) };
      }
    }
  }

  // ================================================================ dessin (canvas)
  draw() {
    const g = this.g, C = this.C;
    g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    // fond dégradé + couloirs des touches noires + lignes d'octave
    const grad = g.createLinearGradient(0, this.fall.y, 0, this.yHit);
    grad.addColorStop(0, C.fallTop); grad.addColorStop(1, C.fallBottom);
    g.fillStyle = grad; g.fillRect(0, this.fall.y, this.W, this.fall.h);
    g.fillStyle = C.lane;
    g.strokeStyle = C.oct; g.lineWidth = 1;
    g.beginPath();
    for (const [n, r] of Object.entries(this.keyRect)) {
      if (BLACK.has(n % 12)) g.fillRect(r.x, this.fall.y, r.w, this.fall.h);
      else if (n % 12 === 0) { g.moveTo(r.x + 0.5, this.fall.y); g.lineTo(r.x + 0.5, this.yHit); }
    }
    g.stroke();
    if (this.staffRect) this.drawStaff();
    this.drawFalling();
    this.drawKeyboard();
    this.drawMessages();
    this.updateHeadLive();
  }

  noteColor(n) { return this.isLearned(n.hand) ? this.handColor(n.hand) : this.C.other; }

  drawFalling() {
    const g = this.g, C = this.C;
    g.save();
    g.beginPath(); g.rect(0, this.fall.y, this.W, this.fall.h); g.clip();
    g.font = `700 11px ${C.body}`; g.textAlign = "center"; g.textBaseline = "bottom";
    for (const n of this.window(VISIBLE_S + 0.2)) {
      const r = this.keyRect[n.note];
      if (!r) continue;
      let yb = this.yHit - (n.start - this.t) * this.pps;
      const yt = this.yHit - (n.end - this.t) * this.pps;
      if (yt >= this.yHit) continue;
      yb = Math.min(yb, this.yHit);
      const x = r.x + 2, w = r.w - 4, h = Math.max(6, yb - yt);
      let base = this.noteColor(n);
      const active = n.start <= this.t && this.t < n.end;
      const col = base.startsWith("#") ? shade(base, BLACK.has(n.note % 12) ? (active ? 0.95 : 0.78) : (active ? 1.2 : 1)) : base;
      const rad = Math.min(7, w / 2);
      g.fillStyle = base.startsWith("#") ? shade(base, 0.5) : base;
      g.beginPath(); g.roundRect(x, yt + 2, w, h, rad); g.fill();
      g.fillStyle = col;
      g.beginPath(); g.roundRect(x, yt, w, h, rad); g.fill();
      if (this.isLearned(n.hand) && h > 22 && w >= 14) {
        g.fillStyle = "#fff";
        g.fillText(nameFr(n.note), x + w / 2, yt + h - 3);
        if (n.finger && h > 44) {                  // doigté dans une pastille blanche
          const cy = yt + 12, rr = Math.min(9, w / 2 - 1);
          g.beginPath(); g.arc(x + w / 2, cy, rr, 0, Math.PI * 2); g.fill();
          g.fillStyle = col; g.textBaseline = "middle";
          g.fillText(String(n.finger), x + w / 2, cy + 1);
          g.textBaseline = "bottom";
        }
      }
    }
    g.restore();
    g.fillStyle = C.red; g.fillRect(0, this.yHit - 2, this.W, 2);
    // halo vert sur les touches à jouer maintenant
    this.phases.forEach(([phase], note) => {
      const r = this.keyRect[note];
      if (!r || phase !== PHASE_GREEN) return;
      const cx = r.x + r.w / 2, cy = this.yHit - 6;
      const rg = g.createRadialGradient(cx, cy, 2, cx, cy, 50);
      rg.addColorStop(0, "rgba(16,185,129,.45)"); rg.addColorStop(1, "rgba(16,185,129,0)");
      g.fillStyle = rg; g.fillRect(cx - 60, cy - 35, 120, 70);
    });
    for (const [x, y, , , life, color] of this.particles) {
      g.globalAlpha = clamp(life, 0, 1);
      g.fillStyle = color;
      g.beginPath(); g.arc(x, y, life < 0.5 ? 2 : 3, 0, Math.PI * 2); g.fill();
    }
    g.globalAlpha = 1;
  }

  drawStaff() {
    const g = this.g, C = this.C, rect = this.staffRect, st = this.staff;
    g.fillStyle = C.staffBg; g.fillRect(rect.x, rect.y, rect.w, rect.h);
    g.fillStyle = C.border; g.fillRect(0, rect.y + rect.h - 1, rect.w, 1);
    const x0 = rect.x + 24;
    st.drawFrame(g, x0, rect.w - 24, C.staffInk);
    const clefEnd = x0 + 4.2 * st.s, cursor = rect.w * 0.24;
    const pxs = (rect.w - 30 - cursor) / STAFF_AHEAD_S, behind = (cursor - clefEnd) / pxs;
    g.save();
    g.beginPath(); g.rect(clefEnd, rect.y, rect.w - 24 - clefEnd, rect.h); g.clip();
    const lo = bisectLeft(this.starts, this.t - behind - this.maxDur), hi = bisectRight(this.starts, this.t + STAFF_AHEAD_S);
    for (let i = lo; i < hi; i++) {
      const n = this.notes[i];
      const x = cursor + (n.start - this.t) * pxs;
      const clef = Staff.clefFor(n.note, n.hand), learned = this.isLearned(n.hand), past = n.end <= this.t;
      let col = n.start <= this.t && this.t < n.end && learned ? C.green : learned ? this.handColor(n.hand) : C.other;
      g.globalAlpha = past ? 0.4 : 1;
      const y = st.yOf(Staff.diatonic(n.note), clef);
      g.fillStyle = col; g.globalAlpha *= 0.35;
      g.fillRect(x, y - st.s * 0.1, Math.max(2, (n.end - n.start) * pxs), Math.max(2, st.s * 0.2));
      g.globalAlpha = past ? 0.4 : 1;
      st.drawNote(g, x, n.note, clef, col, C.staffInk);
    }
    g.globalAlpha = 1;
    g.restore();
    g.fillStyle = C.accent; g.fillRect(cursor - 1, rect.y + 10, 2, rect.h - 20);
  }

  keyColor(n) {
    const C = this.C, now = performance.now();
    if (this.flash[n] && now < this.flash[n]) return C.red;
    const phase = (this.phases.get(n) || [0])[0];
    if (this.pressed.has(n)) return phase === PHASE_GREEN ? C.accent2 : C.accent2;
    if (phase) {
      const c = [null, C.red, C.orange, C.green][phase];
      if (this.pending.has(n) && c.startsWith("#")) return shade(c, 0.85 + 0.15 * Math.sin(now / 125));
      return c;
    }
    return null;
  }

  drawKeyboard() {
    const g = this.g, C = this.C, kb = this.kb;
    g.fillStyle = C.kbBg; g.fillRect(kb.x, kb.y, kb.w, kb.h);
    g.textAlign = "center"; g.textBaseline = "bottom"; g.font = `500 11px ${C.body}`;
    for (const [k, r] of Object.entries(this.keyRect)) {
      const n = +k;
      if (BLACK.has(n % 12)) continue;
      const col = this.keyColor(n), down = this.pressed.has(n) ? 2 : 0;
      const x = r.x + 1, y = r.y + 1 + down, w = r.w - 2, h = r.h - 3 - down;
      g.fillStyle = col || C.keyW;
      g.beginPath(); g.roundRect(x, y, w, h, [0, 0, 5, 5]); g.fill();
      g.fillStyle = col ? "rgba(0,0,0,.18)" : C.keyShadow;
      g.beginPath(); g.roundRect(x, y + h - 7, w, 7, [0, 0, 5, 5]); g.fill();
      if (n % 12 === 0 && w > 14) { g.fillStyle = col ? "#fff" : C.faint; g.fillText(w > 24 ? `Do${octave(n)}` : "Do", x + w / 2, y + h - 10); }
    }
    for (const [k, r] of Object.entries(this.keyRect)) {
      const n = +k;
      if (!BLACK.has(n % 12)) continue;
      const col = this.keyColor(n), down = this.pressed.has(n) ? 2 : 0;
      g.fillStyle = "#000";
      g.beginPath(); g.roundRect(r.x + 1, r.y + down + 2, r.w, r.h - down, [0, 0, 3, 3]); g.fill();
      g.fillStyle = col || C.keyB;
      g.beginPath(); g.roundRect(r.x, r.y + down, r.w, r.h - down, [0, 0, 3, 3]); g.fill();
      if (!col && r.w > 8) { g.strokeStyle = "#3F3F46"; g.lineWidth = 1; g.strokeRect(r.x + 3.5, r.y + 2.5, r.w - 7, r.h - 12); }
    }
    const sg = g.createLinearGradient(0, kb.y, 0, kb.y + 8);
    sg.addColorStop(0, "rgba(0,0,0,.45)"); sg.addColorStop(1, "rgba(0,0,0,0)");
    g.fillStyle = sg; g.fillRect(0, kb.y, kb.w, 8);
  }

  drawMessages() {
    if (this.result) return;
    const g = this.g, C = this.C, cx = this.W / 2, fy = this.fall.y;
    g.textAlign = "center"; g.textBaseline = "middle";
    if (this.t < 0 && this.playing) {
      const k = Math.min(3, Math.max(1, Math.ceil(-this.t)));
      g.fillStyle = C.accent; g.font = `700 ${Math.min(110, this.fall.h * 0.45)}px ${C.title}`;
      g.fillText(String(k), cx, fy + this.fall.h / 2);
      g.fillStyle = C.muted; g.font = `600 18px ${C.body}`;
      g.fillText(`${HAND_LABEL[this.handsKey]} · ${MODE_LABEL[this.mode]}`, cx, fy + this.fall.h / 2 + Math.min(80, this.fall.h * 0.33));
    }
    const waiting = [...this.pending].filter(([, ok]) => !ok).map(([n]) => n).sort((a, b) => a - b);
    if (waiting.length) {
      const msg = "À toi : " + waiting.map((n) => `${nameFr(n)}${octave(n)}`).join("  ");
      g.font = `700 ${this.W < 500 ? 20 : 26}px ${C.title}`;
      const w = g.measureText(msg).width + 40, h = this.W < 500 ? 40 : 46;
      g.fillStyle = "rgba(17,24,39,.85)";
      g.beginPath(); g.roundRect(cx - w / 2, fy + 14, w, h, h / 2); g.fill();
      g.fillStyle = C.gold; g.fillText(msg, cx, fy + 14 + h / 2 + 1);
    } else if (!this.playing && this.t >= 0) {
      g.fillStyle = C.muted; g.font = `600 20px ${C.body}`;
      g.fillText(matchMedia("(pointer: coarse)").matches ? "Pause — touche ▶ pour reprendre" : "Pause — Espace pour reprendre", cx, fy + 36);
    }
  }

  updateHeadLive() {
    const r = this.root;
    const tot = this.good + this.wrong + this.missed;
    const txt = `Précision ${tot ? Math.round(this.accuracy() * 100) + " %" : "—"}|Combo ${this.combo}${this.mode === "rhythm" ? ` · Manquées ${this.missed}` : ""}`;
    if (txt !== this.scoreTxt) {
      this.scoreTxt = txt;
      const [a, b] = txt.split("|");
      r.querySelector("[data-acc]").textContent = a;
      r.querySelector("[data-detail]").textContent = b;
    }
    const f = this.songEnd ? Math.max(0, this.t) / this.songEnd : 0;
    this.seekEl.querySelector(".fill").style.width = `${f * 100}%`;
    this.seekEl.querySelector(".knob").style.left = `${f * 100}%`;
    const lz = this.seekEl.querySelector(".loopz");
    if (this.loopA !== null && this.songEnd) {
      const b = this.loopB !== null ? this.loopB : Math.max(this.t, 0);
      lz.classList.remove("hidden");
      lz.style.left = `${(this.loopA / this.songEnd) * 100}%`;
      lz.style.width = `${Math.max(0.3, ((b - this.loopA) / this.songEnd) * 100)}%`;
    } else lz.classList.add("hidden");
    const t0 = fmtTime(this.t);
    if (t0 !== this.t0txt) { this.t0txt = t0; r.querySelector("[data-t0]").textContent = t0; }
    const lv = r.querySelector("[data-lv]");
    if (lv) lv.style.width = `${clamp(Input.mic.level * 600, 0, 100)}%`;
  }
}
