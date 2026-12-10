// Quiz : lecture de notes, intervalles et accords — port de pc/quiz.py.
// Réponse au piano (MIDI, micro, clavier, touches à l'écran) ou en touchant le bon nom.
"use strict";

const NAMES = ["Do", "Ré", "Mi", "Fa", "Sol", "La", "Si"];
const NAME_PC = [0, 2, 4, 5, 7, 9, 11];
const CHORD_WINDOW_MS = 1500;

class Quiz {
  // { level } = quiz libre (pool de notes) ; { exercise, lesson, index } = exercice du programme
  constructor({ level = null, exercise = null, lesson = null, index = null }) {
    this.level = level; this.exercise = exercise; this.lesson = lesson; this.index = index;
    if (exercise) {
      this.type = exercise.type;
      this.items = exercise.items.map((it) => ({ midi: it.midi, answer: it.answer }));
      this.choices = exercise.choices;
      this.total = exercise.questions || 10;
      this.clef = exercise.clef || "auto";
      this.title = lesson ? `${lesson.title} · ${exercise.label}` : exercise.label;
      this.desc = exercise.prompt;
    } else {
      this.type = "note_reading";
      this.items = level.pool.map((n) => ({ midi: [n], answer: NOTE_NAMES[n % 12] }));
      this.choices = NAMES;
      this.total = 20;
      this.clef = "auto";
      this.title = `Lecture de notes · ${level.title}`;
      this.desc = level.desc;
    }
    this.staff = new Staff();
    this.onNote = (note, vel, on) => { if (on) this.onPlayed(note); };
    this.timers = [];
    this.restart();
  }

  get recognition() { return this.type === "interval_recognition" || this.type === "chord_recognition"; }

  restart() {
    this.qIndex = this.score = this.streak = this.best = 0;
    this.errors = 0;
    this.feedback = null;
    this.result = null;
    this.history = [];
    this.held = [];
    this.t0 = performance.now();
    this.item = null;
    this.next();
    if (this.root) this.render();
  }
  next() {
    const others = this.items.filter((it) => it !== this.item);
    const pool = others.length ? others : this.items;
    this.item = pool[Math.floor(Math.random() * pool.length)];
    this.errors = 0;
    this.held = [];
    this.led(null);
    if (this.recognition && this.root) this.listen(300);
  }
  led(notes) {
    const p = [[HINT_CLEAR, 0, 0]];
    if (notes) for (const n of notes) p.push([HINT, n, RIGHT | (3 << 2)]);     // vert = les bonnes touches
    Leds.send(p);
  }
  listen(delay = 0) {          // intervalle : une note puis l'autre, puis ensemble ; accord : ensemble
    this.timers.forEach(clearTimeout);
    this.timers = [];
    const play = (notes, at, dur) => {
      this.timers.push(setTimeout(() => notes.forEach((n) => Sound.on(n, 80)), at));
      this.timers.push(setTimeout(() => notes.forEach((n) => Sound.off(n)), at + dur));
    };
    const m = this.item.midi;
    if (this.type === "interval_recognition") {
      play([m[0]], delay, 600); play([m[1]], delay + 650, 600); play(m, delay + 1350, 1000);
    } else play(m, delay, 1400);
  }

  // ------------------------------------------------------------ réponses
  onPlayed(note) {
    if (this.result || !this.item) return;
    const target = this.item.midi;
    if (!this.recognition) { this.check(note % 12 === target[0] % 12, note); return; }
    const now = performance.now();
    this.held = this.held.filter(([t, n]) => now - t < CHORD_WINDOW_MS && n !== note).concat([[now, note]]);
    if (this.held.length < target.length) return;
    const played = new Set(this.held.map(([, n]) => n % 12)), want = new Set(target.map((n) => n % 12));
    this.held = [];
    this.check(played.size === want.size && [...want].every((pc) => played.has(pc)));
  }
  onChoice(label) {
    if (this.result || !this.item) return;
    Sound.ensure();
    if (this.type === "note_reading") {
      const pc = NAME_PC[NAMES.indexOf(label)];
      this.check(label === this.item.answer || (pc !== undefined && pc === this.item.midi[0] % 12));
    } else this.check(label === this.item.answer);
  }
  check(ok, played) {
    const now = performance.now(), target = this.item.midi;
    if (ok) {
      const first = this.errors === 0;
      if (first) { this.score++; this.streak++; this.best = Math.max(this.best, this.streak); target.forEach((n) => Progress.noteError(n, -1)); }
      const oct = played === undefined || played === target[0] ? "" : " (autre octave)";
      this.feedback = [`Oui, c'est ${this.item.answer}${oct} !`, "var(--green)", now + 900];
      this.history.push(first);
      this.qIndex++;
      if (this.qIndex >= this.total) this.finish(); else this.next();
    } else {
      if (this.errors === 0) target.forEach((n) => Progress.noteError(n));
      this.errors++;
      this.streak = 0;
      const help = Progress.settings.led_help_quiz;
      this.feedback = ["Pas tout à fait…" + (help ? " regarde les LEDs vertes" : ""), "var(--red)", now + 1400];
      if (help) this.led(target);
    }
    this.render();
  }

  finish() {
    const acc = this.score / this.total, stars = starsFor(acc);
    let xp = 0;
    if (this.lesson) xp = Progress.recordStep(this.lesson, this.index, stars);
    else if (this.level && this.level.key !== "review") Progress.recordQuiz(this.level.key, stars);
    Progress.addTime((performance.now() - this.t0) / 1000);
    Progress.save();
    this.result = { stars, acc, xp };
    this.led(null);
  }

  // ------------------------------------------------------------ affichage
  mount(root) {
    this.root = root;
    Input.setVoice(0);
    Input.listeners.add(this.onNote);
    this.onResize = () => this.drawStaff();
    window.addEventListener("resize", this.onResize);
    if (Progress.settings.input === "mic") Input.startMic();
    this.render();
    if (this.recognition) this.listen(500);
    this.timer = setInterval(() => { if (this.feedback && performance.now() > this.feedback[2]) { this.feedback = null; this.render(); } }, 200);
  }
  leave() {
    clearInterval(this.timer);
    this.timers.forEach(clearTimeout);
    Sound.allOff();
    Input.listeners.delete(this.onNote);
    window.removeEventListener("resize", this.onResize);
    this.led(null);
    this.root = null;
  }
  refresh() { this.render(); }
  onKey() { return false; }

  render() {
    const r = this.root;
    if (!r) return;
    const fb = this.feedback && performance.now() < this.feedback[2] ? this.feedback : null;
    const touch = matchMedia("(pointer: coarse)").matches;
    const hint = this.type === "note_reading"
      ? (touch ? "Joue la note sur ton piano, ou touche son nom" : "Joue la note sur ton piano, ou clique son nom")
      : this.type === "interval_recognition" ? "Écoute et regarde : choisis l'intervalle, ou joue les deux notes"
      : "Écoute et regarde : choisis l'accord, ou joue ses notes ensemble";
    r.innerHTML = `<div class="p-head" style="padding-bottom:10px"><div class="p-row">
        <button class="icon-btn" data-back aria-label="Retour">←</button>
        <div class="p-title"><b>${esc(this.title)}</b><small>${esc(this.desc)}</small></div>
        ${this.recognition ? `<button class="btn sec small" data-listen>🔊 Écouter</button>` : ""}
        <button class="mic-chip ${Input.micOn ? "on" : ""}" data-mic>🎤 ${Input.micOn ? "Micro actif" : "Micro"}</button>
        <div style="text-align:right"><b>Question ${Math.min(this.qIndex + 1, this.total)}/${this.total}</b><br><small class="muted">Score ${this.score} · Série ${this.streak}</small></div>
      </div></div>
      <div class="qbar"><i style="width:${(this.qIndex / this.total) * 100}%"></i></div>
      <div class="quiz-body">
        <canvas class="quiz-staff"></canvas>
        <div class="feedback" style="color:${fb ? fb[1] : "var(--muted)"};font-size:${fb ? 20 : 16}px">${fb ? esc(fb[0]) : hint}</div>
        <div class="names">${this.choices.map((n) => `<button class="btn sec" data-c="${esc(n)}" ${this.result ? "disabled" : ""}>${esc(n)}</button>`).join("")}</div>
        <div class="dots">${Array.from({ length: this.total }, (_, i) => `<i class="${i < this.history.length ? (this.history[i] ? "ok" : "ko") : ""}"></i>`).join("")}</div>
        ${this.result ? this.resultHtml() : ""}
      </div>`;
    r.querySelector("[data-back]").onclick = () => Router.closeOverlay();
    r.querySelector("[data-mic]").onclick = async () => { if (Input.micOn) Input.stopMic(); else await Input.startMic(); this.render(); };
    const ls = r.querySelector("[data-listen]");
    if (ls) ls.onclick = () => { Sound.ensure(); this.listen(); };
    r.querySelectorAll("[data-c]").forEach((b) => b.onclick = () => this.onChoice(b.dataset.c));
    if (this.result) {
      const act = { nextex: () => openLesson(this.lesson, this.index + 1), lesson: () => openLesson(nextLesson(this.lesson)),
        again: () => this.restart(), ret: () => Router.closeOverlay() };
      r.querySelectorAll("[data-r]").forEach((b) => b.onclick = () => act[b.dataset.r]());
    }
    this.drawStaff();
  }

  resultHtml() {
    const { stars: s, xp } = this.result;
    const btns = [];
    if (this.lesson && s && this.index < this.lesson.exercises.length - 1) btns.push(["Exercice suivant", "nextex"]);
    else if (this.lesson && s && nextLesson(this.lesson)) btns.push(["Leçon suivante", "lesson"]);
    btns.push(["Recommencer", "again"], ["Retour", "ret"]);
    return `<div class="result-bg" style="position:fixed"><div class="result">
      <h2>${["Continue à t'entraîner", "Réussi !", "Très bien !", "Parfait !"][s]}</h2>
      <div class="big-stars">${[0, 1, 2].map((i) => (i < s ? `<b style="animation-delay:${0.25 * i}s">★</b>` : "★")).join("")}</div>
      <div style="font-size:22px;font-weight:600">${this.score}/${this.total} du premier coup</div>
      <div class="small muted" style="margin-top:6px">Meilleure série : ${this.best}</div>
      ${xp ? `<div class="xp-gain">+${xp} XP</div>` : ""}
      <div class="acts">${btns.map(([l, a], i) => `<button class="btn ${a === "ret" ? "ghost" : i === 0 ? "" : "sec"}" data-r="${a}">${l}</button>`).join("")}</div></div></div>`;
  }

  drawStaff() {
    const cv = this.root && this.root.querySelector(".quiz-staff");
    if (!cv) return;
    const box = cv.getBoundingClientRect(), dpr = Math.min(2, window.devicePixelRatio || 1);
    cv.width = Math.round(box.width * dpr); cv.height = Math.round(box.height * dpr);
    const g = cv.getContext("2d");
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    const W = box.width, H = box.height;
    const s = Math.max(8, Math.min(22, H / 15));
    this.staff.layout(0, 0, W, H, s);
    const ink = css("--staff-ink");
    const pad = Math.min(40, W * 0.06);
    this.staff.drawFrame(g, pad, W - pad, ink);
    if (!this.item || this.result) return;
    const notes = this.item.midi;
    const clef = this.clef === "treble" || this.clef === "bass" ? this.clef : Staff.clefFor(Math.min(...notes));
    const fb = this.feedback && performance.now() < this.feedback[2] ? this.feedback : null;
    const col = fb && fb[1] === "var(--red)" ? css("--red") : ink;
    const x = W / 2 + Math.min(40, W * 0.06);
    if (this.type === "interval_recognition") notes.forEach((n, i) => this.staff.drawNote(g, x + (i - 0.5) * 5 * s, n, clef, col, ink, 1.25));
    else notes.forEach((n) => this.staff.drawNote(g, x, n, clef, col, ink, 1.25));
  }
}
